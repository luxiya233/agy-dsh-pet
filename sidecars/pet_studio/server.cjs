#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { mountInAntigravity, unmountFromAntigravity } = require('./cdp-injector.cjs');

const PLUGIN_ID = 'agy-dsh-pet';
const SIDECAR_ID = 'pet_studio';
const BIND_HOST = '127.0.0.1';
const PLUGIN_ROOT = path.resolve(__dirname, '..', '..');
const UI_HTML_PATH = path.join(__dirname, 'ui.html');
const OVERLAY_BUILD_ID = 'embed-v1.2-' + Date.now().toString(36);

const DATA_DIR = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR
  ? path.resolve(process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR)
  : path.join(os.homedir(), '.gemini', 'antigravity', 'sidecar_data', PLUGIN_ID, SIDECAR_ID, 'data');

const CACHE_DIR = path.join(DATA_DIR, 'cache');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const SERVER_INFO_PATH = path.join(DATA_DIR, 'server_info.json');
const RUNTIME_PTR_PATH = path.join(PLUGIN_ROOT, 'runtime_server.json');

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,48}$/;

const CDN_BASES = [
  'https://cdn.jsdelivr.net/gh/hunmer/aboutme-pets@main/',
  'https://raw.githubusercontent.com/hunmer/aboutme-pets/main/'
];

const FALLBACK_CATALOG = [
  { id: 'gemini', name: 'Gemini 猫耳娘', count: 100, hasAudio: true },
  { id: 'dsh1', name: '蓝毛小女仆·新动作包', count: 167, hasAudio: true },
  { id: 'dsh', name: '蓝毛小女仆', count: 101, hasAudio: false },
  { id: 'claude', name: 'Claude 动作包', count: 166, hasAudio: true },
  { id: 'gpt', name: 'GPT 动作包', count: 92, hasAudio: false },
  { id: 'qwen', name: 'Qwen 动作包', count: 106, hasAudio: true },
  { id: 'glm', name: 'GLM 蓝狐耳娘', count: 97, hasAudio: true },
  { id: 'grok', name: 'Grok 金发小魔女', count: 106, hasAudio: true },
  { id: 'kimi', name: 'Kimi 星芒小女仆', count: 105, hasAudio: true }
];

const DEFAULT_CONFIG = {
  version: 1,
  autoLaunchDesktop: true,
  desktopVisible: true,
  weatherCity: '',
  physics: {
    gravity: 1450,
    bounce: 0.56,
    friction: 0.9,
    throwPower: 1.0,
    topBounce: true,
    petCollision: true,
    impactAnim: true
  },
  timing: {
    whisperSec: 28,
    sleepTalkSec: 45,
    balanceSec: 900,
    bubbleAutoHideSec: 12,
    roamIntervalSec: 18
  },
  notifications: {
    enabled: true,
    onTurnDone: true,
    onWaiting: true
  },
  pets: [
    {
      id: 'pet-1',
      name: 'Gemini 猫耳娘',
      pack: 'gemini',
      size: 220,
      enabled: true,
      lockedScreen: false,
      roamEnabled: true,
      whisperEnabled: true,
      workStatusEnabled: true,
      balanceEnabled: true,
      soundEnabled: false,
      soundVolume: 0.65,
      corner: 'bottom-right',
      marginX: 36,
      marginY: 18
    }
  ],
  todos: []
};

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function randomSuffix() {
  return crypto.randomBytes(4).toString('hex');
}

function writeBufferAtomic(filePath, buf) {
  ensureDir(path.dirname(filePath));
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}.${randomSuffix()}`;
  fs.writeFileSync(tmp, buf);
  try {
    fs.renameSync(tmp, filePath);
  } catch {
    fs.copyFileSync(tmp, filePath);
    try { fs.rmSync(tmp, { force: true }); } catch {}
  }
}

function writeJsonAtomic(filePath, obj) {
  writeBufferAtomic(filePath, Buffer.from(JSON.stringify(obj, null, 2) + '\n', 'utf8'));
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function clamp(n, min, max, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function normalizePet(raw, idx) {
  const def = DEFAULT_CONFIG.pets[0];
  const p = raw && typeof raw === 'object' ? raw : {};
  const id = String(p.id || `pet-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || `pet-${idx + 1}`;
  const pack = String(p.pack || 'gemini').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'gemini';
  const corners = ['bottom-right', 'bottom-left', 'top-right', 'top-left'];
  return {
    id,
    name: String(p.name || (pack === 'gemini' ? 'Gemini 猫耳娘' : pack)).trim().slice(0, 32) || 'Gemini 猫耳娘',
    pack,
    size: Math.round(clamp(p.size, 110, 480, def.size)),
    enabled: p.enabled !== false,
    lockedScreen: Boolean(p.lockedScreen),
    roamEnabled: p.roamEnabled !== false,
    whisperEnabled: p.whisperEnabled !== false,
    workStatusEnabled: p.workStatusEnabled !== false,
    balanceEnabled: p.balanceEnabled !== false,
    soundEnabled: Boolean(p.soundEnabled),
    soundVolume: Math.round(clamp(p.soundVolume, 0, 1, def.soundVolume) * 100) / 100,
    corner: corners.includes(p.corner) ? p.corner : 'bottom-right',
    marginX: Math.round(clamp(p.marginX, 0, 1200, def.marginX)),
    marginY: Math.round(clamp(p.marginY, 0, 1200, def.marginY))
  };
}

function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const phys = src.physics && typeof src.physics === 'object' ? src.physics : {};
  const tm = src.timing && typeof src.timing === 'object' ? src.timing : {};
  const ntf = src.notifications && typeof src.notifications === 'object' ? src.notifications : {};
  const petsRaw = Array.isArray(src.pets) && src.pets.length > 0 ? src.pets : DEFAULT_CONFIG.pets;
  const seenIds = new Set();
  const pets = [];
  for (let i = 0; i < petsRaw.length && pets.length < 6; i++) {
    const np = normalizePet(petsRaw[i], i);
    if (seenIds.has(np.id)) np.id = `${np.id}-${i + 1}`;
    seenIds.add(np.id);
    pets.push(np);
  }
  const todos = Array.isArray(src.todos)
    ? src.todos
        .filter((t) => t && typeof t === 'object' && String(t.text || '').trim())
        .slice(0, 60)
        .map((t, i) => ({
          id: String(t.id || `td-${Date.now()}-${i}`),
          text: String(t.text).trim().slice(0, 120),
          dueAt: t.dueAt ? String(t.dueAt) : '',
          done: Boolean(t.done),
          createdAt: Number(t.createdAt) || Date.now()
        }))
    : [];

  return {
    version: 1,
    autoLaunchDesktop: src.autoLaunchDesktop !== false,
    desktopVisible: src.desktopVisible !== false,
    weatherCity: String(src.weatherCity || '').trim().slice(0, 48),
    physics: {
      gravity: Math.round(clamp(phys.gravity, 0, 3600, DEFAULT_CONFIG.physics.gravity)),
      bounce: Math.round(clamp(phys.bounce, 0.1, 0.95, DEFAULT_CONFIG.physics.bounce) * 100) / 100,
      friction: Math.round(clamp(phys.friction, 0.5, 0.99, DEFAULT_CONFIG.physics.friction) * 100) / 100,
      throwPower: Math.round(clamp(phys.throwPower, 0.2, 2.5, DEFAULT_CONFIG.physics.throwPower) * 100) / 100,
      topBounce: phys.topBounce !== false,
      petCollision: phys.petCollision !== false,
      impactAnim: phys.impactAnim !== false
    },
    timing: {
      whisperSec: Math.round(clamp(tm.whisperSec, 8, 600, DEFAULT_CONFIG.timing.whisperSec)),
      sleepTalkSec: Math.round(clamp(tm.sleepTalkSec, 15, 600, DEFAULT_CONFIG.timing.sleepTalkSec)),
      balanceSec: Math.round(clamp(tm.balanceSec, 60, 7200, DEFAULT_CONFIG.timing.balanceSec)),
      bubbleAutoHideSec: Math.round(clamp(tm.bubbleAutoHideSec, 0, 120, DEFAULT_CONFIG.timing.bubbleAutoHideSec)),
      roamIntervalSec: Math.round(clamp(tm.roamIntervalSec, 6, 180, DEFAULT_CONFIG.timing.roamIntervalSec))
    },
    notifications: {
      enabled: ntf.enabled !== false,
      onTurnDone: ntf.onTurnDone !== false,
      onWaiting: ntf.onWaiting !== false
    },
    pets,
    todos
  };
}

function httpGetBuffer(url, timeoutMs = 25000, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Too many redirects'));
    const mod = url.startsWith('https:') ? https : http;
    const req = mod.get(
      url,
      {
        headers: { 'User-Agent': 'agy-dsh-pet/1.1' },
        timeout: timeoutMs
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          httpGetBuffer(next, timeoutMs, redirects + 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`Timeout fetching ${url}`));
    });
    req.on('error', reject);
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

async function fetchAboutmeAsset(relPath, cacheSegments, maxAgeMs = 7 * 24 * 3600 * 1000) {
  const localPath = resolveSafeCachePath(CACHE_DIR, cacheSegments);
  try {
    if (fs.existsSync(localPath)) {
      const st = fs.statSync(localPath);
      if (st.size > 0 && Date.now() - st.mtimeMs < maxAgeMs) {
        return fs.readFileSync(localPath);
      }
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
  if (fs.existsSync(localPath)) {
    return fs.readFileSync(localPath);
  }
  throw lastErr || new Error(`Failed to fetch ${relPath}`);
}

function callLanguageServerRpc(method, payload = {}, timeoutMs = 4000) {
  const rawAddr = (process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
  const csrf = (process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();
  if (!rawAddr || !csrf) {
    return Promise.resolve({ error: 'LS env unavailable' });
  }
  const baseUrl = /^https?:\/\//i.test(rawAddr) ? rawAddr : `http://${rawAddr}`;
  let urlObj;
  try {
    urlObj = new URL(`/exa.language_server_pb.LanguageServerService/${method}`, baseUrl);
  } catch (err) {
    return Promise.resolve({ error: err.message });
  }
  const isHttps = urlObj.protocol === 'https:';
  const transport = isHttps ? https : http;
  const bodyBuf = Buffer.from(JSON.stringify(payload || {}), 'utf8');
  return new Promise((resolve) => {
    const req = transport.request(
      {
        hostname: urlObj.hostname === 'localhost' ? '127.0.0.1' : urlObj.hostname,
        port: urlObj.port || (isHttps ? 443 : 80),
        path: urlObj.pathname,
        method: 'POST',
        rejectUnauthorized: false,
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-codeium-csrf-token': csrf,
          'Content-Length': bodyBuf.length
        },
        timeout: timeoutMs
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8').trim();
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return resolve({ error: `HTTP ${res.statusCode}` });
          }
          try {
            resolve(raw ? JSON.parse(raw) : {});
          } catch {
            resolve({ error: 'Invalid JSON' });
          }
        });
      }
    );
    req.on('timeout', () => { req.destroy(); resolve({ error: 'timeout' }); });
    req.on('error', (err) => resolve({ error: err.message }));
    req.write(bodyBuf);
    req.end();
  });
}

function parseQuotaGroups(res) {
  if (!res || typeof res !== 'object' || res.error) return null;
  const root = (res.response && typeof res.response === 'object') ? res.response : (res.quotaSummary || res.summary || res);
  const rawGroups = root.groups || root.modelGroups || root.quotaGroups || [];
  if (!Array.isArray(rawGroups) || rawGroups.length === 0) return null;
  const groups = [];
  for (const g of rawGroups) {
    const label = String(g.displayName || g.label || g.name || g.groupName || 'Model');
    const rawBuckets = g.buckets || g.quotaWindows || g.windows || [];
    const buckets = [];
    for (const b of rawBuckets) {
      const frac = typeof b.remainingFraction === 'number'
        ? b.remainingFraction
        : (typeof b.remainingPct === 'number' ? b.remainingPct / 100
          : (typeof b.usedFraction === 'number' ? 1 - b.usedFraction
            : (typeof b.usedPct === 'number' ? 1 - b.usedPct / 100 : null)));
      if (frac === null || !Number.isFinite(frac)) continue;
      const remPct = Math.round(Math.max(0, Math.min(1, frac)) * 1000) / 10;
      const hint = `${b.window || ''} ${b.windowKind || ''} ${b.bucketId || ''} ${b.displayName || ''} ${b.label || ''}`;
      const durSec = Number(b.windowDurationSeconds || b.durationSeconds || 0);
      const kind = durSec > 86400 || /week|7\s*-?\s*d|168h/i.test(hint) ? 'weekly' : '5h';
      buckets.push({
        windowKind: kind,
        remainingPct: remPct,
        usedPct: Math.round((100 - remPct) * 10) / 10,
        resetTime: b.resetTime || b.resetAt || ''
      });
    }
    if (buckets.length > 0) {
      groups.push({ label, buckets });
    }
  }
  return groups.length > 0 ? { groups, fetchedAt: Date.now() } : null;
}

function mapWeatherCode(code) {
  const c = Number(code);
  if (c === 0) return { text: '晴朗', icon: '☀️' };
  if (c <= 3) return { text: '多云', icon: '⛅' };
  if (c === 45 || c === 48) return { text: '有雾', icon: '🌫️' };
  if (c >= 51 && c <= 57) return { text: '毛毛雨', icon: '🌦️' };
  if (c >= 61 && c <= 67) return { text: '下雨', icon: '🌧️' };
  if (c >= 71 && c <= 77) return { text: '下雪', icon: '❄️' };
  if (c >= 80 && c <= 82) return { text: '阵雨', icon: '🌦️' };
  if (c >= 95) return { text: '雷阵雨', icon: '⛈️' };
  return { text: '阴天', icon: '☁️' };
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  return (
    /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin) ||
    /^plugin:\/\/agy-dsh-pet--[a-z0-9_-]+$/i.test(origin)
  );
}

function corsHeaders(req) {
  const origin = req && req.headers ? req.headers.origin : '';
  const headers = { 'Vary': 'Origin' };
  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function sendJson(req, res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...corsHeaders(req)
  });
  res.end(body);
}

function readRequestBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

class AgyDshPetServer {
  constructor() {
    ensureDir(DATA_DIR);
    ensureDir(CACHE_DIR);
    this.port = parseInt(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || '0', 10) || 0;
    this.token =
      process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN ||
      process.env.ANTIGRAVITY_SIDECAR_AUTH_TOKEN ||
      process.env.ANTIGRAVITY_SIDECAR_WEB_TOKEN ||
      '';
    this.config = normalizeConfig(readJsonSafe(CONFIG_PATH));
    if (!fs.existsSync(CONFIG_PATH)) {
      writeJsonAtomic(CONFIG_PATH, this.config);
    }

    this.server = null;
    this.sseClients = new Set();
    this.embedState = {
      mounted: false,
      cdpPort: null,
      mountedCount: 0,
      lastError: ''
    };
    this.manualStopped = false;
    this.mountInFlight = null;
    this.mountGuardTimer = null;
    this.packCache = new Map();
    this.inFlightPacks = new Map();
    this.catalogCache = null;

    this.telemetry = {
      lsConnected: false,
      workStatus: 'idle', // 'idle' | 'thinking' | 'working' | 'waiting' | 'done'
      activeTitle: '',
      waitingProject: '',
      waitingReason: '',
      runningCount: 0,
      quota: null,
      updatedAt: 0
    };
    this.lastActiveTitle = '';
    this.doneUntilMs = 0;
    this.doneResetTimer = null;
    this.telemetryPolling = false;

    this.petRuntimeStates = {};
    this.weatherCache = null;
    this.inFlightAssets = new Map();

    this.telemetryTimer = null;
    this.quotaTimer = null;
    this.todoTimer = null;
    this.remindedTodos = new Map();
  }

  saveConfig() {
    writeJsonAtomic(CONFIG_PATH, this.config);
    this.broadcast('config', this.config);
  }

  broadcast(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of this.sseClients) {
      try {
        res.write(payload);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  async getCatalog() {
    if (this.catalogCache && Date.now() - this.catalogCache.ts < 3600 * 1000) {
      return this.catalogCache.items;
    }
    try {
      const buf = await fetchAboutmeAsset('pets.json', ['pets.json'], 24 * 3600 * 1000);
      const parsed = JSON.parse(buf.toString('utf8'));
      const list = Array.isArray(parsed) ? parsed : (parsed.pets || parsed.items || []);
      if (Array.isArray(list) && list.length > 0) {
        const items = list.map((it) => {
          const fromPath = String(it.actions || it.manifest || it.cover || '').match(/^pets\/([^/]+)\//);
          const slug = fromPath
            ? fromPath[1]
            : String(it.id || it.slug || it.dir || '').replace(/^pets\//, '').replace(/-pet$/i, '');
          const rawName = String(it.name || it.title || slug || '');
          const name = slug === 'gemini' ? 'Gemini 猫耳娘' : rawName;
          return {
            id: slug,
            name,
            description: String(it.description || ''),
            count: Number(it.actionCount || it.count || 0),
            avatar: it.avatar ? String(it.avatar) : 'avatar.webp'
          };
        }).filter((x) => SAFE_ID_RE.test(x.id));
        if (items.length > 0) {
          this.catalogCache = { ts: Date.now(), items };
          return items;
        }
      }
    } catch {}
    return FALLBACK_CATALOG;
  }

  async getPackActions(packId) {
    const clean = String(packId || 'gemini').trim();
    if (!SAFE_ID_RE.test(clean)) {
      throw new Error('Invalid pack id');
    }
    if (this.packCache.has(clean)) {
      return this.packCache.get(clean);
    }
    if (this.inFlightPacks.has(clean)) {
      return this.inFlightPacks.get(clean);
    }
    const loader = (async () => {
      const buf = await fetchAboutmeAsset(`pets/${clean}/actions.json`, ['pets', clean, 'actions.json'], 7 * 24 * 3600 * 1000);
      const parsed = JSON.parse(buf.toString('utf8'));
      const rawAnims = Array.isArray(parsed.animations) ? parsed.animations : [];
      const animations = rawAnims.map((a) => {
        const ss = a.spritesheet || {};
        const audioRel = (a.sources && a.sources.audio) || (a.audio && a.audio.file) || '';
        return {
          id: String(a.id || a.name),
          name: String(a.name || a.id),
          category: String(a.category || '日常'),
          facing: a.facing === 'right' ? 'right' : 'left',
          moving: Array.isArray(a.moving) ? a.moving : [],
          webp: (a.sources && a.sources.webp) || `spritesheet/${a.id}.webp`,
          audio: audioRel,
          frameWidth: Number(ss.frameWidth) || 640,
          frameHeight: Number(ss.frameHeight) || 360,
          columns: Number(ss.columns) || 8,
          rows: Number(ss.rows) || 15,
          frameCount: Number(ss.frameCount) || 120,
          fps: Number(ss.fps) || 12
        };
      });

      const byCat = (...cats) => animations.filter((a) => cats.includes(a.category)).map((a) => a.id);
      const findLike = (...keys) => animations.find((a) => keys.some((k) => a.id.includes(k)))?.id || '';

      const idlePool = byCat('待机').filter((id) => !id.includes('沉眠') && !id.includes('小憩'));
      const defaultIdle = idlePool.length > 0 ? idlePool : (findLike('待机') ? [findLike('待机')] : animations.slice(0, 1).map((a) => a.id));

      const sleepStart = findLike('打瞌睡', '睡觉-开始');
      const sleepLoop = findLike('沉眠', '小憩', '睡觉-循环');
      const sleepEnd = findLike('哈欠', '伸懒腰', '睡觉-起来');

      const balancePool = byCat('余额');
      const orderedBalance = [
        balancePool.find((x) => x.includes('满溢')),
        balancePool.find((x) => x.includes('叮当')),
        balancePool.find((x) => x.includes('如常')),
        balancePool.find((x) => x.includes('皱眉')),
        balancePool.find((x) => x.includes('如洗')),
        balancePool.find((x) => x.includes('不剩'))
      ].filter(Boolean);

      const workPool = byCat('工作状态');
      const workMap = {
        thinking: workPool.find((x) => x.includes('思考')) || findLike('吃Token', '思考') || workPool[0] || '',
        working: workPool.find((x) => x.includes('忙碌') || x.includes('写代码')) || findLike('写代码', '忙碌') || workPool[0] || '',
        organizing: workPool.find((x) => x.includes('归档')) || workPool[0] || '',
        waiting: workPool.find((x) => x.includes('踱步') || x.includes('张望')) || findLike('元气挥手', '敲击桌面') || '',
        done: workPool.find((x) => x.includes('庆祝') || x.includes('雀跃')) || findLike('开心跃动') || '',
        error: workPool.find((x) => x.includes('叹气') || x.includes('冒汗')) || findLike('气急败坏', '被吓一跳') || ''
      };

      const categoriesMap = {};
      for (const a of animations) {
        if (!categoriesMap[a.category]) categoriesMap[a.category] = [];
        categoriesMap[a.category].push(a.id);
      }

      const packData = {
        id: clean,
        name: clean === 'gemini' ? 'Gemini 猫耳娘' : (parsed.name || clean),
        count: animations.length,
        animations,
        byId: Object.fromEntries(animations.map((a) => [a.id, a])),
        categories: Object.entries(categoriesMap).map(([name, ids]) => ({ name, ids })),
        pools: {
          idle: defaultIdle,
          turn: byCat('转向'),
          drag: byCat('拖拽'),
          clicks: byCat('点击回应'),
          moves: byCat('移动'),
          whispers: byCat('碎碎念'),
          impacts: [findLike('被吓一跳'), findLike('重力下蹲'), findLike('傲娇生气')].filter(Boolean),
          casual: byCat('玩耍', '才艺表演', '吃喝', '小动作', '日常起居', '娱乐休闲', '时节', '手工节日', '模仿动物', '魔法特效', '礼仪致意'),
          balance: orderedBalance.length > 0 ? orderedBalance : balancePool,
          work: workMap,
          sleep: sleepStart || sleepLoop || sleepEnd
            ? { start: sleepStart || defaultIdle[0], loop: sleepLoop || defaultIdle[0], end: sleepEnd || defaultIdle[0] }
            : null
        }
      };
      this.packCache.set(clean, packData);
      return packData;
    })();

    this.inFlightPacks.set(clean, loader);
    try {
      return await loader;
    } finally {
      this.inFlightPacks.delete(clean);
    }
  }

  async pollTelemetry() {
    if (this.telemetryPolling) return;
    this.telemetryPolling = true;
    try {
      const prevStatus = this.telemetry.workStatus;
      const prevWaiting = this.telemetry.waitingProject;
      const res = await callLanguageServerRpc('GetAllCascadeTrajectories', {}, 3500);
      if (res && !res.error) {
        this.telemetry.lsConnected = true;
        const summaries = res.trajectorySummaries || res.trajectories || {};
        const entries = Array.isArray(summaries) ? summaries : Object.entries(summaries).map(([id, v]) => ({ id, ...v }));
        let runningCount = 0;
        let activeTitle = '';
        let waitingProject = '';
        let waitingReason = '';

        for (const item of entries) {
          if (!item || typeof item !== 'object') continue;
          const st = String(item.status || '');
          const ws = Array.isArray(item.waitingSteps) ? item.waitingSteps : [];
          if (ws.length > 0) {
            waitingProject = String(item.summary || item.title || '当前任务').slice(0, 28);
            waitingReason = String((ws[0] && (ws[0].type || ws[0].stepType || '待确认')) || '请求确认');
          }
          if (st === 'CASCADE_RUN_STATUS_RUNNING' || st === 'RUNNING') {
            runningCount += 1;
            if (!activeTitle) activeTitle = String(item.summary || item.title || '思考中').slice(0, 28);
          }
        }

        if (activeTitle) this.lastActiveTitle = activeTitle;
        else if (waitingProject) this.lastActiveTitle = waitingProject;

        const now = Date.now();
        let nextStatus = 'idle';
        if (waitingProject) {
          nextStatus = 'waiting';
          this.doneUntilMs = 0;
        } else if (runningCount > 0) {
          nextStatus = 'thinking';
          this.doneUntilMs = 0;
        } else if (prevStatus === 'thinking' || prevStatus === 'working' || prevStatus === 'waiting') {
          nextStatus = 'done';
          this.doneUntilMs = now + 10500;
        } else if (prevStatus === 'done' && now < this.doneUntilMs) {
          // Hold done state during celebration window so 2.5s poll doesn't wipe it back to idle
          nextStatus = 'done';
        } else {
          this.doneUntilMs = 0;
        }

        this.telemetry.workStatus = nextStatus;
        this.telemetry.runningCount = runningCount;
        this.telemetry.activeTitle = activeTitle || (nextStatus === 'done' ? this.lastActiveTitle : '');
        this.telemetry.waitingProject = waitingProject;
        this.telemetry.waitingReason = waitingReason;
        this.telemetry.updatedAt = now;

        if (nextStatus !== prevStatus || waitingProject !== prevWaiting) {
          this.broadcast('telemetry', this.telemetry);
          if (nextStatus === 'waiting' && this.config.notifications.enabled && this.config.notifications.onWaiting) {
            this.broadcast('command', {
              action: 'notify',
              title: `🐾 ${waitingProject || 'Antigravity'} 等待确认`,
              body: `需要主人确认啦：${waitingReason}`
            });
          } else if (nextStatus === 'done') {
            if (this.config.notifications.enabled && this.config.notifications.onTurnDone) {
              const titleForNotif = this.lastActiveTitle;
              this.broadcast('command', {
                action: 'notify',
                title: '✨ Antigravity 回合完成',
                body: titleForNotif ? `「${titleForNotif}」已经处理完毕啦！` : '本轮任务已经完成啦！'
              });
            }
            if (this.doneResetTimer) clearTimeout(this.doneResetTimer);
            this.doneResetTimer = setTimeout(() => {
              this.doneResetTimer = null;
              if (this.telemetry.workStatus === 'done' && Date.now() >= this.doneUntilMs - 50) {
                this.telemetry.workStatus = 'idle';
                this.telemetry.activeTitle = '';
                this.doneUntilMs = 0;
                this.broadcast('telemetry', this.telemetry);
              }
            }, 10600);
            this.doneResetTimer.unref?.();
          }
        }
      } else {
        this.telemetry.lsConnected = false;
      }
    } finally {
      this.telemetryPolling = false;
    }
  }

  async pollQuota(force = false) {
    if (!force && this.telemetry.quota && Date.now() - this.telemetry.quota.fetchedAt < 45000) {
      return this.telemetry.quota;
    }
    const res = await callLanguageServerRpc('RetrieveUserQuotaSummary', force ? { forceRefresh: true } : {}, 6000);
    const parsed = parseQuotaGroups(res);
    if (parsed) {
      this.telemetry.quota = parsed;
      this.telemetry.lsConnected = true;
      this.broadcast('telemetry', this.telemetry);
    }
    return this.telemetry.quota;
  }

  async fetchWeather(cityOverride) {
    const targetCity = String(cityOverride ?? this.config.weatherCity ?? '').trim();
    if (this.weatherCache && this.weatherCache.query === targetCity && Date.now() - this.weatherCache.ts < 10 * 60 * 1000) {
      return this.weatherCache.data;
    }
    let lat = null;
    let lon = null;
    let city = targetCity;

    if (targetCity) {
      const geoBuf = await httpGetBuffer(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(targetCity)}&count=1&language=zh&format=json`,
        10000
      );
      const geo = JSON.parse(geoBuf.toString('utf8'));
      const first = geo.results && geo.results[0];
      if (!first) throw new Error(`找不到城市「${targetCity}」`);
      lat = first.latitude;
      lon = first.longitude;
      city = first.name || targetCity;
    } else {
      const ipBuf = await httpGetBuffer('https://ipwho.is/', 10000);
      const ip = JSON.parse(ipBuf.toString('utf8'));
      if (ip && ip.success !== false && typeof ip.latitude === 'number') {
        lat = ip.latitude;
        lon = ip.longitude;
        city = ip.city || ip.region || '当前位置';
      } else {
        throw new Error('自动定位失败，请在设置里填一下城市名');
      }
    }

    const wBuf = await httpGetBuffer(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`,
      10000
    );
    const w = JSON.parse(wBuf.toString('utf8'));
    const cur = w.current || {};
    const mapped = mapWeatherCode(cur.weather_code);
    const data = {
      city,
      temp: cur.temperature_2m,
      feelsLike: cur.apparent_temperature,
      humidity: cur.relative_humidity_2m,
      windSpeed: cur.wind_speed_10m,
      weatherText: mapped.text,
      icon: mapped.icon,
      fetchedAt: Date.now()
    };
    this.weatherCache = { query: targetCity, ts: Date.now(), data };
    return data;
  }

  checkTodoReminders() {
    const now = Date.now();
    for (const td of this.config.todos) {
      if (td.done || !td.dueAt) continue;
      const dueMs = Date.parse(td.dueAt);
      if (!Number.isFinite(dueMs)) continue;
      const diffMin = (dueMs - now) / 60000;
      let intervalMs = 0;
      let prefix = '';
      if (diffMin <= 0) {
        intervalMs = 3 * 60 * 1000;
        prefix = '⏰ 已到期';
      } else if (diffMin <= 15) {
        intervalMs = 5 * 60 * 1000;
        prefix = `⏳ 还有 ${Math.ceil(diffMin)} 分钟`;
      } else if (diffMin <= 60) {
        intervalMs = 15 * 60 * 1000;
        prefix = `📌 还有 ${Math.ceil(diffMin)} 分钟`;
      }
      if (intervalMs > 0) {
        const last = this.remindedTodos.get(td.id) || 0;
        if (now - last >= intervalMs) {
          this.remindedTodos.set(td.id, now);
          this.broadcast('command', {
            action: 'say',
            text: `${prefix}：${td.text}`,
            kind: 'todo'
          });
        }
      }
    }
  }

  isDesktopRunning() {
    return Boolean(this.embedState.mounted);
  }

  async startDesktop(isManual = true) {
    if (isManual) this.manualStopped = false;
    if (this.manualStopped && !isManual) {
      return { ok: false, running: false, mode: 'embedded', skipped: true };
    }
    if (this.mountInFlight) return this.mountInFlight;

    const prevSig = `${this.embedState.mounted}|${this.embedState.cdpPort || ''}|${this.embedState.lastError || ''}`;
    const job = (async () => {
      const res = await mountInAntigravity({
        serverUrl: `http://${BIND_HOST}:${this.port}`,
        token: this.token || '',
        buildId: OVERLAY_BUILD_ID
      });
      if (this.manualStopped && !isManual) {
        return { ok: false, running: false, mode: 'embedded', skipped: true };
      }
      this.embedState = {
        mounted: Boolean(res.ok),
        cdpPort: res.cdpPort || null,
        mountedCount: res.mountedCount || 0,
        lastError: res.error || ''
      };
      const nextSig = `${this.embedState.mounted}|${this.embedState.cdpPort || ''}|${this.embedState.lastError || ''}`;
      if (nextSig !== prevSig) {
        this.broadcast('desktop-status', {
          running: this.embedState.mounted,
          mode: 'embedded',
          cdpPort: this.embedState.cdpPort,
          lastError: this.embedState.lastError
        });
      }
      return { ok: res.ok, running: this.embedState.mounted, mode: 'embedded', cdpPort: this.embedState.cdpPort, error: res.error || undefined };
    })();

    this.mountInFlight = job;
    try {
      return await job;
    } finally {
      if (this.mountInFlight === job) this.mountInFlight = null;
    }
  }

  async stopDesktop() {
    this.manualStopped = true;
    if (this.mountInFlight) {
      try { await this.mountInFlight; } catch {}
    }
    const wasMounted = this.embedState.mounted;
    this.broadcast('command', { action: 'shutdown' });
    await unmountFromAntigravity();
    this.embedState.mounted = false;
    this.embedState.mountedCount = 0;
    if (wasMounted) {
      this.broadcast('desktop-status', { running: false, mode: 'embedded', cdpPort: this.embedState.cdpPort, lastError: '' });
    }
    return { ok: true, running: false, mode: 'embedded' };
  }

  getPublicState() {
    return {
      ok: true,
      pluginId: PLUGIN_ID,
      version: '1.2.2',
      port: this.port,
      desktop: {
        mode: 'embedded',
        running: this.embedState.mounted,
        cdpPort: this.embedState.cdpPort,
        mountedCount: this.embedState.mountedCount,
        visible: this.config.desktopVisible,
        lastError: this.embedState.lastError
      },
      config: this.config,
      telemetry: this.telemetry,
      petStates: this.petRuntimeStates
    };
  }

  checkAuth(req, method) {
    const origin = req.headers.origin || '';
    if (origin && !isAllowedOrigin(origin)) return false;
    if (!this.token) return true;
    // Require token on state-mutating requests when token is configured (except same-origin browser/local Electron requests carrying header)
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
    const hdr = String(req.headers['x-sidecar-token'] || '').trim();
    if (hdr && hdr === this.token) return true;
    // Allow same-origin UI fetch when origin matches our loopback port or our own Antigravity Sidecar plugin:// origin
    if (
      origin === `http://${BIND_HOST}:${this.port}` ||
      origin === `http://localhost:${this.port}` ||
      /^plugin:\/\/agy-dsh-pet--[a-z0-9_-]+$/i.test(origin)
    ) return true;
    // Allow local loopback script/CLI with no Origin header
    if (!origin) return true;
    return false;
  }

  async handleRequest(req, res) {
    const urlObj = new URL(req.url || '/', `http://${BIND_HOST}:${this.port || 80}`);
    const p = urlObj.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      if (req.headers.origin && !isAllowedOrigin(req.headers.origin)) {
        res.writeHead(403);
        res.end();
        return;
      }
      res.writeHead(204, {
        ...corsHeaders(req),
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,X-Sidecar-Token'
      });
      res.end();
      return;
    }

    if (!this.checkAuth(req, method)) {
      return sendJson(req, res, 403, { error: 'Forbidden origin or token' });
    }

    if (p === '/healthz') {
      return sendJson(req, res, 200, { ok: true, pluginId: PLUGIN_ID, pid: process.pid, desktopRunning: this.isDesktopRunning() });
    }

    if (p === '/' || p === '/ui.html') {
      const html = fs.readFileSync(UI_HTML_PATH, 'utf8');
      const boot = `<script>window.__AGY_PET_BOOT__=${JSON.stringify({
        apiBase: '',
        token: this.token || ''
      })};</script>`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html.replace('<!--__BOOT__-->', boot));
      return;
    }

    if (p === '/api/events' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        ...corsHeaders(req)
      });
      res.write(`event: init\ndata: ${JSON.stringify(this.getPublicState())}\n\n`);
      this.sseClients.add(res);
      const hb = setInterval(() => {
        try { res.write(': ping\n\n'); } catch { clearInterval(hb); }
      }, 20000);
      req.on('close', () => {
        clearInterval(hb);
        this.sseClients.delete(res);
      });
      return;
    }

    if (p === '/api/state' && method === 'GET') {
      return sendJson(req, res, 200, this.getPublicState());
    }

    if (p === '/api/catalog' && method === 'GET') {
      const items = await this.getCatalog();
      return sendJson(req, res, 200, { ok: true, items });
    }

    if (p.startsWith('/api/pack/') && method === 'GET') {
      const packId = decodeURIComponent(p.slice('/api/pack/'.length)).split('/')[0];
      if (!SAFE_ID_RE.test(packId)) {
        return sendJson(req, res, 400, { error: 'Invalid pack id' });
      }
      const data = await this.getPackActions(packId);
      return sendJson(req, res, 200, { ok: true, pack: data });
    }

    // Strict path-traversal-proof asset proxy: /assets/pet/<pack>/<subpath...>
    if (p.startsWith('/assets/pet/') && method === 'GET') {
      let decodedSegs;
      try {
        decodedSegs = p.slice('/assets/pet/'.length).split('/').filter(Boolean).map((s) => decodeURIComponent(s));
      } catch {
        return sendJson(req, res, 400, { error: 'Malformed URL encoding' });
      }
      const packId = decodedSegs[0] || '';
      const subParts = decodedSegs.slice(1);
      if (!SAFE_ID_RE.test(packId) || subParts.length === 0 || subParts.length > 3) {
        return sendJson(req, res, 400, { error: 'Invalid asset path' });
      }
      for (const seg of subParts) {
        if (!seg || seg === '.' || seg === '..' || seg.includes('/') || seg.includes('\\') || seg.includes('\0')) {
          return sendJson(req, res, 400, { error: 'Invalid path segment' });
        }
      }
      // Verify resolved cache path stays strictly inside <CACHE_DIR>/pets/<packId>/
      try {
        const packRoot = resolveSafeCachePath(CACHE_DIR, ['pets', packId]);
        resolveSafeCachePath(packRoot, subParts);
      } catch {
        return sendJson(req, res, 400, { error: 'Path traversal blocked' });
      }

      const rel = `pets/${packId}/${subParts.join('/')}`;
      const cacheSegments = ['pets', packId, ...subParts];
      let buf;
      const inflightKey = rel;
      if (this.inFlightAssets.has(inflightKey)) {
        buf = await this.inFlightAssets.get(inflightKey);
      } else {
        const prom = fetchAboutmeAsset(rel, cacheSegments);
        this.inFlightAssets.set(inflightKey, prom);
        try {
          buf = await prom;
        } finally {
          this.inFlightAssets.delete(inflightKey);
        }
      }
      const ext = path.extname(subParts[subParts.length - 1]).toLowerCase();
      const mimeMap = {
        '.webp': 'image/webp',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.json': 'application/json; charset=utf-8',
        '.m4a': 'audio/mp4',
        '.aac': 'audio/aac',
        '.mp3': 'audio/mpeg',
        '.wav': 'audio/wav'
      };
      res.writeHead(200, {
        'Content-Type': mimeMap[ext] || 'application/octet-stream',
        'Content-Length': buf.length,
        'Cache-Control': 'public, max-age=86400',
        ...corsHeaders(req)
      });
      res.end(buf);
      return;
    }

    if (p === '/api/config' && method === 'POST') {
      const body = await readRequestBody(req);
      const merged = {
        ...this.config,
        ...body,
        physics: { ...this.config.physics, ...(body.physics || {}) },
        timing: { ...this.config.timing, ...(body.timing || {}) },
        notifications: { ...this.config.notifications, ...(body.notifications || {}) }
      };
      this.config = normalizeConfig(merged);
      this.saveConfig();
      return sendJson(req, res, 200, { ok: true, config: this.config });
    }

    if (p === '/api/pets/add' && method === 'POST') {
      const body = await readRequestBody(req);
      if (this.config.pets.length >= 6) {
        return sendJson(req, res, 400, { error: '最多同时养 6 只桌宠' });
      }
      const pack = String(body.pack || 'gemini').replace(/[^a-zA-Z0-9_-]/g, '') || 'gemini';
      const catalog = await this.getCatalog();
      const hit = catalog.find((c) => c.id === pack);
      const defaultName = pack === 'gemini' ? 'Gemini 猫耳娘' : (hit ? hit.name : pack);
      const newPet = normalizePet({
        id: `pet-${randomSuffix()}`,
        name: body.name || defaultName,
        pack,
        size: body.size || 210,
        corner: this.config.pets.length % 2 === 0 ? 'bottom-right' : 'bottom-left',
        marginX: 36 + this.config.pets.length * 48,
        marginY: 18
      }, this.config.pets.length);
      this.config.pets.push(newPet);
      this.saveConfig();
      return sendJson(req, res, 200, { ok: true, pet: newPet, config: this.config });
    }

    if (p === '/api/pets/update' && method === 'POST') {
      const body = await readRequestBody(req);
      const id = String(body.id || '');
      const idx = this.config.pets.findIndex((x) => x.id === id);
      if (idx === -1) return sendJson(req, res, 404, { error: 'Pet not found' });
      this.config.pets[idx] = normalizePet({ ...this.config.pets[idx], ...body, id }, idx);
      this.saveConfig();
      return sendJson(req, res, 200, { ok: true, pet: this.config.pets[idx], config: this.config });
    }

    if (p === '/api/pets/remove' && method === 'POST') {
      const body = await readRequestBody(req);
      const id = String(body.id || '');
      if (this.config.pets.length <= 1) {
        return sendJson(req, res, 400, { error: '至少保留一只桌宠' });
      }
      const next = this.config.pets.filter((x) => x.id !== id);
      if (next.length === this.config.pets.length) return sendJson(req, res, 404, { error: 'Pet not found' });
      this.config.pets = next;
      delete this.petRuntimeStates[id];
      this.saveConfig();
      return sendJson(req, res, 200, { ok: true, config: this.config });
    }

    if (p === '/api/pet-runtime' && method === 'POST') {
      const body = await readRequestBody(req);
      if (body && body.id) {
        this.petRuntimeStates[body.id] = { ...body, updatedAt: Date.now() };
      }
      return sendJson(req, res, 200, { ok: true });
    }

    if ((p === '/api/command' || p === '/api/play' || p === '/api/say' || p === '/api/sleep' || p === '/api/wake') && method === 'POST') {
      const body = await readRequestBody(req);
      let action = body.action;
      if (p === '/api/play') action = 'play';
      if (p === '/api/say') action = 'say';
      if (p === '/api/sleep') action = 'sleep';
      if (p === '/api/wake') action = 'wake';
      if (!action) return sendJson(req, res, 400, { error: 'Missing action' });

      if (action === 'check-balance') {
        const q = await this.pollQuota(true);
        this.broadcast('command', { ...body, action: 'check-balance', quota: q });
        return sendJson(req, res, 200, { ok: true, quota: q });
      }
      if (action === 'check-weather') {
        try {
          const w = await this.fetchWeather(body.city);
          this.broadcast('command', { ...body, action: 'check-weather', weather: w });
          return sendJson(req, res, 200, { ok: true, weather: w });
        } catch (err) {
          this.broadcast('command', { petId: body.petId, action: 'say', text: `查天气失败：${err.message}` });
          return sendJson(req, res, 500, { ok: false, error: err.message });
        }
      }

      this.broadcast('command', { ...body, action });
      return sendJson(req, res, 200, { ok: true, action });
    }

    if (p === '/api/weather' && method === 'GET') {
      try {
        const city = urlObj.searchParams.get('city');
        const data = await this.fetchWeather(city !== null ? city : undefined);
        return sendJson(req, res, 200, { ok: true, weather: data });
      } catch (err) {
        return sendJson(req, res, 500, { ok: false, error: err.message });
      }
    }

    if (p === '/api/todos' && method === 'GET') {
      return sendJson(req, res, 200, { ok: true, todos: this.config.todos });
    }
    if (p === '/api/todos' && method === 'POST') {
      const body = await readRequestBody(req);
      const text = String(body.text || '').trim().slice(0, 120);
      if (!text) return sendJson(req, res, 400, { error: 'Missing todo text' });
      const item = {
        id: `td-${Date.now().toString(36)}-${randomSuffix()}`,
        text,
        dueAt: body.dueAt ? String(body.dueAt) : '',
        done: false,
        createdAt: Date.now()
      };
      this.config.todos.unshift(item);
      this.saveConfig();
      this.broadcast('command', { action: 'say', text: `📝 记好啦：${text}`, kind: 'todo' });
      return sendJson(req, res, 200, { ok: true, todo: item, todos: this.config.todos });
    }
    if (p.startsWith('/api/todos/') && (method === 'PATCH' || method === 'DELETE')) {
      const id = decodeURIComponent(p.slice('/api/todos/'.length));
      if (method === 'DELETE') {
        this.config.todos = this.config.todos.filter((t) => t.id !== id);
        this.saveConfig();
        return sendJson(req, res, 200, { ok: true, todos: this.config.todos });
      }
      const body = await readRequestBody(req);
      const hit = this.config.todos.find((t) => t.id === id);
      if (!hit) return sendJson(req, res, 404, { error: 'Todo not found' });
      if (typeof body.done === 'boolean') hit.done = body.done;
      if (typeof body.text === 'string' && body.text.trim()) hit.text = body.text.trim().slice(0, 120);
      if (body.dueAt !== undefined) hit.dueAt = String(body.dueAt || '');
      this.saveConfig();
      return sendJson(req, res, 200, { ok: true, todo: hit, todos: this.config.todos });
    }

    if (p === '/api/desktop/start' && method === 'POST') {
      this.config.desktopVisible = true;
      this.saveConfig();
      return sendJson(req, res, 200, await this.startDesktop(true));
    }
    if (p === '/api/desktop/stop' && method === 'POST') {
      return sendJson(req, res, 200, await this.stopDesktop());
    }
    if (p === '/api/desktop/toggle-visible' && method === 'POST') {
      this.config.desktopVisible = !this.config.desktopVisible;
      this.saveConfig();
      if (this.config.desktopVisible && (!this.isDesktopRunning() || this.manualStopped)) {
        await this.startDesktop(true);
      }
      return sendJson(req, res, 200, { ok: true, visible: this.config.desktopVisible });
    }

    sendJson(req, res, 404, { error: 'Not Found' });
  }

  start() {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        this.handleRequest(req, res).catch((err) => {
          if (!res.headersSent) {
            sendJson(req, res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
        });
      });
      srv.on('error', reject);
      srv.listen(this.port, BIND_HOST, () => {
        this.server = srv;
        const addr = srv.address();
        if (addr && typeof addr === 'object') this.port = addr.port;
        const info = { host: BIND_HOST, port: this.port, token: this.token || null, pid: process.pid };
        try { writeJsonAtomic(SERVER_INFO_PATH, info); } catch {}
        try { writeJsonAtomic(RUNTIME_PTR_PATH, info); } catch {}

        void this.pollTelemetry();
        void this.pollQuota(false);
        this.telemetryTimer = setInterval(() => void this.pollTelemetry(), 2500);
        this.quotaTimer = setInterval(() => void this.pollQuota(false), 60000);
        this.todoTimer = setInterval(() => this.checkTodoReminders(), 30000);
        this.telemetryTimer.unref?.();
        this.quotaTimer.unref?.();
        this.todoTimer.unref?.();

        if (this.config.autoLaunchDesktop && process.env.AGY_PET_NO_DESKTOP !== '1') {
          setTimeout(() => void this.startDesktop(false), 700).unref?.();
          this.mountGuardTimer = setInterval(() => {
            if (!this.manualStopped && this.config.autoLaunchDesktop && this.config.desktopVisible) {
              void this.startDesktop(false);
            }
          }, 8000);
          this.mountGuardTimer.unref?.();
        }
        resolve(srv);
      });
    });
  }

  async stop() {
    if (this.telemetryTimer) clearInterval(this.telemetryTimer);
    if (this.quotaTimer) clearInterval(this.quotaTimer);
    if (this.todoTimer) clearInterval(this.todoTimer);
    if (this.doneResetTimer) clearTimeout(this.doneResetTimer);
    if (this.mountGuardTimer) clearInterval(this.mountGuardTimer);
    await this.stopDesktop();
    for (const c of this.sseClients) {
      try { c.end(); } catch {}
    }
    this.sseClients.clear();
    try {
      const si = readJsonSafe(SERVER_INFO_PATH);
      if (si && si.pid === process.pid) fs.rmSync(SERVER_INFO_PATH, { force: true });
    } catch {}
    try {
      const ptr = readJsonSafe(RUNTIME_PTR_PATH);
      if (ptr && ptr.pid === process.pid) fs.rmSync(RUNTIME_PTR_PATH, { force: true });
    } catch {}
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    srv.closeAllConnections?.();
    await new Promise((r) => srv.close(() => r()));
  }
}

if (require.main === module) {
  const srv = new AgyDshPetServer();
  srv.start()
    .then(() => {
      console.log(`[agy-dsh-pet] Sidecar server listening on http://${BIND_HOST}:${srv.port}`);
    })
    .catch((err) => {
      console.error('[agy-dsh-pet] Fatal error:', err);
      process.exit(1);
    });

  const shutdown = () => {
    srv.stop().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

module.exports = { AgyDshPetServer };
