#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { mountInAntigravity, unmountFromAntigravity } = require('./cdp-injector.cjs');
const { inspectSidecars, restartSidecar, reloadPluginIframes } = require('./sidecar-doctor.cjs');
const {
  ensureDir, randomSuffix, writeBufferAtomic, writeJsonAtomic,
  readJsonSafe, normalizePet, normalizeConfig
} = require('./lib/config-store.cjs');
const {
  CONV_ID_RE, readTranscriptTokenStats, createEmptyTokenSpeed, TokenSpeedTracker
} = require('./lib/transcript-stats.cjs');
const { readConversationRealModel } = require('./lib/antigravity-model.cjs');
const { HookTurnTracker } = require('./lib/hook-state.cjs');
const { CustomQuotesStore } = require('./lib/custom-quotes.cjs');
const {
  ALLOWED_PACK_IDS, FALLBACK_CATALOG, getPackDefaultName, getPackCatalogLabel,
  httpGetBuffer, resolveSafeCachePath, createAboutmeFetcher
} = require('./lib/aboutme-assets.cjs');
const {
  callLanguageServerRpc, parseQuotaGroups, fetchWeatherData
} = require('./lib/weather-rpc.cjs');

const STATIC_TEXT_CACHE = new Map();
async function readStaticTextCached(filePath) {
  const st = await fs.promises.stat(filePath);
  const hit = STATIC_TEXT_CACHE.get(filePath);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.text;
  const text = await fs.promises.readFile(filePath, 'utf8');
  STATIC_TEXT_CACHE.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, text });
  return text;
}

const PLUGIN_ID = 'agy-dsh-pet';
const SIDECAR_ID = 'pet_studio';
const BIND_HOST = '127.0.0.1';
const PLUGIN_ROOT = path.resolve(__dirname, '..', '..');
const UI_HTML_PATH = path.join(__dirname, 'ui.html');
const UI_CSS_PATH = path.join(__dirname, 'ui.css');
const OVERLAY_BUILD_ID = 'embed-v1.3-' + Date.now().toString(36);

const DATA_DIR = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR
  ? path.resolve(process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR)
  : path.join(os.homedir(), '.gemini', 'antigravity', 'sidecar_data', PLUGIN_ID, SIDECAR_ID, 'data');

const CACHE_DIR = path.join(DATA_DIR, 'cache');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const SERVER_INFO_PATH = path.join(DATA_DIR, 'server_info.json');
const RUNTIME_PTR_PATH = path.join(PLUGIN_ROOT, 'runtime_server.json');

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,48}$/;
// Upstream sprites with unrecoverable baked opaque chroma-key halos
const PACK_EXCLUDED_ANIMS = {};
const fetchAboutmeAsset = createAboutmeFetcher(CACHE_DIR, writeBufferAtomic);

function isSelfOrigin(origin, port) {
  if (!origin) return false;
  const o = String(origin).toLowerCase();
  if (/^plugin:\/\/agy-dsh-pet--[a-z0-9_-]+$/i.test(o)) return true;
  if (port && (o === `http://${BIND_HOST}:${port}` || o === `http://localhost:${port}`)) return true;
  return false;
}

function _sendJson(req, res, status, obj, extraCors = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraCors
  });
  res.end(body);
}

function readRequestBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (c) => {
      if (tooLarge) return;
      total += c.length;
      if (total > maxBytes) {
        tooLarge = true;
        req.resume();
        const err = new Error('Body too large');
        err.status = 413;
        reject(err);
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON');
        err.status = 400;
        reject(err);
      }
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
    let migrated = false;
    for (const pet of this.config.pets) {
      if (pet && !ALLOWED_PACK_IDS.has(pet.pack)) {
        pet.pack = 'gemini';
        pet.name = '墨璃';
        migrated = true;
      }
      if (pet && typeof pet.name === 'string' && /动作包\s*$/.test(pet.name)) {
        const nextName = getPackDefaultName(pet.pack, pet.name);
        if (nextName && nextName !== pet.name) {
          pet.name = nextName;
          migrated = true;
        }
      }
    }
    this.configVersion = 1;
    if (migrated || !fs.existsSync(CONFIG_PATH)) {
      writeJsonAtomic(CONFIG_PATH, this.config);
    }

    this.server = null;
    this.sseClients = new Set();
    this.allowedHostOrigins = new Set();
    this.embedState = {
      mounted: false,
      cdpPort: null,
      mountedCount: 0,
      lastError: ''
    };
    this.manualStopped = false;
    this.mountInFlight = null;
    this.mountGuardTimer = null;
    this.lastMountCheckAt = 0;
    this.packCache = new Map();
    this.packCacheJobs = new Map();
    this.packCacheGen = new Map();
    this.inFlightPacks = new Map();
    this.catalogCache = null;

    this.telemetry = {
      lsConnected: false,
      workStatus: 'idle', // 'idle' | 'thinking' | 'working' | 'waiting' | 'done'
      activeTitle: '',
      activeConversationId: '',
      waitingProject: '',
      waitingReason: '',
      runningCount: 0,
      quota: null,
      tokenSpeed: createEmptyTokenSpeed(),
      updatedAt: 0
    };
    this.lastActiveTitle = '';
    this.lastActiveConvId = '';
    this.tokenTracker = new TokenSpeedTracker({ resolveSafeCachePath, maxTracks: 16 });
    this.tokenFlushTimer = null;
    this.doneUntilMs = 0;
    this.doneResetTimer = null;
    this.telemetryPolling = false;

    this.weatherCache = null;
    this.inFlightAssets = new Map();
    this.lastHookEvent = null;
    this.lastHookErrorAt = 0;
    this.lastHookSessionAt = 0;
    this.hookTracker = new HookTurnTracker();
    this.customQuotesStore = new CustomQuotesStore(DATA_DIR);
    this.lowQuotaPools = new Set();

    this.telemetryTimer = null;
    this.quotaTimer = null;
    this.quotesTimer = null;
  }

  saveConfig() {
    this.configVersion += 1;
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
          return {
            id: slug,
            name: getPackCatalogLabel(slug, rawName),
            petName: getPackDefaultName(slug, rawName),
            description: String(it.description || ''),
            count: Number(it.actionCount || it.count || 0),
            avatar: it.avatar ? String(it.avatar) : 'avatar.webp'
          };
        }).filter((x) => SAFE_ID_RE.test(x.id) && ALLOWED_PACK_IDS.has(x.id));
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
    if (!SAFE_ID_RE.test(clean) || !ALLOWED_PACK_IDS.has(clean)) {
      throw new Error('Invalid or unsupported pack id');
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
      const excludedIds = Object.prototype.hasOwnProperty.call(PACK_EXCLUDED_ANIMS, clean) ? PACK_EXCLUDED_ANIMS[clean] : null;
      const rawAnims = (Array.isArray(parsed.animations) ? parsed.animations : [])
        .filter((a) => !excludedIds || !excludedIds.has(String(a.id || a.name)));
      const animations = rawAnims.map((a) => {
        const ss = a.spritesheet || {};
        const audioRel = (a.sources && a.sources.audio) || (a.audio && a.audio.file) || '';
        const id = String(a.id || a.name);
        let moving = Array.isArray(a.moving) ? a.moving : [];
        if (moving.length === 0) {
          if (id === '原地左转奔跑') {
            moving = clean === 'gemini' ? [[34, 67, 2.2]] : [[26, 68, 2.0]];
          } else if (id === '螃蟹走路') {
            moving = [[22, 90, 1.0]];
          }
        }
        return {
          id,
          name: String(a.name || a.id),
          category: String(a.category || '日常'),
          facing: a.facing === 'right' ? 'right' : 'left',
          moving,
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
      const textOf = (a) => `${a.id} ${a.name}`;
      const findLike = (...keys) => {
        for (const k of keys) {
          const hit = animations.find((a) => textOf(a).includes(k));
          if (hit) return hit.id;
        }
        return '';
      };
      const findLikeExcluding = (keys, excludeRe) => {
        for (const k of keys) {
          const hit = animations.find((a) => {
            const t = textOf(a);
            return t.includes(k) && (!excludeRe || !excludeRe.test(t));
          });
          if (hit) return hit.id;
        }
        return '';
      };

      const SLEEP_IDLE_EXCLUDE_RE = /沉眠|小憩|睡觉|熟睡|睡眠|睡着|打瞌睡|入睡|安睡|趴睡|午睡|打呼/;
      const idlePool = animations
        .filter((a) => a.category === '待机' && !SLEEP_IDLE_EXCLUDE_RE.test(textOf(a)))
        .map((a) => a.id);
      const defaultIdle = idlePool.length > 0 ? idlePool : (findLike('待机') ? [findLike('待机')] : animations.slice(0, 1).map((a) => a.id));

      const sleepStart = findLikeExcluding(['睡觉-开始', '入睡', '沙发打瞌睡', '打瞌睡'], /惊醒|醒/);
      const sleepLoop =
        findLikeExcluding(
          ['沉眠', '小憩', '睡觉-循环', '熟睡', '安睡', '睡着', '睡眠', '趴睡', '午睡', '打呼'],
          /惊醒|开始|起来/
        ) || findLikeExcluding(['睡觉'], /开始|起来|惊醒|醒/);
      const sleepEnd = findLike('睡觉-起来', '超大伸懒腰', '伸懒腰', '哈欠', '醒来', '起床');
      const sleepLoopId = sleepLoop || sleepStart;
      const sleepLoopAnim = sleepLoopId ? animations.find((a) => a.id === sleepLoopId) : null;
      const sleepLoopRange =
        sleepLoopAnim &&
        /沉眠|小憩/.test(textOf(sleepLoopAnim)) &&
        sleepLoopAnim.frameCount >= 90
          ? [
              Math.round(sleepLoopAnim.frameCount * 0.325),
              Math.round(sleepLoopAnim.frameCount * 0.533)
            ]
          : null;

      const clicksPool = byCat('点击回应');
      const emotionPool = byCat('情绪反应');
      const balancePool = byCat('余额');
      const orderedBalance = [
        balancePool.find((x) => x.includes('满溢')),
        balancePool.find((x) => x.includes('叮当')),
        balancePool.find((x) => x.includes('如常')),
        balancePool.find((x) => x.includes('皱眉')),
        balancePool.find((x) => x.includes('如洗')),
        balancePool.find((x) => x.includes('不剩'))
      ].filter(Boolean);
      const mergedBalance = Array.from(new Set([...orderedBalance, ...balancePool]));

      const workPool = byCat('工作状态');
      const workMap = {
        thinking: workPool.find((x) => x.includes('思考')) || findLike('吃Token', '思考') || workPool[0] || '',
        working: workPool.find((x) => x.includes('忙碌') || x.includes('写代码')) || findLike('写代码', '忙碌') || workPool[0] || '',
        organizing: workPool.find((x) => x.includes('归档')) || workPool[0] || '',
        waiting: workPool.find((x) => /踱步|张望|等待/.test(x)) || findLike('元气挥手', '敲击桌面') || workPool[0] || clicksPool[0] || '',
        done: workPool.find((x) => /庆祝|雀跃|完成|胜利/.test(x)) || findLike('开心跃动', '欢呼') || clicksPool[0] || workPool[0] || '',
        error: workPool.find((x) => /叹气|冒汗|报错|慌|委屈/.test(x)) || findLike('气急败坏', '被吓一跳', '傲娇生气') || emotionPool[0] || clicksPool[0] || ''
      };

      const impactCandidates = Array.from(
        new Set([findLike('被吓一跳'), findLike('重力下蹲'), findLike('傲娇生气'), ...emotionPool].filter(Boolean))
      );
      const impactsPool = impactCandidates.length > 0 ? impactCandidates : clicksPool.slice(0, 2);

      const NON_CASUAL_CATS = new Set(['待机', '转向', '移动', '拖拽', '点击回应', '工作状态', '余额', '碎碎念', '情绪反应', '睡觉', '睡眠']);
      const casualPool = animations
        .filter((a) => !NON_CASUAL_CATS.has(a.category) && !SLEEP_IDLE_EXCLUDE_RE.test(textOf(a)))
        .map((a) => a.id);

      const categoriesMap = {};
      for (const a of animations) {
        if (!categoriesMap[a.category]) categoriesMap[a.category] = [];
        categoriesMap[a.category].push(a.id);
      }

      const nonRoamCats = new Set(['拖拽', '点击回应', '工作状态', '余额', '情绪反应']);
      const hasValidMoving = (mv) =>
        Array.isArray(mv) &&
        mv.some((seg) => Array.isArray(seg) && seg.length >= 2 && Number(seg[1]) >= Number(seg[0]) && (seg[2] === undefined || Number(seg[2]) > 0));
      const allMoveCandidates = animations
        .filter((a) => {
          if (/360度旋转|原地旋转/.test(`${a.id} ${a.name}`)) return false;
          if (nonRoamCats.has(a.category)) return false;
          if (hasValidMoving(a.moving)) return true;
          return a.category === '移动';
        })
        .map((a) => a.id);
      const directionalMoves = allMoveCandidates.filter((id) => !/原地漂浮踏步/.test(id));
      const movePool = directionalMoves.length > 0 ? directionalMoves : allMoveCandidates;

      const packData = {
        id: clean,
        name: getPackDefaultName(clean, parsed.name),
        count: animations.length,
        animations,
        byId: Object.fromEntries(animations.map((a) => [a.id, a])),
        categories: Object.entries(categoriesMap).map(([name, ids]) => ({ name, ids })),
        pools: {
          idle: defaultIdle,
          turn: byCat('转向'),
          drag: byCat('拖拽'),
          clicks: clicksPool,
          moves: movePool,
          whispers: byCat('碎碎念'),
          impacts: impactsPool,
          casual: casualPool,
          balance: mergedBalance,
          work: workMap,
          sleep: (sleepLoop || sleepStart)
            ? {
                start: sleepStart || null,
                loop: sleepLoopId,
                end: sleepEnd || null,
                loopRange: sleepLoopRange
              }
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

  resolvePackAsset(packRoot, rel) {
    const segs = String(rel || '').split('/').filter(Boolean);
    if (!segs.length || segs.length > 3 || segs.some((s) => s === '.' || s === '..' || s.includes('\\') || s.includes('\0'))) return null;
    try { return { segs, fullPath: resolveSafeCachePath(packRoot, segs) }; } catch { return null; }
  }

  async getPackCacheStatus(packId) {
    const clean = String(packId || '').trim();
    if (!SAFE_ID_RE.test(clean)) throw new Error('Invalid pack id');
    const pack = await this.getPackActions(clean);
    const packRoot = resolveSafeCachePath(CACHE_DIR, ['pets', clean]);
    const statSize = async (rel) => {
      const target = this.resolvePackAsset(packRoot, rel);
      if (!target) return 0;
      try { const st = await fs.promises.stat(target.fullPath); return st.size > 0 ? st.size : 0; } catch { return 0; }
    };
    let cached = 0;
    let totalBytes = 0;
    for (const a of pack.animations) {
      const wSize = await statSize(a.webp);
      if (wSize > 0) { cached += 1; totalBytes += wSize; }
      if (a.audio) totalBytes += await statSize(a.audio);
    }
    const job = this.packCacheJobs.get(clean);
    return {
      ok: true, packId: clean, total: pack.animations.length, cached,
      totalMB: Number((totalBytes / (1024 * 1024)).toFixed(1)),
      running: Boolean(job && job.running),
      done: job && job.running ? job.done : cached,
      failed: job ? job.failed : 0
    };
  }

  getPackCacheGen(packId) { return this.packCacheGen.get(packId) || 0; }

  async startPackPreCache(packId) {
    const clean = String(packId || '').trim();
    if (!SAFE_ID_RE.test(clean)) throw new Error('Invalid pack id');
    if (this.packCacheJobs.get(clean)?.running) {
      return { ...(await this.getPackCacheStatus(clean)), alreadyRunning: true };
    }
    const gen = this.getPackCacheGen(clean);
    const job = { packId: clean, running: true, cancelled: false, total: 0, done: 0, failed: 0, gen, donePromise: null };
    this.packCacheJobs.set(clean, job);
    try {
      const pack = await this.getPackActions(clean);
      const packRoot = resolveSafeCachePath(CACHE_DIR, ['pets', clean]);
      const missing = [];
      for (const a of pack.animations) {
        const target = this.resolvePackAsset(packRoot, a.webp);
        let hit = false;
        if (target) {
          try { hit = (await fs.promises.stat(target.fullPath)).size > 0; } catch {}
        }
        if (!hit) missing.push(a);
      }
      if (job.cancelled || this.getPackCacheGen(clean) !== gen) {
        job.running = false;
        if (this.packCacheJobs.get(clean) === job) this.packCacheJobs.delete(clean);
        return this.getPackCacheStatus(clean);
      }
      const initialCached = pack.animations.length - missing.length;
      if (missing.length === 0) {
        job.running = false;
        if (this.packCacheJobs.get(clean) === job) this.packCacheJobs.delete(clean);
        return this.getPackCacheStatus(clean);
      }
      job.total = pack.animations.length;
      job.done = initialCached;
      const shouldWrite = () => !job.cancelled && this.getPackCacheGen(clean) === gen;
      const fetchOne = async (relStr) => {
        const target = this.resolvePackAsset(packRoot, relStr);
        if (!target) throw new Error('Invalid asset path');
        const rel = `pets/${clean}/${target.segs.join('/')}`;
        if (this.inFlightAssets.has(rel)) {
          await this.inFlightAssets.get(rel);
          if (!shouldWrite()) return;
          try { if ((await fs.promises.stat(target.fullPath)).size > 0) return; } catch {}
        }
        const prom = fetchAboutmeAsset(rel, ['pets', clean, ...target.segs], 30 * 24 * 3600 * 1000, { awaitWrite: true, shouldWrite });
        this.inFlightAssets.set(rel, prom);
        try { return await prom; } finally { this.inFlightAssets.delete(rel); }
      };
      let cursor = 0;
      const worker = async () => {
        while (shouldWrite() && cursor < missing.length) {
          const a = missing[cursor++];
          try {
            await fetchOne(a.webp);
            if (shouldWrite()) {
              job.done += 1;
              if (a.audio) await fetchOne(a.audio).catch(() => {});
            }
          } catch {
            if (shouldWrite()) job.failed += 1;
          }
        }
      };
      job.donePromise = Promise.all(Array.from({ length: Math.min(4, missing.length) }, () => worker()))
        .finally(() => { job.running = false; })
        .catch(() => {});
      return { ok: true, packId: clean, total: job.total, cached: initialCached, running: true, done: job.done, failed: 0 };
    } catch (err) {
      job.running = false;
      if (this.packCacheJobs.get(clean) === job) this.packCacheJobs.delete(clean);
      throw err;
    }
  }

  async clearPackCache(packId) {
    const clean = String(packId || '').trim();
    if (!SAFE_ID_RE.test(clean)) throw new Error('Invalid pack id');
    this.packCacheGen.set(clean, this.getPackCacheGen(clean) + 1);
    const job = this.packCacheJobs.get(clean);
    if (job) {
      job.cancelled = true; job.running = false; this.packCacheJobs.delete(clean);
      if (job.donePromise) await Promise.race([job.donePromise.catch(() => {}), new Promise((r) => setTimeout(r, 800).unref?.())]);
    }
    await fs.promises.rm(resolveSafeCachePath(CACHE_DIR, ['pets', clean, 'spritesheet']), { recursive: true, force: true });
    await fs.promises.rm(resolveSafeCachePath(CACHE_DIR, ['pets', clean, 'audio']), { recursive: true, force: true });
    return this.getPackCacheStatus(clean);
  }

  enrichTokenSpeed(ts, conversationId) {
    if (!ts || typeof ts !== 'object') return ts;
    const cid = String(conversationId || ts.conversationId || this.lastActiveConvId || '').trim();
    const info = CONV_ID_RE.test(cid) ? readConversationRealModel(cid) : null;
    if (!info) return ts;
    return {
      ...ts,
      realModel: info.realModel || ts.realModel || '',
      displayModel: info.displayModel || ts.displayModel || '',
      modelEnum: info.modelEnum || ts.modelEnum || '',
      shortEnum: info.shortEnum || ts.shortEnum || '',
      model: ts.model || info.displayModel || info.realModel || ''
    };
  }

  buildStreamingTokenSpeed(conversationId, now, modelName = '') {
    return this.enrichTokenSpeed(
      this.tokenTracker.buildStreaming(this.telemetry.tokenSpeed, conversationId, now, modelName),
      conversationId
    );
  }

  beginGenTracking(conversationId, now, fromHook = false) {
    if (this.tokenFlushTimer) {
      clearTimeout(this.tokenFlushTimer);
      this.tokenFlushTimer = null;
    }
    const cid = String(conversationId || this.lastActiveConvId || '').trim();
    this.tokenTracker.beginTracking(cid, now, fromHook);
  }

  scheduleDelayedTokenRead(conversationId, triggerMs, streaming = false) {
    if (this.tokenFlushTimer) clearTimeout(this.tokenFlushTimer);
    const capturedMs = Number(triggerMs) || Date.now();
    this.tokenFlushTimer = setTimeout(() => {
      this.tokenFlushTimer = null;
      if (this.updateTokenSpeedFromTranscript(conversationId, capturedMs, { fromHook: true, streaming })) {
        this.broadcast('telemetry', this.telemetry);
      }
    }, 650);
    this.tokenFlushTimer.unref?.();
  }

  updateTokenSpeedFromTranscript(conversationId, now, opts = {}) {
    const cid = String(conversationId || this.lastActiveConvId || '').trim();
    const res = this.tokenTracker.updateFromTranscript(this.telemetry.tokenSpeed, cid, now, opts);
    if (res.updated) {
      this.telemetry.tokenSpeed = this.enrichTokenSpeed(res.tokenSpeed, cid);
      return true;
    }
    return false;
  }

  finishStreamingTokenSpeed(conversationId, now, fromHook = false) {
    const cid = String(conversationId || this.lastActiveConvId || '').trim();
    const updated = cid
      ? this.updateTokenSpeedFromTranscript(cid, now, { fromHook, streaming: false })
      : false;
    if (!updated && cid) this.scheduleDelayedTokenRead(cid, now, false);
    if (!updated && this.telemetry.tokenSpeed.streaming) {
      this.telemetry.tokenSpeed = { ...this.telemetry.tokenSpeed, streaming: false, updatedAt: now };
      return { updated: false, changed: true };
    }
    return { updated, changed: updated };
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
        let activeConvId = '';
        let waitingProject = '';
        let waitingReason = '';

        for (const item of entries) {
          if (!item || typeof item !== 'object') continue;
          const st = String(item.status || '');
          const itemId = String(item.id || item.cascadeId || item.trajectoryId || '').trim();
          const ws = Array.isArray(item.waitingSteps) ? item.waitingSteps : [];
          if (ws.length > 0) {
            waitingProject = String(item.summary || item.title || '当前任务').slice(0, 28);
            waitingReason = String((ws[0] && (ws[0].type || ws[0].stepType || '待确认')) || '请求确认');
            if (!activeConvId && CONV_ID_RE.test(itemId)) activeConvId = itemId;
          }
          if (st === 'CASCADE_RUN_STATUS_RUNNING' || st === 'RUNNING') {
            runningCount += 1;
            if (!activeTitle) activeTitle = String(item.summary || item.title || '思考中').slice(0, 28);
            if (!activeConvId && CONV_ID_RE.test(itemId)) activeConvId = itemId;
          }
        }

        if (activeTitle) this.lastActiveTitle = activeTitle;
        else if (waitingProject) this.lastActiveTitle = waitingProject;
        if (activeConvId) this.lastActiveConvId = activeConvId;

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

        let speedChanged = false;
        const targetConvId = activeConvId || this.lastActiveConvId;
        if (nextStatus === 'thinking' && prevStatus !== 'thinking' && prevStatus !== 'working') {
          if (targetConvId) {
            this.beginGenTracking(targetConvId, now, false);
          }
          this.telemetry.tokenSpeed = this.buildStreamingTokenSpeed(targetConvId, now);
          speedChanged = true;
        } else if (nextStatus === 'thinking' && targetConvId) {
          if (this.updateTokenSpeedFromTranscript(targetConvId, now, { streaming: true })) {
            speedChanged = true;
          }
        } else if (nextStatus !== 'thinking' && prevStatus === 'thinking') {
          if (this.finishStreamingTokenSpeed(targetConvId, now, false).changed) {
            speedChanged = true;
          }
        }

        this.telemetry.workStatus = nextStatus;
        this.telemetry.runningCount = runningCount;
        this.telemetry.activeTitle = activeTitle || (nextStatus === 'done' ? this.lastActiveTitle : '');
        this.telemetry.activeConversationId = targetConvId || '';
        this.telemetry.waitingProject = waitingProject;
        this.telemetry.waitingReason = waitingReason;
        this.telemetry.updatedAt = now;

        if (nextStatus !== prevStatus || waitingProject !== prevWaiting || speedChanged) {
          this.broadcast('telemetry', this.telemetry);
          if (nextStatus === 'waiting' && this.config.notifications.enabled && this.config.notifications.onWaiting) {
            this.broadcast('command', {
              action: 'notify',
              title: `🐾 ${waitingProject || 'Antigravity'} 等待确认`,
              body: `需要铲屎官确认啦：${waitingReason}`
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

  async pollQuota(force = false, opts = {}) {
    this.lastRefilledPools = [];
    if (!force && this.telemetry.quota && Date.now() - this.telemetry.quota.fetchedAt < 45000) {
      return this.telemetry.quota;
    }
    const res = await callLanguageServerRpc('RetrieveUserQuotaSummary', force ? { forceRefresh: true } : {}, 6000);
    const parsed = parseQuotaGroups(res);
    if (parsed) {
      this.telemetry.quota = parsed;
      this.telemetry.lsConnected = true;
      const refilled = [];
      for (const g of parsed.groups || []) {
        for (const b of g.buckets || []) {
          const key = `${g.label || 'Model'}:${b.windowKind || '5h'}`;
          const pct = Number(b.remainingPct);
          if (!Number.isFinite(pct)) continue;
          if (pct < 25) {
            this.lowQuotaPools.add(key);
          } else if (pct >= 90 && this.lowQuotaPools.has(key)) {
            this.lowQuotaPools.delete(key);
            refilled.push({ label: g.label || 'Model', windowKind: b.windowKind || '5h', remainingPct: pct });
          }
        }
      }
      this.lastRefilledPools = refilled;
      this.broadcast('telemetry', this.telemetry);
      if (refilled.length > 0 && !opts.suppressHypeBroadcast) {
        this.broadcast('command', { action: 'reset-hype', refilled });
      }
    }
    return this.telemetry.quota;
  }

  async fetchWeather(cityOverride) {
    const targetCity = String(cityOverride ?? this.config.weatherCity ?? '').trim();
    if (this.weatherCache && this.weatherCache.query === targetCity && Date.now() - this.weatherCache.ts < 10 * 60 * 1000) {
      return this.weatherCache.data;
    }
    const data = await fetchWeatherData(targetCity, httpGetBuffer);
    this.weatherCache = { query: targetCity, ts: Date.now(), data };
    return data;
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
        buildId: OVERLAY_BUILD_ID,
        onOriginsDiscovered: (origins) => {
          for (const o of origins || []) {
            if (o) this.allowedHostOrigins.add(String(o).toLowerCase());
          }
        }
      });
      if (Array.isArray(res.mountedOrigins)) {
        for (const o of res.mountedOrigins) {
          if (o) this.allowedHostOrigins.add(String(o).toLowerCase());
        }
      }
      if (this.manualStopped && !isManual) {
        return { ok: false, running: false, mode: 'embedded', skipped: true };
      }
      this.lastMountCheckAt = Date.now();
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
    await unmountFromAntigravity(`http://${BIND_HOST}:${this.port}`);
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
      version: '1.3.3',
      port: this.port,
      desktop: {
        mode: 'embedded',
        running: this.embedState.mounted,
        cdpPort: this.embedState.cdpPort,
        mountedCount: this.embedState.mountedCount,
        visible: this.config.desktopVisible,
        lastError: this.embedState.lastError
      },
      configVersion: this.configVersion,
      config: this.config,
      telemetry: this.telemetry,
      lastHookEvent: this.lastHookEvent,
      customQuotes: this.customQuotesStore.load(),
      customQuotesPath: this.customQuotesStore.filePath
    };
  }

  isAllowedOrigin(origin) {
    if (!origin) return true;
    const o = String(origin).toLowerCase();
    if (isSelfOrigin(o, this.port)) return true;
    if (this.allowedHostOrigins.has(o)) return true;
    return false;
  }

  corsHeaders(req) {
    const origin = req && req.headers ? req.headers.origin : '';
    const headers = { 'Vary': 'Origin' };
    if (origin && this.isAllowedOrigin(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
    }
    return headers;
  }

  replyJson(req, res, status, obj) {
    return _sendJson(req, res, status, obj, this.corsHeaders(req));
  }

  checkAuth(req, method, urlObj) {
    const origin = req.headers.origin || '';
    if (origin && !this.isAllowedOrigin(origin)) return false;
    if (!this.token) return true;
    const pathname = urlObj ? urlObj.pathname : '/';
    if (method === 'OPTIONS') return true;
    // Allow public UI, stylesheet, healthz/health, and static sprite assets (still protected by Origin allowlist above)
    if (
      (method === 'GET' || method === 'HEAD') &&
      (pathname === '/healthz' || pathname === '/health' || pathname === '/' || pathname === '/ui.html' || pathname === '/ui.css' || pathname.startsWith('/assets/pet/'))
    ) {
      return true;
    }
    const hdr = String(req.headers['x-sidecar-token'] || '').trim();
    if (hdr && hdr === this.token) return true;
    const qTok = urlObj ? String(urlObj.searchParams.get('token') || '').trim() : '';
    if (qTok && qTok === this.token) return true;
    // Allow own Sidecar UI origin without duplicate header (e.g., same-origin EventSource)
    if (isSelfOrigin(origin, this.port)) return true;
    return false;
  }

  async handleRequest(req, res) {
    const urlObj = new URL(req.url || '/', `http://${BIND_HOST}:${this.port || 80}`);
    const p = urlObj.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      if (req.headers.origin && !this.isAllowedOrigin(req.headers.origin)) {
        res.writeHead(403);
        res.end();
        return;
      }
      res.writeHead(204, {
        ...this.corsHeaders(req),
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,X-Sidecar-Token'
      });
      res.end();
      return;
    }

    if (!this.checkAuth(req, method, urlObj)) {
      return this.replyJson(req, res, 403, { error: 'Forbidden origin or token' });
    }

    if (p === '/healthz' || p === '/health') {
      return this.replyJson(req, res, 200, { ok: true, pluginId: PLUGIN_ID, pid: process.pid, desktopRunning: this.isDesktopRunning() });
    }

    if (p === '/ui.css' && (method === 'GET' || method === 'HEAD')) {
      const css = await readStaticTextCached(UI_CSS_PATH);
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(method === 'HEAD' ? '' : css);
      return;
    }

    if (p === '/' || p === '/ui.html') {
      const html = await readStaticTextCached(UI_HTML_PATH);
      const safeBootJson = JSON.stringify({
        apiBase: '',
        token: this.token || ''
      }).replace(/</g, '\\u003c');
      const boot = `<script>window.__AGY_PET_BOOT__=${safeBootJson};</script>`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html.replace('<!--__BOOT__-->', boot));
      return;
    }

    if (p === '/api/events' && method === 'GET') {
      // Sweep dead streams first; reject overflow with 503 instead of kicking active windows into reconnect loops
      const MAX_SSE_CLIENTS = 12;
      for (const client of this.sseClients) {
        if (client.writableEnded || client.destroyed) this.sseClients.delete(client);
      }
      if (this.sseClients.size >= MAX_SSE_CLIENTS) {
        res.writeHead(503, {
          'Content-Type': 'application/json; charset=utf-8',
          'Retry-After': '5',
          ...this.corsHeaders(req)
        });
        res.end(JSON.stringify({ error: 'Too many SSE clients' }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        ...this.corsHeaders(req)
      });
      res.write(`event: init\ndata: ${JSON.stringify(this.getPublicState())}\n\n`);
      this.sseClients.add(res);
      let closed = false;
      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(hb);
        this.sseClients.delete(res);
      };
      const hb = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          cleanup();
        }
      }, 20000);
      hb.unref?.();
      req.on('close', cleanup);
      req.on('aborted', cleanup);
      res.on('close', cleanup);
      return;
    }

    if (p === '/api/state' && method === 'GET') {
      return this.replyJson(req, res, 200, this.getPublicState());
    }

    if (p === '/api/catalog' && method === 'GET') {
      const items = await this.getCatalog();
      return this.replyJson(req, res, 200, { ok: true, items });
    }

    if (p.startsWith('/api/pack/') && method === 'GET') {
      let packId;
      try {
        packId = decodeURIComponent(p.slice('/api/pack/'.length)).split('/')[0];
      } catch {
        return this.replyJson(req, res, 400, { error: 'Malformed pack id' });
      }
      if (!SAFE_ID_RE.test(packId)) {
        return this.replyJson(req, res, 400, { error: 'Invalid pack id' });
      }
      if (!ALLOWED_PACK_IDS.has(packId)) {
        return this.replyJson(req, res, 400, { ok: false, error: 'Unsupported pack id' });
      }
      const data = await this.getPackActions(packId);
      return this.replyJson(req, res, 200, { ok: true, pack: data });
    }

    if (p === '/api/pack-cache' && method === 'GET') {
      const packId = String(urlObj.searchParams.get('pack') || this.config.pets?.[0]?.pack || 'gemini').trim();
      if (!SAFE_ID_RE.test(packId)) return this.replyJson(req, res, 400, { error: 'Invalid pack id' });
      if (!ALLOWED_PACK_IDS.has(packId)) return this.replyJson(req, res, 400, { ok: false, error: 'Unsupported pack id' });
      return this.replyJson(req, res, 200, await this.getPackCacheStatus(packId));
    }

    if (p.startsWith('/api/pack-cache/') && method === 'POST') {
      const action = p.slice('/api/pack-cache/'.length);
      if (action === 'start' || action === 'cancel' || action === 'clear') {
        const body = await readRequestBody(req);
        const packId = String(body.pack || this.config.pets?.[0]?.pack || 'gemini').trim();
        if (!SAFE_ID_RE.test(packId)) return this.replyJson(req, res, 400, { error: 'Invalid pack id' });
        if (!ALLOWED_PACK_IDS.has(packId)) return this.replyJson(req, res, 400, { ok: false, error: 'Unsupported pack id' });
        if (action === 'start') return this.replyJson(req, res, 200, await this.startPackPreCache(packId));
        if (action === 'clear') return this.replyJson(req, res, 200, await this.clearPackCache(packId));
        const job = this.packCacheJobs.get(packId);
        if (job) {
          job.cancelled = true;
          job.running = false;
        }
        return this.replyJson(req, res, 200, await this.getPackCacheStatus(packId));
      }
    }

    // Strict path-traversal-proof asset proxy: /assets/pet/<pack>/<subpath...>
    if (p.startsWith('/assets/pet/') && method === 'GET') {
      let decodedSegs;
      try {
        decodedSegs = p.slice('/assets/pet/'.length).split('/').filter(Boolean).map((s) => decodeURIComponent(s));
      } catch {
        return this.replyJson(req, res, 400, { error: 'Malformed URL encoding' });
      }
      const packId = decodedSegs[0] || '';
      const subParts = decodedSegs.slice(1);
      if (!SAFE_ID_RE.test(packId) || subParts.length === 0 || subParts.length > 3) {
        return this.replyJson(req, res, 400, { error: 'Invalid asset path' });
      }
      if (!ALLOWED_PACK_IDS.has(packId)) {
        return this.replyJson(req, res, 400, { ok: false, error: 'Unsupported pack id' });
      }
      for (const seg of subParts) {
        if (!seg || seg === '.' || seg === '..' || seg.includes('/') || seg.includes('\\') || seg.includes('\0')) {
          return this.replyJson(req, res, 400, { error: 'Invalid path segment' });
        }
      }
      // Verify resolved cache path stays strictly inside <CACHE_DIR>/pets/<packId>/
      try {
        const packRoot = resolveSafeCachePath(CACHE_DIR, ['pets', packId]);
        resolveSafeCachePath(packRoot, subParts);
      } catch {
        return this.replyJson(req, res, 400, { error: 'Path traversal blocked' });
      }

      const rel = `pets/${packId}/${subParts.join('/')}`;
      const cacheSegments = ['pets', packId, ...subParts];
      let buf;
      const inflightKey = rel;
      if (this.inFlightAssets.has(inflightKey)) {
        buf = await this.inFlightAssets.get(inflightKey);
      } else {
        const assetGen = this.getPackCacheGen(packId);
        const prom = fetchAboutmeAsset(rel, cacheSegments, 30 * 24 * 3600 * 1000, {
          shouldWrite: () => this.getPackCacheGen(packId) === assetGen
        });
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
        ...this.corsHeaders(req)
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
      return this.replyJson(req, res, 200, { ok: true, config: this.config });
    }

    if (p === '/api/pets/add' && method === 'POST') {
      const body = await readRequestBody(req);
      if (this.config.pets.length >= 6) {
        return this.replyJson(req, res, 400, { error: '最多同时养 6 只桌宠' });
      }
      const pack = String(body.pack || 'gemini').replace(/[^a-zA-Z0-9_-]/g, '') || 'gemini';
      if (!ALLOWED_PACK_IDS.has(pack)) {
        return this.replyJson(req, res, 400, { ok: false, error: 'Unsupported pack id' });
      }
      const catalog = await this.getCatalog();
      if (this.config.pets.length >= 6) {
        return this.replyJson(req, res, 400, { error: '最多同时养 6 只桌宠' });
      }
      const hit = catalog.find((c) => c.id === pack);
      const defaultName = getPackDefaultName(pack, hit ? hit.name : pack);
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
      return this.replyJson(req, res, 200, { ok: true, pet: newPet, config: this.config });
    }

    if (p === '/api/pets/update' && method === 'POST') {
      const body = await readRequestBody(req);
      const id = String(body.id || '');
      const idx = this.config.pets.findIndex((x) => x.id === id);
      if (idx === -1) return this.replyJson(req, res, 404, { error: 'Pet not found' });
      if (body.pack !== undefined && !ALLOWED_PACK_IDS.has(String(body.pack).trim())) {
        return this.replyJson(req, res, 400, { ok: false, error: 'Unsupported pack id' });
      }
      this.config.pets[idx] = normalizePet({ ...this.config.pets[idx], ...body, id }, idx);
      this.saveConfig();
      return this.replyJson(req, res, 200, { ok: true, pet: this.config.pets[idx], config: this.config });
    }

    if (p === '/api/pets/remove' && method === 'POST') {
      const body = await readRequestBody(req);
      const id = String(body.id || '');
      if (this.config.pets.length <= 1) {
        return this.replyJson(req, res, 400, { error: '至少保留一只桌宠' });
      }
      const next = this.config.pets.filter((x) => x.id !== id);
      if (next.length === this.config.pets.length) return this.replyJson(req, res, 404, { error: 'Pet not found' });
      this.config.pets = next;
      this.saveConfig();
      return this.replyJson(req, res, 200, { ok: true, config: this.config });
    }

    if (p === '/api/event' && method === 'POST') {
      const body = await readRequestBody(req);
      const now = Date.now();
      const type = String(body.type || '').trim().slice(0, 48);
      const toolName = String(body.toolName || '').trim().slice(0, 64);
      const error = String(body.error || '').replace(/\s+/g, ' ').trim().slice(0, 180);
      const terminationReason = String(body.terminationReason || '').trim().slice(0, 64);
      const conversationId = String(body.conversationId || '').trim().slice(0, 64);
      const modelName = String(body.modelName || '').trim().slice(0, 64);
      if (!type) return this.replyJson(req, res, 400, { error: 'Missing event type' });

      if (CONV_ID_RE.test(conversationId)) {
        this.lastActiveConvId = conversationId;
      }

      this.lastHookEvent = { type, toolName, error, terminationReason, conversationId, at: now };
      let triggered = '';
      const cid = CONV_ID_RE.test(conversationId) ? conversationId : this.lastActiveConvId;
      const readCumulativeTokens = () => {
        const ts = this.telemetry.tokenSpeed;
        if (ts && (!cid || ts.conversationId === cid)) {
          const sum = (Number(ts.sessionTotalInputTokens) || 0) + (Number(ts.sessionOutputTokens) || 0);
          if (sum > 0) return sum;
        }
        if (CONV_ID_RE.test(cid)) {
          const stats = readTranscriptTokenStats(cid, resolveSafeCachePath);
          if (stats) {
            return (Number(stats.sessionTotalInputTokens) || 0) + (Number(stats.sessionOutputTokens) || 0);
          }
        }
        return 0;
      };

      if (type === 'PreInvocation') {
        this.beginGenTracking(cid, now, true);
        this.telemetry.tokenSpeed = this.buildStreamingTokenSpeed(cid, now, modelName);
        this.broadcast('telemetry', this.telemetry);
        const tracked = this.hookTracker.onEvent({ type, toolName, error, terminationReason, conversationId: cid }, now, readCumulativeTokens());
        this.broadcast('command', { action: 'hook-phase', phase: tracked.phase || 'thinking', toolName: '', hadError: tracked.hadError });
        triggered = 'gen-start';
      } else if (type === 'PreToolUse') {
        const tracked = this.hookTracker.onEvent({ type, toolName, error, terminationReason, conversationId: cid }, now, readCumulativeTokens());
        this.broadcast('command', {
          action: 'hook-phase',
          phase: tracked.phase || 'thinking',
          toolPhase: tracked.toolPhase || 'thinking',
          toolName,
          hadError: tracked.hadError,
          toolCount: tracked.toolCount
        });
        triggered = `tool-${tracked.phase || 'thinking'}`;
      } else if (type === 'PostInvocation') {
        const fin = this.finishStreamingTokenSpeed(cid, now, true);
        this.broadcast('telemetry', this.telemetry);
        const tracked = this.hookTracker.onEvent({ type, toolName, error, terminationReason, conversationId: cid }, now, readCumulativeTokens());
        if (error && now - this.lastHookErrorAt >= 4500) {
          this.lastHookErrorAt = now;
          triggered = 'hook-error';
          this.broadcast('command', { action: 'hook-error', toolName: toolName || 'Model', error });
        } else {
          triggered = fin.updated ? 'gen-measured' : (tracked.action === 'error' ? 'hook-error' : 'gen-end');
        }
      } else if (type === 'PostToolUse') {
        const tracked = this.hookTracker.onEvent({ type, toolName, error, terminationReason, conversationId: cid }, now, readCumulativeTokens());
        if (error) {
          if (now - this.lastHookErrorAt >= 4500) {
            this.lastHookErrorAt = now;
            triggered = 'hook-error';
            this.broadcast('command', { action: 'hook-error', toolName, error });
          }
        } else if (tracked.action === 'work-phase') {
          this.broadcast('command', { action: 'hook-phase', phase: tracked.phase, toolName, hadError: tracked.hadError });
          triggered = `post-${tracked.phase}`;
        }
      } else if (type === 'SessionStart') {
        this.hookTracker.onEvent({ type, toolName, error, terminationReason, conversationId: cid }, now, 0);
        if (now - this.lastHookSessionAt >= 30000) {
          this.lastHookSessionAt = now;
          triggered = 'hook-session-start';
          this.broadcast('command', { action: 'hook-session-start' });
        }
      } else if (type === 'Stop') {
        this.finishStreamingTokenSpeed(cid, now, true);
        this.broadcast('telemetry', this.telemetry);
        const tracked = this.hookTracker.onEvent({ type, toolName, error, terminationReason, conversationId: cid }, now, readCumulativeTokens());
        if (tracked.action === 'error' && now - this.lastHookErrorAt >= 4500) {
          this.lastHookErrorAt = now;
          triggered = 'hook-error';
          this.broadcast('command', { action: 'hook-error', toolName: tracked.toolName || 'Session', error: tracked.error || terminationReason });
        } else if (tracked.action === 'turn-complete') {
          triggered = `turn-${tracked.reward || 'done'}`;
          this.broadcast('command', {
            action: 'hook-turn-complete',
            reward: tracked.reward || 'done',
            toolCount: tracked.toolCount || 0,
            durationMs: tracked.durationMs || 0,
            tokenDelta: tracked.tokenDelta || 0
          });
        }
      }

      return this.replyJson(req, res, 200, { ok: true, type, triggered });
    }

    if (p === '/api/custom-quotes' && method === 'GET') {
      const info = this.customQuotesStore.getInfo();
      this.broadcast('custom-quotes', info.quotes);
      return this.replyJson(req, res, 200, { ok: true, ...info });
    }

    if (p === '/api/token-speed' && method === 'GET') {
      const hasQueryCid = urlObj.searchParams.has('conversationId');
      const rawCid = String(urlObj.searchParams.get('conversationId') || '').trim();
      if (hasQueryCid && !rawCid) {
        return this.replyJson(req, res, 200, {
          ok: true,
          tokenSpeed: null,
          latestTranscript: null,
          realModelInfo: null
        });
      }
      const cid = rawCid || String(this.lastActiveConvId || '').trim();
      const latest = CONV_ID_RE.test(cid) ? readTranscriptTokenStats(cid, resolveSafeCachePath) : null;
      const realModelInfo = CONV_ID_RE.test(cid) ? readConversationRealModel(cid) : null;
      const speedSummary = CONV_ID_RE.test(cid) && typeof this.tokenTracker.getConversationSpeedSummary === 'function'
        ? this.tokenTracker.getConversationSpeedSummary(cid)
        : null;
      const curTs = this.telemetry.tokenSpeed;
      const enrichedTokenSpeed = curTs && curTs.conversationId === cid
        ? this.enrichTokenSpeed(curTs, cid)
        : null;
      const enrichedLatest = latest
        ? {
            ...latest,
            ...(speedSummary || {}),
            ...(realModelInfo
              ? {
                  realModel: realModelInfo.realModel || '',
                  displayModel: realModelInfo.displayModel || '',
                  modelEnum: realModelInfo.modelEnum || '',
                  shortEnum: realModelInfo.shortEnum || ''
                }
              : {})
          }
        : latest;
      return this.replyJson(req, res, 200, {
        ok: true,
        tokenSpeed: enrichedTokenSpeed,
        latestTranscript: enrichedLatest,
        realModelInfo
      });
    }

    if (p === '/api/model' && method === 'GET') {
      const cid = String(urlObj.searchParams.get('conversationId') || this.lastActiveConvId || '').trim();
      const info = CONV_ID_RE.test(cid) ? readConversationRealModel(cid) : null;
      return this.replyJson(req, res, 200, { ok: true, conversationId: cid, modelInfo: info });
    }

    if ((p === '/api/command' || p === '/api/play' || p === '/api/say' || p === '/api/sleep' || p === '/api/wake') && method === 'POST') {
      const body = await readRequestBody(req);
      let action = body.action;
      if (p === '/api/play') action = 'play';
      if (p === '/api/say') action = 'say';
      if (p === '/api/sleep') action = 'sleep';
      if (p === '/api/wake') action = 'wake';
      if (!action) return this.replyJson(req, res, 400, { error: 'Missing action' });

      if (action === 'play') {
        const animId = String(body.animId || '').trim();
        if (!animId) return this.replyJson(req, res, 400, { ok: false, error: 'Missing animId' });
        for (const c of this.sseClients) {
          if (c.writableEnded || c.destroyed) this.sseClients.delete(c);
        }
        if (this.sseClients.size === 0) {
          return this.replyJson(req, res, 503, { ok: false, error: '桌宠浮层未连接，请先启动或显示桌宠' });
        }
        const pets = Array.isArray(this.config?.pets) ? this.config.pets : [];
        const petId = String(body.petId || '').trim();
        if (petId) {
          const pet = pets.find((x) => x.id === petId);
          if (!pet) return this.replyJson(req, res, 404, { ok: false, error: 'Pet not found' });
          const pack = await this.getPackActions(pet.pack);
          if (!pack?.byId?.[animId]) {
            return this.replyJson(req, res, 400, { ok: false, error: `当前角色「${pet.name}」不含动作「${animId}」，请刷新动作列表` });
          }
        } else {
          const enabledPets = pets.filter((x) => x.enabled !== false);
          const targets = enabledPets.length > 0 ? enabledPets : pets.slice(0, 1);
          let matched = false;
          for (const pet of targets) {
            const pack = await this.getPackActions(pet.pack);
            if (pack?.byId?.[animId]) {
              matched = true;
              break;
            }
          }
          if (!matched) {
            return this.replyJson(req, res, 400, { ok: false, error: `当前桌宠不含动作「${animId}」` });
          }
        }
        this.broadcast('command', { ...body, animId, action: 'play' });
        return this.replyJson(req, res, 200, { ok: true, action: 'play', animId });
      }

      if (action === 'check-balance') {
        const q = await this.pollQuota(true, { suppressHypeBroadcast: true });
        if (Array.isArray(this.lastRefilledPools) && this.lastRefilledPools.length > 0) {
          this.broadcast('command', { ...body, action: 'reset-hype', refilled: this.lastRefilledPools });
        } else {
          this.broadcast('command', { ...body, action: 'check-balance', quota: q });
        }
        return this.replyJson(req, res, 200, { ok: true, quota: q, refilled: this.lastRefilledPools || [] });
      }
      if (action === 'check-weather') {
        try {
          const w = await this.fetchWeather(body.city);
          this.broadcast('command', { ...body, action: 'check-weather', weather: w });
          return this.replyJson(req, res, 200, { ok: true, weather: w });
        } catch (err) {
          this.broadcast('command', { petId: body.petId, action: 'say', text: `查天气失败：${err.message}` });
          return this.replyJson(req, res, 500, { ok: false, error: err.message });
        }
      }

      this.broadcast('command', { ...body, action });
      return this.replyJson(req, res, 200, { ok: true, action });
    }

    if (p === '/api/weather' && method === 'GET') {
      try {
        const city = urlObj.searchParams.get('city');
        const data = await this.fetchWeather(city !== null ? city : undefined);
        return this.replyJson(req, res, 200, { ok: true, weather: data });
      } catch (err) {
        return this.replyJson(req, res, 500, { ok: false, error: err.message });
      }
    }

    if (p === '/api/desktop/start' && method === 'POST') {
      this.config.desktopVisible = true;
      this.saveConfig();
      return this.replyJson(req, res, 200, await this.startDesktop(true));
    }
    if (p === '/api/desktop/stop' && method === 'POST') {
      return this.replyJson(req, res, 200, await this.stopDesktop());
    }
    if (p === '/api/desktop/toggle-visible' && method === 'POST') {
      this.config.desktopVisible = !this.config.desktopVisible;
      this.saveConfig();
      if (this.config.desktopVisible && (!this.isDesktopRunning() || this.manualStopped)) {
        await this.startDesktop(true);
      }
      return this.replyJson(req, res, 200, { ok: true, visible: this.config.desktopVisible });
    }

    if (p === '/api/doctor/scan' && method === 'GET') {
      const report = await inspectSidecars({
        selfPid: process.pid,
        selfPort: this.port,
        cdpPort: this.embedState.cdpPort || 9339
      });
      return this.replyJson(req, res, report.ok ? 200 : 500, report);
    }

    if (p === '/api/doctor/restart' && method === 'POST') {
      const body = await readRequestBody(req);
      const result = await restartSidecar({
        pid: body.pid,
        selfPid: process.pid,
        cdpPort: this.embedState.cdpPort || 9339
      });
      const code = result.statusCode || (result.ok ? 200 : 500);
      if (result.ok && result.selfRestart) {
        this.replyJson(req, res, 200, result);
        setTimeout(() => { process.exit(1); }, 350);
        return;
      }
      return this.replyJson(req, res, code, result);
    }

    if (p === '/api/doctor/reload-iframes' && method === 'POST') {
      const body = await readRequestBody(req);
      const result = await reloadPluginIframes({
        cdpPort: this.embedState.cdpPort || 9339,
        pluginId: body.pluginId || ''
      });
      const code = result.statusCode || (result.ok ? 200 : 500);
      return this.replyJson(req, res, code, result);
    }

    this.replyJson(req, res, 404, { error: 'Not Found' });
  }

  start() {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        this.handleRequest(req, res).catch((err) => {
          if (!res.headersSent) {
            const status = (err && Number.isInteger(err.status)) ? err.status : 500;
            this.replyJson(req, res, status, { error: err instanceof Error ? err.message : String(err) });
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
        this.quotesTimer = setInterval(() => {
          const cq = this.customQuotesStore.checkChanged();
          if (cq.changed) this.broadcast('custom-quotes', cq.quotes);
        }, 30000);
        this.telemetryTimer.unref?.();
        this.quotaTimer.unref?.();
        this.quotesTimer.unref?.();

        if (process.env.AGY_PET_NO_DESKTOP !== '1') {
          if (this.config.autoLaunchDesktop) {
            setTimeout(() => void this.startDesktop(false), 700).unref?.();
          }
          this.mountGuardTimer = setInterval(() => {
            if (!this.manualStopped && this.config.autoLaunchDesktop && this.config.desktopVisible) {
              // Adaptive backoff: 60s when healthy with active SSE client(s), 8s when unmounted/disconnected
              if (this.embedState.mounted && this.sseClients.size > 0 && Date.now() - this.lastMountCheckAt < 60000) {
                return;
              }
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
    if (this.quotesTimer) clearInterval(this.quotesTimer);
    if (this.doneResetTimer) clearTimeout(this.doneResetTimer);
    if (this.tokenFlushTimer) clearTimeout(this.tokenFlushTimer);
    if (this.mountGuardTimer) clearInterval(this.mountGuardTimer);
    for (const job of this.packCacheJobs.values()) {
      job.cancelled = true;
      job.running = false;
    }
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
