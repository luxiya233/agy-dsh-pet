'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');

const OVERLAY_JS_PATH = path.join(__dirname, 'overlay.js');

function discoverCdpPorts() {
  const ports = [];
  const addPort = (p) => {
    const n = parseInt(String(p || ''), 10);
    if (Number.isFinite(n) && n > 1024 && n < 65536 && !ports.includes(n)) ports.push(n);
  };
  if (process.env.AGY_PET_CDP_PORT) addPort(process.env.AGY_PET_CDP_PORT);
  addPort(9339);

  // Also check Chromium DevToolsActivePort in Antigravity userData folders (Windows / macOS / Linux)
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const activePortCandidates = [
    path.join(appData, 'Antigravity', 'DevToolsActivePort'),
    path.join(appData, 'antigravity', 'DevToolsActivePort'),
    path.join(localApp, 'Antigravity', 'DevToolsActivePort'),
    path.join(os.homedir(), 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort'),
    path.join(os.homedir(), '.config', 'Antigravity', 'DevToolsActivePort'),
    path.join(os.homedir(), '.config', 'antigravity', 'DevToolsActivePort')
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
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
  });
}

function isAntigravityHostPage(target, excludeOrigin = '') {
  if (!target || target.type !== 'page' || !target.webSocketDebuggerUrl) return false;
  const url = String(target.url || '');
  if (!/^https?:\/\/(127\.0\.0\.1|localhost):\d+\//i.test(url)) return false;
  if (/^devtools:|^chrome-extension:|^plugin:|^data:/i.test(url)) return false;
  if (/\/ui\.html(\?|$)/i.test(url)) return false;
  if (excludeOrigin && url.startsWith(excludeOrigin)) return false;
  return true;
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

async function mountInAntigravity({ serverUrl, token, buildId }) {
  const excludeOrigin = String(serverUrl || '').replace(/\/+$/, '');
  const probe = await findHostTargets(excludeOrigin);
  if (!probe.ok) {
    return { ok: false, cdpPort: null, mountedCount: 0, error: probe.error };
  }

  const overlayCode = fs.readFileSync(OVERLAY_JS_PATH, 'utf8');
  let mountedCount = 0;
  let lastErr = '';

  for (const target of probe.targets) {
    try {
      // Quick check if exact same build + serverUrl is already healthy inside this page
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
    error: mountedCount > 0 ? '' : (lastErr || 'Mount returned false')
  };
}

async function unmountFromAntigravity() {
  const probe = await findHostTargets();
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
