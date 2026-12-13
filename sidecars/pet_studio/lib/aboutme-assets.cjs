'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');

const CDN_BASES = [
  'https://cdn.jsdelivr.net/gh/hunmer/aboutme-pets@main/',
  'https://raw.githubusercontent.com/hunmer/aboutme-pets/main/'
];

const PACK_DEFAULT_NAMES = {
  gemini: '墨璃', gpt: '白龙娘', claude: 'Claude',
  qwen: 'Qwen', glm: '蓝狐娘', grok: '小魔女',
  kimi: '星芒女仆', dsh: '蓝毛女仆', dsh1: '蓝毛女仆·新'
};
const PACK_CATALOG_LABELS = {
  gemini: '墨璃（Gemini 猫耳娘）', gpt: '白龙娘（GPT）', claude: 'Claude',
  qwen: 'Qwen', glm: '蓝狐娘（GLM）', grok: '小魔女（Grok）',
  kimi: '星芒女仆（Kimi）', dsh: '蓝毛女仆', dsh1: '蓝毛女仆·新'
};

function stripPackSuffix(name, fallback = '') {
  return String(name || '').replace(/\s*[·・]?(?:新)?动作包\s*$/u, '').trim() || String(fallback || '');
}
function getPackDefaultName(packId, fallbackName = '') {
  return Object.prototype.hasOwnProperty.call(PACK_DEFAULT_NAMES, packId) ? PACK_DEFAULT_NAMES[packId] : stripPackSuffix(fallbackName, packId);
}
function getPackCatalogLabel(packId, fallbackName = '') {
  return Object.prototype.hasOwnProperty.call(PACK_CATALOG_LABELS, packId) ? PACK_CATALOG_LABELS[packId] : stripPackSuffix(fallbackName, packId);
}

const FALLBACK_CATALOG = [
  { id: 'gemini', name: PACK_CATALOG_LABELS.gemini, petName: PACK_DEFAULT_NAMES.gemini, count: 100, hasAudio: true },
  { id: 'dsh1', name: PACK_CATALOG_LABELS.dsh1, petName: PACK_DEFAULT_NAMES.dsh1, count: 167, hasAudio: true },
  { id: 'dsh', name: PACK_CATALOG_LABELS.dsh, petName: PACK_DEFAULT_NAMES.dsh, count: 101, hasAudio: false },
  { id: 'claude', name: PACK_CATALOG_LABELS.claude, petName: PACK_DEFAULT_NAMES.claude, count: 166, hasAudio: true },
  { id: 'gpt', name: PACK_CATALOG_LABELS.gpt, petName: PACK_DEFAULT_NAMES.gpt, count: 91, hasAudio: false },
  { id: 'qwen', name: PACK_CATALOG_LABELS.qwen, petName: PACK_DEFAULT_NAMES.qwen, count: 106, hasAudio: true },
  { id: 'glm', name: PACK_CATALOG_LABELS.glm, petName: PACK_DEFAULT_NAMES.glm, count: 97, hasAudio: true },
  { id: 'grok', name: PACK_CATALOG_LABELS.grok, petName: PACK_DEFAULT_NAMES.grok, count: 106, hasAudio: true },
  { id: 'kimi', name: PACK_CATALOG_LABELS.kimi, petName: PACK_DEFAULT_NAMES.kimi, count: 105, hasAudio: true }
];

function httpGetBuffer(url, timeoutMs = 15000, redirects = 0, maxBytes = 25 * 1024 * 1024) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Too many redirects'));
    const mod = url.startsWith('https:') ? https : http;
    let settled = false;
    let hardTimer = null;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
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
          if (hardTimer) {
            clearTimeout(hardTimer);
            hardTimer = null;
          }
          let next;
          try {
            next = new URL(res.headers.location, url).toString();
          } catch (err) {
            return done(err);
          }
          const remainingMs = Math.max(1000, deadline - Date.now());
          httpGetBuffer(next, remainingMs, redirects + 1, maxBytes).then((v) => done(null, v), (e) => done(e));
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
    hardTimer = setTimeout(() => {
      req.destroy();
      done(new Error(`Timeout fetching ${url}`));
    }, timeoutMs);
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

async function writeBufferAtomicAsync(filePath, buf) {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  try {
    await fs.promises.writeFile(tmp, buf);
    await fs.promises.rename(tmp, filePath);
  } catch (err) {
    await fs.promises.unlink(tmp).catch(() => {});
    throw err;
  }
}

function createAboutmeFetcher(cacheDir, writeBufferAtomic) {
  return async function fetchAboutmeAsset(relPath, cacheSegments, maxAgeMs = 7 * 24 * 3600 * 1000, opts = {}) {
    const localPath = resolveSafeCachePath(cacheDir, cacheSegments);
    try {
      const st = await fs.promises.stat(localPath);
      if (st.size > 0 && Date.now() - st.mtimeMs < maxAgeMs) {
        return await fs.promises.readFile(localPath);
      }
    } catch {}

    const encoded = encodeRelPath(relPath);
    let lastErr = null;
    let fetched = null;
    for (const base of CDN_BASES) {
      try {
        const buf = await httpGetBuffer(base + encoded, 18000);
        if (buf && buf.length > 0) {
          fetched = buf;
          break;
        }
      } catch (err) {
        lastErr = err;
      }
    }
    if (fetched) {
      const canWrite = typeof opts?.shouldWrite === 'function' ? Boolean(opts.shouldWrite()) : true;
      if (canWrite) {
        if (opts?.awaitWrite) await writeBufferAtomicAsync(localPath, fetched);
        else void writeBufferAtomicAsync(localPath, fetched).catch(() => {});
      }
      return fetched;
    }
    try {
      return await fs.promises.readFile(localPath);
    } catch {}
    throw lastErr || new Error(`Failed to fetch ${relPath}`);
  };
}

module.exports = {
  CDN_BASES,
  PACK_DEFAULT_NAMES,
  PACK_CATALOG_LABELS,
  FALLBACK_CATALOG,
  stripPackSuffix,
  getPackDefaultName,
  getPackCatalogLabel,
  httpGetBuffer,
  encodeRelPath,
  resolveSafeCachePath,
  createAboutmeFetcher
};
