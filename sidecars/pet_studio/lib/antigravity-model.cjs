'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CONV_ID_RE = /^[a-fA-F0-9-]{8,64}$/;
const CONV_ROOT = path.join(os.homedir(), '.gemini', 'antigravity', 'conversations');
const MODEL_CACHE = new Map(); // cid -> { stamp, info }
const MAX_MODEL_CACHE = 12;

let cachedSqlite;
function getSqlite() {
  if (cachedSqlite === undefined) {
    try {
      cachedSqlite = require('node:sqlite');
    } catch {
      cachedSqlite = null;
    }
  }
  return cachedSqlite;
}

function fileStamp(filePath) {
  try {
    const st = fs.statSync(filePath);
    return `${st.size}:${st.mtimeMs}`;
  } catch {
    return '';
  }
}

function dbStamp(dbPath) {
  const main = fileStamp(dbPath);
  return main ? `${main}|${fileStamp(`${dbPath}-wal`)}` : '';
}

function readVarint(buf, pos) {
  let val = 0n;
  let shift = 0n;
  while (pos < buf.length) {
    const b = buf[pos++];
    val |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [val, pos];
    shift += 7n;
    if (shift > 64n) return null;
  }
  return null;
}

function parseProtoFields(buf) {
  const fields = [];
  let pos = 0;
  while (pos < buf.length) {
    const t = readVarint(buf, pos);
    if (!t) return null;
    const [tag, p1] = t;
    pos = p1;
    const f = Number(tag >> 3n);
    const w = Number(tag & 7n);
    if (f <= 0 || f > 10000) return null;
    if (w === 0) {
      const v = readVarint(buf, pos);
      if (!v) return null;
      pos = v[1];
      fields.push({ f, w, v: Number(v[0]) });
    } else if (w === 1) {
      if (pos + 8 > buf.length) return null;
      pos += 8;
    } else if (w === 2) {
      const l = readVarint(buf, pos);
      if (!l) return null;
      const len = Number(l[0]);
      pos = l[1];
      if (len < 0 || pos + len > buf.length) return null;
      fields.push({ f, w, b: buf.subarray(pos, pos + len) });
      pos += len;
    } else if (w === 5) {
      if (pos + 4 > buf.length) return null;
      pos += 4;
    } else {
      return null;
    }
  }
  return fields;
}

function extractModelFromGenMetadata(rawData) {
  if (!rawData || rawData.length === 0) return null;
  const buf = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData);
  const top = parseProtoFields(buf);
  if (!top) return null;

  for (const item of top) {
    if (item.f !== 1 || item.w !== 2) continue;
    const inner = parseProtoFields(item.b);
    if (!inner) continue;

    let realModel = '';
    let displayModel = '';
    let modelEnum = '';
    let contextUsed = 0;
    let contextWindow = 0;

    for (const sub of inner) {
      if (sub.f === 19 && sub.w === 2) {
        realModel = sub.b.toString('utf8').trim().slice(0, 96);
      } else if (sub.f === 21 && sub.w === 2) {
        displayModel = sub.b.toString('utf8').trim().slice(0, 96);
      } else if (sub.f === 20 && sub.w === 2) {
        const kv = parseProtoFields(sub.b);
        if (kv) {
          const k = kv.find((x) => x.f === 1 && x.w === 2)?.b.toString('utf8');
          const v = kv.find((x) => x.f === 2 && x.w === 2)?.b.toString('utf8');
          if (k === 'model_enum' && v) modelEnum = v.trim().slice(0, 64);
        }
      } else if (sub.f === 9 && sub.w === 2) {
        const ctxOuter = parseProtoFields(sub.b);
        const ctxInnerField = ctxOuter?.find((x) => x.f === 10 && x.w === 2);
        const ctxInner = ctxInnerField ? parseProtoFields(ctxInnerField.b) : null;
        if (ctxInner) {
          const u = ctxInner.find((x) => x.f === 1 && x.w === 0)?.v || 0;
          const cap = ctxInner.find((x) => x.f === 4 && x.w === 0)?.v || 0;
          if (u > 0) contextUsed = u;
          if (cap > 0) contextWindow = cap;
        }
      }
    }

    if (realModel || displayModel || modelEnum) {
      const shortEnum = modelEnum.replace(/^MODEL_PLACEHOLDER_/i, '').replace(/^MODEL_/i, '');
      return {
        realModel,
        displayModel,
        modelEnum,
        shortEnum,
        contextUsed,
        contextWindow
      };
    }
  }
  return null;
}

function readConversationRealModel(conversationId, convRoot = CONV_ROOT) {
  const cid = String(conversationId || '').trim();
  if (!CONV_ID_RE.test(cid)) return null;

  const dbPath = path.join(convRoot, `${cid}.db`);
  const stamp = dbStamp(dbPath);
  if (!stamp) return null;

  const cached = MODEL_CACHE.get(cid);
  if (cached && cached.stamp === stamp) {
    MODEL_CACHE.delete(cid);
    MODEL_CACHE.set(cid, cached);
    return cached.info;
  }

  const sqlite = getSqlite();
  if (!sqlite || typeof sqlite.DatabaseSync !== 'function') return null;

  let db = null;
  try {
    db = new sqlite.DatabaseSync(dbPath, { readOnly: true });
    try { db.exec('PRAGMA busy_timeout = 250'); } catch {}
    const rows = db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx DESC LIMIT 8').all();
    let info = null;
    for (const row of rows) {
      const parsed = extractModelFromGenMetadata(row.data);
      if (parsed) {
        info = { ...parsed, genIdx: Number(row.idx) || 0, conversationId: cid };
        break;
      }
    }
    MODEL_CACHE.delete(cid);
    MODEL_CACHE.set(cid, { stamp, info });
    while (MODEL_CACHE.size > MAX_MODEL_CACHE) {
      MODEL_CACHE.delete(MODEL_CACHE.keys().next().value);
    }
    return info;
  } catch {
    return null;
  } finally {
    if (db) {
      try { db.close(); } catch {}
    }
  }
}

module.exports = {
  extractModelFromGenMetadata,
  readConversationRealModel
};
