'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');

const OVERLAY_JS_PATH = path.join(__dirname, 'overlay.js');
const OVERLAY_MODULE_PATHS = [
  path.join(__dirname, 'overlay-modules', 'sfx.js'),
  path.join(__dirname, 'overlay-modules', 'pose-scheduler.js'),
  path.join(__dirname, 'overlay-modules', 'lines.js'),
  path.join(__dirname, 'overlay-modules', 'styles.js'),
  path.join(__dirname, 'overlay-modules', 'token-speed.js')
];
let cachedOverlay = { sig: '', code: '' };

function readOverlayCode() {
  const files = [...OVERLAY_MODULE_PATHS.filter((p) => fs.existsSync(p)), OVERLAY_JS_PATH];
  const sig = files
    .map((p) => {
      const st = fs.statSync(p);
      return `${p}:${st.mtimeMs}:${st.size}`;
    })
    .join('|');
  if (cachedOverlay.code && cachedOverlay.sig === sig) {
    return cachedOverlay.code;
  }
  const parts = files.map((p) => fs.readFileSync(p, 'utf8'));
  const code = parts.join('\n;\n');
  cachedOverlay = { sig, code };
  return code;
}

function discoverCdpPorts() {
  const ports = [];
  const addPort = (p) => {
    const n = parseInt(String(p || ''), 10);
    if (Number.isFinite(n) && n > 1024 && n < 65536 && !ports.includes(n)) ports.push(n);
  };
  if (process.env.AGY_PET_CDP_PORT) addPort(process.env.AGY_PET_CDP_PORT);
  addPort(9339);

  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const activePortCandidates = [
    path.join(appData, 'Antigravity', 'DevToolsActivePort'),
    path.join(appData, 'antigravity', 'DevToolsActivePort'),
    path.join(localApp, 'Antigravity', 'DevToolsActivePort')
  ];
  for (const fp of activePortCandidates) {
    try {
      if (fs.existsSync(fp)) {
        const firstLine = fs.readFileSync(fp, 'utf8').split(/\r?\n/)[0].trim();
        addPort(firstLine);
      }
    } catch {}
  }
  return ports;
}

function httpGetJson(url, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > 4 * 1024 * 1024) {
          req.destroy(new Error('CDP JSON too large'));
          return;
        }
        chunks.push(c);
      });
      res.on('error', reject);
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
  });
}

function normalizeOrigin(rawUrl) {
  try {
    return new URL(String(rawUrl || '')).origin.toLowerCase();
  } catch {
    return '';
  }
}

function isAntigravityHostPage(target, excludeOrigin = '') {
  if (!target || target.type !== 'page' || !target.webSocketDebuggerUrl) return false;
  const rawUrl = String(target.url || '');
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') return false;
  if (!parsed.port) return false;
  if (/\/ui\.html$/i.test(parsed.pathname)) return false;

  const exclNorm = normalizeOrigin(excludeOrigin);
  if (exclNorm && parsed.origin.toLowerCase() === exclNorm) return false;

  // Verify Antigravity host window characteristics so we never inject into unrelated localhost dev tabs
  const title = String(target.title || '');
  const isAgyTitle = /antigravity/i.test(title);
  const isAgyPath = /^\/(c\/|workbench\/|agent\/)/i.test(parsed.pathname);
  return isAgyTitle || isAgyPath;
}

async function findHostTargets(excludeOrigin = '') {
  const ports = discoverCdpPorts();
  for (const port of ports) {
    try {
      const list = await httpGetJson(`http://127.0.0.1:${port}/json/list`, 1800);
      if (!Array.isArray(list)) continue;
      const hosts = list.filter((t) => isAntigravityHostPage(t, excludeOrigin));
      if (hosts.length > 0) {
        return { ok: true, port, targets: hosts };
      }
    } catch {}
  }
  return { ok: false, port: null, targets: [], error: 'Antigravity CDP port unreachable (expected --remote-debugging-port=9339)' };
}

function evaluateEphemeral(wsUrl, expression, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const WS = globalThis.WebSocket;
    if (!WS) return reject(new Error('Node WebSocket API unavailable'));
    let settled = false;
    const ws = new WS(wsUrl);
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { ws.close(); } catch {}
      reject(new Error('CDP evaluate timeout'));
    }, timeoutMs);
    timer.unref?.();

    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      if (err) reject(err);
      else resolve(val);
    };

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: {
          expression,
          awaitPromise: true,
          returnByValue: true
        }
      }));
    });

    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
        if (msg.id !== 1) return;
        if (msg.error) {
          finish(new Error(msg.error.message || 'CDP error'));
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

    ws.addEventListener('error', () => finish(new Error('CDP WebSocket error')));
    ws.addEventListener('close', () => {
      if (!settled) finish(new Error('CDP WebSocket closed before reply'));
    });
  });
}

async function mountInAntigravity({ serverUrl, token, buildId, onOriginsDiscovered }) {
  const excludeOrigin = String(serverUrl || '').replace(/\/+$/, '');
  const probe = await findHostTargets(excludeOrigin);
  if (!probe.ok) {
    return { ok: false, cdpPort: null, mountedCount: 0, mountedOrigins: [], error: probe.error };
  }

  const discoveredOrigins = [...new Set(probe.targets.map((t) => normalizeOrigin(t.url)).filter(Boolean))];
  if (typeof onOriginsDiscovered === 'function' && discoveredOrigins.length > 0) {
    try { onOriginsDiscovered(discoveredOrigins); } catch {}
  }

  let overlayCode = null;
  let mountedCount = 0;
  let lastErr = '';

  for (const target of probe.targets) {
    try {
      const checkExpr = `(() => {
        const cur = window.__AGY_DSH_PET_INSTANCE__;
        if (cur && cur.alive && cur.buildId === ${JSON.stringify(buildId)} && cur.serverUrl === ${JSON.stringify(serverUrl)} && document.getElementById('agy-dsh-pet-stage')) {
          return { mounted: true, reused: true };
        }
        return { mounted: false };
      })()`;
      const check = await evaluateEphemeral(target.webSocketDebuggerUrl, checkExpr, 3500);
      if (check && check.mounted) {
        mountedCount += 1;
        continue;
      }

      if (overlayCode === null) {
        overlayCode = readOverlayCode();
      }
      const mountExpr = `(() => {
        window.__AGY_DSH_PET_BOOT__ = ${JSON.stringify({ serverUrl, token: token || '', buildId })};
        ${overlayCode}
        return { mounted: Boolean(document.getElementById('agy-dsh-pet-stage')), reused: false };
      })()`;
      const res = await evaluateEphemeral(target.webSocketDebuggerUrl, mountExpr, 8000);
      if (res && res.mounted) mountedCount += 1;
    } catch (err) {
      lastErr = err.message;
    }
  }

  return {
    ok: mountedCount > 0,
    cdpPort: probe.port,
    targetCount: probe.targets.length,
    mountedCount,
    mountedOrigins: discoveredOrigins,
    error: mountedCount > 0 ? '' : (lastErr || 'Mount returned false')
  };
}

async function unmountFromAntigravity(excludeOrigin = '') {
  const probe = await findHostTargets(excludeOrigin);
  if (!probe.ok) return { ok: true, unmountedCount: 0 };
  let unmountedCount = 0;
  for (const target of probe.targets) {
    try {
      await evaluateEphemeral(
        target.webSocketDebuggerUrl,
        `(() => { if (typeof window.__AGY_DSH_PET_UNMOUNT__ === 'function') { window.__AGY_DSH_PET_UNMOUNT__(); return true; } return false; })()`,
        3000
      );
      unmountedCount += 1;
    } catch {}
  }
  return { ok: true, unmountedCount };
}

module.exports = {
  findHostTargets,
  mountInAntigravity,
  unmountFromAntigravity
};
