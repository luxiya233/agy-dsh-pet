'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');

const CDN_BASES = [
  'https://cdn.jsdelivr.net/gh/hunmer/aboutme-pets@main/',
  'https://raw.githubusercontent.com/hunmer/aboutme-pets/main/'
];

const FALLBACK_CATALOG = [
  { id: 'gemini', name: '墨璃（Gemini 猫耳娘）', count: 100, hasAudio: true },
  { id: 'dsh1', name: '蓝毛小女仆·新动作包', count: 167, hasAudio: true },
  { id: 'dsh', name: '蓝毛小女仆', count: 101, hasAudio: false },
  { id: 'claude', name: 'Claude 动作包', count: 166, hasAudio: true },
  { id: 'gpt', name: 'GPT 动作包', count: 92, hasAudio: false },
  { id: 'qwen', name: 'Qwen 动作包', count: 106, hasAudio: true },
  { id: 'glm', name: 'GLM 蓝狐耳娘', count: 97, hasAudio: true },
  { id: 'grok', name: 'Grok 金发小魔女', count: 106, hasAudio: true },
  { id: 'kimi', name: 'Kimi 星芒小女仆', count: 105, hasAudio: true }
];

function httpGetBuffer(url, timeoutMs = 25000, redirects = 0, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Too many redirects'));
    const mod = url.startsWith('https:') ? https : http;
    let settled = false;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };
    const req = mod.get(
      url,
      {
        headers: { 'User-Agent': 'agy-dsh-pet/1.3' },
        timeout: timeoutMs
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          httpGetBuffer(next, timeoutMs, redirects + 1, maxBytes).then((v) => done(null, v), (e) => done(e));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          return done(new Error(`HTTP ${res.statusCode} for ${url}`));
        }
        const chunks = [];
        let total = 0;
        res.on('data', (c) => {
          total += c.length;
          if (total > maxBytes) {
            req.destroy();
            done(new Error(`Response too large (>${maxBytes} bytes) for ${url}`));
            return;
          }
          chunks.push(c);
        });
        res.on('error', (err) => done(err));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      }
    );
    req.on('timeout', () => {
      req.destroy();
      done(new Error(`Timeout fetching ${url}`));
    });
    req.on('error', (err) => done(err));
  });
}

function encodeRelPath(rel) {
  return rel
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function resolveSafeCachePath(baseDir, relSegments) {
  const root = path.resolve(baseDir);
  const resolved = path.resolve(root, ...relSegments);
  const rootPrefix = root.endsWith(path.sep) ? root : root + path.sep;
  if (resolved !== root && !resolved.startsWith(rootPrefix)) {
    throw new Error('Path traversal blocked');
  }
  return resolved;
}

function createAboutmeFetcher(cacheDir, writeBufferAtomic) {
  return async function fetchAboutmeAsset(relPath, cacheSegments, maxAgeMs = 7 * 24 * 3600 * 1000) {
    const localPath = resolveSafeCachePath(cacheDir, cacheSegments);
    try {
      const st = await fs.promises.stat(localPath);
      if (st.size > 0 && Date.now() - st.mtimeMs < maxAgeMs) {
        return await fs.promises.readFile(localPath);
      }
    } catch {}

    const encoded = encodeRelPath(relPath);
    let lastErr = null;
    for (const base of CDN_BASES) {
      try {
        const buf = await httpGetBuffer(base + encoded, 30000);
        if (buf && buf.length > 0) {
          writeBufferAtomic(localPath, buf);
          return buf;
        }
      } catch (err) {
        lastErr = err;
      }
    }
    try {
      return await fs.promises.readFile(localPath);
    } catch {}
    throw lastErr || new Error(`Failed to fetch ${relPath}`);
  };
}

module.exports = {
  CDN_BASES,
  FALLBACK_CATALOG,
  httpGetBuffer,
  encodeRelPath,
  resolveSafeCachePath,
  createAboutmeFetcher
};
