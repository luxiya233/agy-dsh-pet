'use strict';

const { execFile } = require('node:child_process');
const http = require('node:http');

const DEFAULT_CDP_PORT = 9339;
const PS_TIMEOUT_MS = 6000;
const CDP_HTTP_TIMEOUT_MS = 1500;
const CDP_WS_TIMEOUT_MS = 3000;
const TASKKILL_TIMEOUT_MS = 4000;
const MAX_BUFFER_BYTES = 4 * 1024 * 1024;

const PLUGIN_URL_RE = /^plugin:\/\/([a-z0-9_-]+)--([a-z0-9_-]+)-(\d+)\//i;
const SAFE_PLUGIN_ID_RE = /^[a-z0-9_-]{1,64}$/i;
const SHELL_WRAPPERS = new Set(['cmd.exe', 'pwsh.exe', 'powershell.exe']);
const WORKER_BINARIES = new Set(['antigravity.exe', 'node.exe']);
const STATUS_RANK = { critical: 0, warning: 1, ok: 2 };
const TCP_STATE_MAP = {
  '2': 'listen',
  '5': 'established',
  '8': 'closewait',
  '11': 'timewait'
};

const PS_INSPECT_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  "$excluded = @('cmd.exe','pwsh.exe','powershell.exe')",
  "$rawProcs = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and ($_.CommandLine -match 'sidecar_sdk[/\\\\]register_loader\\.js') -and ($_.Name -notin $excluded) })",
  '$pidSet = @($rawProcs | ForEach-Object { [int]$_.ProcessId })',
  '$procs = @($rawProcs | ForEach-Object {',
  '  $cmd = [string]$_.CommandLine',
  "  $ms = [regex]::Matches($cmd, '([^\\\\/\"''\\s]+\\.(?:c|m)?js)\\b', 'IgnoreCase')",
  "  $script = ''",
  '  foreach ($m in $ms) { $v = $m.Groups[1].Value; if ($v -ine "register_loader.js") { $script = $v } }',
  '  [pscustomobject]@{',
  '    pid = [int]$_.ProcessId',
  '    name = [string]$_.Name',
  '    memMB = [math]::Round(([double]$_.WorkingSetSize) / 1MB, 1)',
  '    script = $script',
  "    createdAt = if ($_.CreationDate) { $_.CreationDate.ToString('o') } else { $null }",
  '  }',
  '})',
  "$allLocal = if ($pidSet.Count -gt 0) { @(Get-NetTCPConnection | Where-Object { $_.LocalAddress -in @('127.0.0.1','::1','0.0.0.0','::') }) } else { @() }",
  '$ownedConns = @($allLocal | Where-Object { $pidSet -contains [int]$_.OwningProcess })',
  "$listenPorts = @($ownedConns | Where-Object { $_.State.ToString() -eq 'Listen' } | ForEach-Object { [int]$_.LocalPort } | Select-Object -Unique)",
  "$twConns = if ($listenPorts.Count -gt 0) { @($allLocal | Where-Object { $_.State.ToString() -eq 'TimeWait' -and ($listenPorts -contains [int]$_.LocalPort) -and ($pidSet -notcontains [int]$_.OwningProcess) }) } else { @() }",
  '$conns = @($ownedConns + $twConns | ForEach-Object {',
  '  [pscustomobject]@{ localPort = [int]$_.LocalPort; state = $_.State.ToString(); owningProcess = [int]$_.OwningProcess }',
  '})',
  '[pscustomobject]@{ procs = @($procs); conns = @($conns) } | ConvertTo-Json -Depth 4 -Compress'
].join('\n');

function toArray(val) {
  if (Array.isArray(val)) return val;
  return val == null ? [] : [val];
}

function toPositiveInt(val) {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function resolvePort(port, fallback = DEFAULT_CDP_PORT) {
  const n = toPositiveInt(port);
  return n && n < 65536 ? n : fallback;
}

function delay(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

function execFileAsync(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { maxBuffer: MAX_BUFFER_BYTES, ...options }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else {
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    });
  });
}

async function runPowerShellJson(script, timeoutMs = PS_TIMEOUT_MS) {
  const args = ['-NoProfile', '-NonInteractive', '-Command', script];
  const opts = { timeout: timeoutMs, windowsHide: true };
  let out;
  try {
    out = await execFileAsync('powershell.exe', args, opts);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      out = await execFileAsync('pwsh', args, opts);
    } else {
      throw err;
    }
  }
  const text = out.stdout.trim();
  if (!text) return { procs: [], conns: [] };
  const jsonStart = text.indexOf('{');
  const parsed = JSON.parse(jsonStart >= 0 ? text.slice(jsonStart) : text);
  return {
    procs: toArray(parsed && parsed.procs),
    conns: toArray(parsed && parsed.conns)
  };
}

function httpGetJson(url, timeoutMs = CDP_HTTP_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total > MAX_BUFFER_BYTES) {
          req.destroy(new Error('CDP response too large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('CDP request timeout'));
    });
    req.on('error', reject);
  });
}

async function fetchCdpTargets(cdpPort) {
  try {
    const list = await httpGetJson(`http://127.0.0.1:${cdpPort}/json/list`, CDP_HTTP_TIMEOUT_MS);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function normalizeTcpState(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  return TCP_STATE_MAP[s] || s;
}

function evaluateCdp(wsUrl, expression, timeoutMs = CDP_WS_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const WS = globalThis.WebSocket;
    if (!WS) {
      reject(new Error('当前 Node 运行时不支持内置 WebSocket'));
      return;
    }
    let settled = false;
    let ws;
    try {
      ws = new WS(wsUrl);
    } catch (e) {
      reject(e);
      return;
    }

    const closeWs = () => {
      try { ws.close(); } catch {}
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      closeWs();
      reject(new Error('CDP WebSocket 执行超时'));
    }, timeoutMs);
    timer.unref?.();

    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      closeWs();
      if (err) reject(err);
      else resolve(val);
    };

    ws.addEventListener('open', () => {
      try {
        ws.send(JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: { expression, returnByValue: true }
        }));
      } catch (e) {
        finish(e);
      }
    });

    ws.addEventListener('message', (ev) => {
      try {
        const text = typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8');
        const msg = JSON.parse(text);
        if (msg.id !== 1) return;
        if (msg.error) {
          finish(new Error(msg.error.message || 'CDP protocol error'));
        } else if (msg.result && msg.result.exceptionDetails) {
          const ex = msg.result.exceptionDetails;
          finish(new Error((ex.exception && ex.exception.description) || ex.text || 'Page script exception'));
        } else {
          finish(null, msg.result && msg.result.result ? msg.result.result.value : null);
        }
      } catch (e) {
        finish(e);
      }
    });

    ws.addEventListener('error', () => finish(new Error('CDP WebSocket 连接失败')));
    ws.addEventListener('close', () => {
      if (!settled) finish(new Error('CDP WebSocket 在返回前已关闭'));
    });
  });
}

async function inspectSidecars({ selfPid, selfPort, cdpPort = DEFAULT_CDP_PORT } = {}) {
  const resolvedCdpPort = resolvePort(cdpPort, DEFAULT_CDP_PORT);
  const selfPidNum = toPositiveInt(selfPid);
  const selfPortNum = toPositiveInt(selfPort);

  let psData;
  let targets;
  try {
    [psData, targets] = await Promise.all([
      runPowerShellJson(PS_INSPECT_SCRIPT, PS_TIMEOUT_MS),
      fetchCdpTargets(resolvedCdpPort)
    ]);
  } catch (err) {
    return {
      ok: false,
      checkedAt: Date.now(),
      cdpPort: resolvedCdpPort,
      totalSidecars: 0,
      warningCount: 0,
      criticalCount: 0,
      items: [],
      error: err && err.message ? err.message : 'Sidecar 进程扫描失败'
    };
  }

  const cdpByPort = new Map();
  for (const target of targets) {
    const url = String((target && target.url) || '');
    const m = PLUGIN_URL_RE.exec(url);
    if (!m) continue;
    const port = Number(m[3]);
    let entry = cdpByPort.get(port);
    if (!entry) {
      entry = { pluginId: m[1], sidecarId: m[2], iframeTargets: [] };
      cdpByPort.set(port, entry);
    }
    entry.iframeTargets.push(target);
  }

  const listenPortsByPid = new Map();
  const connsByPid = new Map();
  const timeWaitByPort = new Map();

  for (const rawConn of psData.conns) {
    if (!rawConn) continue;
    const localPort = toPositiveInt(rawConn.localPort);
    const owningProcess = Number(rawConn.owningProcess) || 0;
    const state = normalizeTcpState(rawConn.state);
    if (!localPort) continue;

    if (state === 'timewait') {
      timeWaitByPort.set(localPort, (timeWaitByPort.get(localPort) || 0) + 1);
      continue;
    }
    if (owningProcess <= 0) continue;

    if (!connsByPid.has(owningProcess)) connsByPid.set(owningProcess, []);
    connsByPid.get(owningProcess).push({ localPort, state });

    if (state === 'listen') {
      if (!listenPortsByPid.has(owningProcess)) listenPortsByPid.set(owningProcess, new Set());
      listenPortsByPid.get(owningProcess).add(localPort);
    }
  }

  const items = [];
  for (const proc of psData.procs) {
    if (!proc) continue;
    const pid = toPositiveInt(proc.pid);
    if (!pid) continue;
    const nameLower = String(proc.name || '').toLowerCase();
    if (SHELL_WRAPPERS.has(nameLower)) continue;

    const listenPorts = listenPortsByPid.has(pid) ? [...listenPortsByPid.get(pid)] : [];
    if (listenPorts.length === 0 && !WORKER_BINARIES.has(nameLower)) continue;

    let port = listenPorts.find((p) => cdpByPort.has(p)) || null;
    if (!port && selfPidNum && pid === selfPidNum && selfPortNum && listenPorts.includes(selfPortNum)) {
      port = selfPortNum;
    }
    if (!port && listenPorts.length > 0) port = listenPorts[0];
    if (!port && selfPidNum && pid === selfPidNum && selfPortNum) port = selfPortNum;

    const isSelf = Boolean((selfPidNum && pid === selfPidNum) || (selfPortNum && port === selfPortNum));
    const cdpInfo = port ? cdpByPort.get(port) : null;
    const pluginId = cdpInfo ? cdpInfo.pluginId : (isSelf ? 'agy-dsh-pet' : 'unknown');
    const sidecarId = cdpInfo ? cdpInfo.sidecarId : (isSelf ? 'pet_studio' : 'unknown');

    let established = 0;
    let closeWait = 0;
    for (const c of connsByPid.get(pid) || []) {
      if (port && c.localPort !== port) continue;
      if (c.state === 'established') established += 1;
      else if (c.state === 'closewait') closeWait += 1;
    }
    const timeWait = port ? (timeWaitByPort.get(port) || 0) : 0;
    const memMB = Number.isFinite(Number(proc.memMB)) ? Number(proc.memMB) : 0;
    const iframeCount = cdpInfo ? cdpInfo.iframeTargets.length : 0;

    let status = 'ok';
    let statusReason = '运行正常';
    if (established >= 6 || closeWait >= 4) {
      status = 'critical';
      statusReason = '连接数已达上限，面板可能卡死转圈';
    } else if (established >= 4 || memMB >= 400) {
      status = 'warning';
      statusReason = established >= 4 ? '活跃连接偏多，接近 6 连接上限' : '内存占用偏高';
    }

    items.push({
      pid,
      port,
      pluginId,
      sidecarId,
      script: String(proc.script || ''),
      createdAt: proc.createdAt || null,
      memMB,
      established,
      timeWait,
      closeWait,
      iframeCount,
      isSelf,
      status,
      statusReason
    });
  }

  items.sort((a, b) => (STATUS_RANK[a.status] - STATUS_RANK[b.status]) || (b.established - a.established));

  let warningCount = 0;
  let criticalCount = 0;
  for (const item of items) {
    if (item.status === 'critical') criticalCount += 1;
    else if (item.status === 'warning') warningCount += 1;
  }

  return {
    ok: true,
    checkedAt: Date.now(),
    cdpPort: resolvedCdpPort,
    totalSidecars: items.length,
    warningCount,
    criticalCount,
    items
  };
}

async function restartSidecar({ pid, selfPid, cdpPort = DEFAULT_CDP_PORT } = {}) {
  const targetPid = toPositiveInt(pid);
  if (!targetPid) {
    return { ok: false, statusCode: 400, error: '目标 PID 必须是正整数' };
  }

  const selfPidNum = toPositiveInt(selfPid);
  const report = await inspectSidecars({ selfPid: selfPidNum, cdpPort });
  if (!report.ok) {
    return { ok: false, statusCode: 500, error: report.error || '无法读取当前 Sidecar 列表' };
  }

  const target = report.items.find((item) => item.pid === targetPid);
  if (!target) {
    return {
      ok: false,
      statusCode: 403,
      error: '目标 PID 不是受控的 Antigravity Sidecar，已拒绝操作'
    };
  }

  if (selfPidNum && targetPid === selfPidNum) {
    return {
      ok: true,
      selfRestart: true,
      pid: targetPid,
      pluginId: target.pluginId,
      sidecarId: target.sidecarId,
      message: '将在响应返回后安全重启本插件 Sidecar'
    };
  }

  try {
    await execFileAsync('taskkill.exe', ['/PID', String(targetPid), '/F'], {
      timeout: TASKKILL_TIMEOUT_MS,
      windowsHide: true
    });
  } catch (killErr) {
    try {
      process.kill(targetPid, 'SIGTERM');
    } catch (fallbackErr) {
      if (!fallbackErr || fallbackErr.code !== 'ESRCH') {
        return {
          ok: false,
          statusCode: 500,
          error: (fallbackErr && fallbackErr.message) || (killErr && killErr.message) || '终止进程失败'
        };
      }
    }
  }

  await delay(300);
  return {
    ok: true,
    selfRestart: false,
    pid: targetPid,
    pluginId: target.pluginId,
    sidecarId: target.sidecarId,
    message: '已终止旧进程，Antigravity 守护将自动拉起新实例并清空僵死连接'
  };
}

async function reloadPluginIframes({ cdpPort = DEFAULT_CDP_PORT, pluginId = '' } = {}) {
  const cleanPluginId = String(pluginId || '').trim();
  if (cleanPluginId && !SAFE_PLUGIN_ID_RE.test(cleanPluginId)) {
    return { ok: false, statusCode: 400, error: '无效的 pluginId 参数' };
  }

  if (!globalThis.WebSocket) {
    return { ok: false, error: '当前 Node 运行时不支持内置 WebSocket' };
  }

  const resolvedCdpPort = resolvePort(cdpPort, DEFAULT_CDP_PORT);
  const targets = await fetchCdpTargets(resolvedCdpPort);
  const hostPage = targets.find(
    (t) => t && t.type === 'page' && typeof t.url === 'string' && t.url.startsWith('https://127.0.0.1') && t.webSocketDebuggerUrl
  );
  if (!hostPage) {
    return { ok: false, error: `未在 CDP 端口 ${resolvedCdpPort} 找到可用的 Antigravity 主页面` };
  }

  const expr = `(() => {
    const targetPluginId = ${JSON.stringify(cleanPluginId.toLowerCase())};
    const prefix = targetPluginId ? ('plugin://' + targetPluginId + '--') : '';
    const urls = [];
    const frames = document.querySelectorAll('iframe[src^="plugin://"]');
    for (const f of frames) {
      const src = String(f.getAttribute('src') || f.src || '');
      const srcLower = src.toLowerCase();
      if (!srcLower.startsWith('plugin://')) continue;
      if (srcLower.includes('media-proxy') || f.classList.contains('agy-prism-media-el') || f.closest('.agy-prism-media-el')) {
        continue;
      }
      try {
        if (f.contentDocument && f.contentDocument.querySelector('.agy-prism-media-el')) continue;
      } catch {}
      if (prefix) {
        if (!srcLower.startsWith(prefix)) continue;
      } else {
        const rect = f.getBoundingClientRect();
        const isZeroSize = rect.width === 0 && rect.height === 0;
        const parent = f.parentElement;
        const hasSpinner = Boolean(parent && (parent.classList.contains('animate-spin') || parent.querySelector('.animate-spin')));
        if (!isZeroSize && !hasSpinner) continue;
      }
      f.src = f.src;
      urls.push(src);
    }
    return { reloadedCount: urls.length, urls };
  })()`;

  try {
    const res = await evaluateCdp(hostPage.webSocketDebuggerUrl, expr, CDP_WS_TIMEOUT_MS);
    const urls = Array.isArray(res && res.urls) ? res.urls : [];
    return {
      ok: true,
      reloadedCount: Number.isInteger(res && res.reloadedCount) ? res.reloadedCount : urls.length,
      urls
    };
  } catch (err) {
    return {
      ok: false,
      error: err && err.message ? err.message : 'CDP 重载插件 iframe 失败'
    };
  }
}

module.exports = {
  inspectSidecars,
  restartSidecar,
  reloadPluginIframes
};

