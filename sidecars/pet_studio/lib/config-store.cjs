'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_CONFIG = {
  version: 1,
  autoLaunchDesktop: true,
  desktopVisible: true,
  showTokenSpeed: true,
  sfxEnabled: true,
  quietBubbles: true,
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
      name: '墨璃',
      pack: 'gemini',
      size: 220,
      enabled: true,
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
  ]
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
    try {
      fs.copyFileSync(tmp, filePath);
    } finally {
      try { fs.rmSync(tmp, { force: true }); } catch {}
    }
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
    name: String(p.name || (pack === 'gemini' ? '墨璃' : pack)).trim().slice(0, 32) || '墨璃',
    pack,
    size: Math.round(clamp(p.size, 110, 480, def.size)),
    enabled: p.enabled !== false,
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

  return {
    version: 1,
    autoLaunchDesktop: src.autoLaunchDesktop !== false,
    desktopVisible: src.desktopVisible !== false,
    showTokenSpeed: src.showTokenSpeed !== false,
    sfxEnabled: src.sfxEnabled !== false,
    quietBubbles: src.quietBubbles !== false,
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
    pets
  };
}

module.exports = {
  DEFAULT_CONFIG, ensureDir, randomSuffix, writeBufferAtomic, writeJsonAtomic,
  readJsonSafe, clamp, normalizePet, normalizeConfig
};
