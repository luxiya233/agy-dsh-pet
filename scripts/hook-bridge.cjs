#!/usr/bin/env node
'use strict';

// Ultra-fast non-blocking Antigravity lifecycle hook bridge -> local agy-dsh-pet sidecar (/api/event).
// Strictly writes "{}\n" on stdout and exits 0 on every path so it never blocks or mutates tool permissions.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');

const EVENT_ARG = String(process.argv[2] || '').trim().slice(0, 48);
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const MAX_STDIN_BYTES = 2 * 1024 * 1024;
const TAIL_KEEP_BYTES = 64 * 1024;
const HTTP_TIMEOUT_MS = 280;
const HARD_DEADLINE_MS = 950;

let finished = false;
function finish() {
  if (finished) return;
  finished = true;
  clearTimeout(hardTimer);
  try {
    process.stdout.write('{}\n');
  } catch {}
  process.exitCode = 0;
}

const hardTimer = setTimeout(() => {
  finish();
  process.exit(0);
}, HARD_DEADLINE_MS);
hardTimer.unref?.();

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

function readServerCandidates() {
  const files = [];
  if (process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR) {
    files.push(path.join(path.resolve(process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR), 'server_info.json'));
  }
  files.push(
    path.join(os.homedir(), '.gemini', 'antigravity', 'sidecar_data', 'agy-dsh-pet', 'pet_studio', 'data', 'server_info.json'),
    path.join(PLUGIN_ROOT, 'runtime_server.json')
  );

  const raw = [];
  for (const file of files) {
    try {
      if (!fs.existsSync(file)) continue;
      const st = fs.statSync(file);
      const info = JSON.parse(fs.readFileSync(file, 'utf8'));
      const port = Number(info && info.port);
      const host = String((info && info.host) || '127.0.0.1');
      if (host !== '127.0.0.1' || !Number.isInteger(port) || port <= 0 || port > 65535) continue;
      raw.push({
        host,
        port,
        token: info.token ? String(info.token) : '',
        alive: isPidAlive(info.pid),
        mtimeMs: st.mtimeMs || 0
      });
    } catch {}
  }

  // Sort by live PID and newest mtime BEFORE deduplicating by port so fresher token/info wins
  raw.sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    return b.mtimeMs - a.mtimeMs;
  });

  const seenPorts = new Set();
  const candidates = [];
  for (const c of raw) {
    if (seenPorts.has(c.port)) continue;
    seenPorts.add(c.port);
    candidates.push(c);
  }
  return candidates;
}

function summarizeError(errVal) {
  if (!errVal) return '';
  let text = '';
  if (typeof errVal === 'string') {
    text = errVal;
  } else if (typeof errVal === 'object') {
    text = String(errVal.message || errVal.error || JSON.stringify(errVal));
  } else {
    text = String(errVal);
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, 180);
}

function parsePayloadFallback(headBuf, tailBuf) {
  const combined = `${headBuf.toString('utf8')}\n${tailBuf.toString('utf8')}`;
  const getStr = (re) => {
    const m = combined.match(re);
    if (!m) return '';
    try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; }
  };
  const errStr =
    getStr(/"error"\s*:\s*"((?:\\.|[^"\\]){1,240})"/) ||
    getStr(/"error"\s*:\s*\{[^{}]{0,200}"message"\s*:\s*"((?:\\.|[^"\\]){1,240})"/);
  return {
    hookEventName: getStr(/"hookEventName"\s*:\s*"((?:\\.|[^"\\]){1,64})"/),
    toolName: getStr(/"name"\s*:\s*"((?:\\.|[^"\\]){1,64})"/) || getStr(/"toolName"\s*:\s*"((?:\\.|[^"\\]){1,64})"/),
    error: errStr,
    terminationReason: getStr(/"terminationReason"\s*:\s*"((?:\\.|[^"\\]){1,64})"/),
    conversationId: getStr(/"conversationId"\s*:\s*"([a-fA-F0-9-]{8,64})"/),
    modelName: getStr(/"modelName"\s*:\s*"((?:\\.|[^"\\]){1,64})"/)
  };
}

const chunks = [];
let totalBytes = 0;
let overflowed = false;
let tailBuf = Buffer.alloc(0);

process.stdin.on('data', (buf) => {
  const chunk = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf), 'utf8');
  if (!overflowed && totalBytes + chunk.length <= MAX_STDIN_BYTES) {
    chunks.push(chunk);
    totalBytes += chunk.length;
  } else {
    overflowed = true;
    const merged = Buffer.concat([tailBuf, chunk]);
    tailBuf = merged.length > TAIL_KEEP_BYTES ? merged.subarray(merged.length - TAIL_KEEP_BYTES) : merged;
  }
});

process.stdin.on('error', finish);
process.stdin.on('end', () => {
  let payload = {};
  const headBuf = Buffer.concat(chunks);
  if (!overflowed) {
    const raw = headBuf.toString('utf8').trim();
    if (raw) {
      try {
        payload = JSON.parse(raw);
      } catch {
        payload = parsePayloadFallback(headBuf, tailBuf);
      }
    }
  } else {
    payload = parsePayloadFallback(headBuf.subarray(0, 8192), tailBuf);
  }

  const type = EVENT_ARG || String(payload.hookEventName || '').trim().slice(0, 48);
  const toolName = String((payload.toolCall && payload.toolCall.name) || payload.toolName || '').trim().slice(0, 64);
  const rawExit = payload.exitCode ?? payload.exitStatus ?? (payload.toolResult && payload.toolResult.exitCode);
  const exitFailed = rawExit !== undefined && rawExit !== null && rawExit !== '' && Number.isFinite(Number(rawExit)) && Number(rawExit) !== 0;
  const canceled = payload.canceled === true || payload.cancelled === true;
  const error =
    summarizeError(payload.error || (payload.toolResult && payload.toolResult.error)) ||
    (exitFailed ? `exitCode=${rawExit}` : '') ||
    (canceled ? 'canceled' : '');
  const terminationReason = String(payload.terminationReason || '').trim().slice(0, 64);
  const conversationId = String(payload.conversationId || payload.conversation_id || '').trim().slice(0, 64);
  const modelName = String(payload.modelName || '').trim().slice(0, 64);

  if (type === 'PostToolUse' && !error && !toolName) {
    finish();
    return;
  }

  const candidates = readServerCandidates();
  if (candidates.length === 0) {
    finish();
    return;
  }

  const body = Buffer.from(
    JSON.stringify({
      type,
      toolName,
      error,
      terminationReason,
      conversationId,
      modelName,
      ts: Date.now()
    }),
    'utf8'
  );

  const tryCandidate = (idx) => {
    if (finished || idx >= candidates.length) {
      finish();
      return;
    }
    const info = candidates[idx];
    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': body.length
    };
    if (info.token) headers['X-Sidecar-Token'] = info.token;

    let settled = false;
    const fallbackNext = () => {
      if (settled) return;
      settled = true;
      tryCandidate(idx + 1);
    };
    const done = () => {
      if (settled) return;
      settled = true;
      finish();
    };

    const req = http.request(
      {
        hostname: info.host,
        port: info.port,
        path: '/api/event',
        method: 'POST',
        headers,
        timeout: HTTP_TIMEOUT_MS
      },
      (res) => {
        res.resume();
        res.on('error', fallbackNext);
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            done();
          } else {
            fallbackNext();
          }
        });
      }
    );
    req.on('error', fallbackNext);
    req.on('timeout', () => {
      req.destroy();
      fallbackNext();
    });
    req.write(body);
    req.end();
  };

  tryCandidate(0);
});
