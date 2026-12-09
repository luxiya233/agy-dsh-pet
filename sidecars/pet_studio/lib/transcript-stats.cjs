'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const CONV_ID_RE = /^[a-fA-F0-9-]{8,64}$/, BRAIN_ROOT = path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
const TRANSCRIPT_AGG_CACHE = new Map(), MAX_TRANSCRIPT_CACHE = 8;

function defaultResolveSafeCachePath(baseDir, relSegments) {
  const root = path.resolve(baseDir), resolved = path.resolve(root, ...relSegments);
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  if (resolved !== root && !resolved.startsWith(prefix)) throw new Error('Path traversal blocked');
  return resolved;
}

function parsePlannerLine(rawLine) {
  const line = String(rawLine || '').trim();
  if (!line || !line.includes('PLANNER_RESPONSE')) return null;
  try {
    const obj = JSON.parse(line);
    if (!obj || obj.type !== 'PLANNER_RESPONSE') return null;
    const outTok = Number(obj.output_tokens) || 0, inTok = Number(obj.input_tokens) || 0, cacheTok = Number(obj.cache_read_tokens) || 0;
    const totalIn = inTok + cacheTok;
    if (outTok <= 0 && totalIn <= 0) return null;
    const createdAtMs = obj.created_at ? Date.parse(obj.created_at) : 0;
    return {
      stepIndex: Number(obj.step_index) || 0, outputTokens: outTok, inputTokens: inTok, cacheReadTokens: cacheTok, totalInputTokens: totalIn,
      stepCacheHitPct: totalIn > 0 ? Math.round((cacheTok / totalIn) * 1000) / 10 : null,
      model: String(obj.model || '').slice(0, 64), createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : 0
    };
  } catch { return null; }
}

function buildTranscriptStatsSnapshot(rec, transientEntry) {
  const latest = transientEntry || (rec && rec.latest);
  if (!rec || !latest) return null;
  const calls = rec.calls + (transientEntry ? 1 : 0), sumIn = rec.sumIn + (transientEntry ? transientEntry.inputTokens : 0);
  const sumCache = rec.sumCache + (transientEntry ? transientEntry.cacheReadTokens : 0), sumOut = rec.sumOut + (transientEntry ? transientEntry.outputTokens : 0);
  const sessionTotalIn = sumIn + sumCache;
  const sessionCacheHitPct = sessionTotalIn > 0 ? Math.round((sumCache / sessionTotalIn) * 1000) / 10 : null;
  return {
    ...latest, cacheHitPct: sessionCacheHitPct, sessionCalls: calls, sessionInputTokens: sumIn,
    sessionCacheReadTokens: sumCache, sessionTotalInputTokens: sessionTotalIn, sessionOutputTokens: sumOut,
    sessionCacheHitPct, mtimeMs: rec.mtimeMs
  };
}

function readTranscriptTokenStats(conversationId, resolveSafeCachePath = defaultResolveSafeCachePath) {
  const cid = String(conversationId || '').trim();
  if (!CONV_ID_RE.test(cid)) return null;
  const resolver = typeof resolveSafeCachePath === 'function' ? resolveSafeCachePath : defaultResolveSafeCachePath;
  let logPath, fd = null;
  try { logPath = resolver(BRAIN_ROOT, [cid, '.system_generated', 'logs', 'transcript.jsonl']); } catch { return null; }
  try {
    const st = fs.statSync(logPath);
    if (!st.isFile() || st.size <= 0) return null;
    const curIno = Number(st.ino) || 0;
    let rec = TRANSCRIPT_AGG_CACHE.get(cid);
    if (rec && rec.ino === curIno && rec.offset === st.size && rec.mtimeMs === st.mtimeMs) {
      TRANSCRIPT_AGG_CACHE.delete(cid); TRANSCRIPT_AGG_CACHE.set(cid, rec);
      return buildTranscriptStatsSnapshot(rec, null);
    }
    if (!rec || rec.ino !== curIno || st.size < rec.offset) rec = { ino: curIno, offset: 0, mtimeMs: 0, calls: 0, sumIn: 0, sumCache: 0, sumOut: 0, latest: null };
    const deltaLen = st.size - rec.offset;
    let transientEntry = null;
    if (deltaLen > 0) {
      const readBuf = Buffer.alloc(Math.min(256 * 1024, deltaLen));
      fd = fs.openSync(logPath, 'r');
      let pos = rec.offset, lineBufs = [], lineBytes = 0;
      const commitLine = (lineStr, byteLen) => {
        const p = parsePlannerLine(lineStr);
        if (p) { rec.calls += 1; rec.sumIn += p.inputTokens; rec.sumCache += p.cacheReadTokens; rec.sumOut += p.outputTokens; rec.latest = p; }
        rec.offset += byteLen;
      };
      while (pos < st.size) {
        const n = fs.readSync(fd, readBuf, 0, Math.min(readBuf.length, st.size - pos), pos);
        if (n <= 0) break;
        pos += n;
        let sliceStart = 0;
        for (let i = 0; i < n; i++) {
          if (readBuf[i] === 0x0a) {
            const seg = readBuf.subarray(sliceStart, i + 1);
            const fullBuf = lineBufs.length > 0 ? (lineBufs.push(Buffer.from(seg)), Buffer.concat(lineBufs)) : seg;
            if (lineBufs.length > 0) { lineBufs = []; lineBytes = 0; }
            commitLine(fullBuf.toString('utf8'), fullBuf.length);
            sliceStart = i + 1;
          }
        }
        if (sliceStart < n) { const rem = Buffer.from(readBuf.subarray(sliceStart, n)); lineBufs.push(rem); lineBytes += rem.length; }
      }
      if (lineBytes > 0 && lineBytes <= 2 * 1024 * 1024) transientEntry = parsePlannerLine(Buffer.concat(lineBufs).toString('utf8'));
    }
    rec.mtimeMs = st.mtimeMs || 0;
    TRANSCRIPT_AGG_CACHE.delete(cid); TRANSCRIPT_AGG_CACHE.set(cid, rec);
    while (TRANSCRIPT_AGG_CACHE.size > MAX_TRANSCRIPT_CACHE) TRANSCRIPT_AGG_CACHE.delete(TRANSCRIPT_AGG_CACHE.keys().next().value);
    return buildTranscriptStatsSnapshot(rec, transientEntry);
  } catch { return null; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch {} } }
}

function createEmptyTokenSpeed(conversationId = '', now = 0) {
  const ts = Number(now) || 0;
  return {
    streaming: false, exact: false, tps: 0, avgTps: 0, avgSamples: 0, lastTps: 0, prevTps: 0,
    outputTokens: 0, inputTokens: 0, cacheReadTokens: 0, totalInputTokens: 0,
    cacheHitPct: null, stepCacheHitPct: null, sessionCalls: 0, sessionInputTokens: 0, sessionCacheReadTokens: 0,
    sessionTotalInputTokens: 0, sessionOutputTokens: 0, sessionCacheHitPct: null, elapsedSec: 0, model: '',
    stepIndex: -1, conversationId: String(conversationId || '').trim(), startedAt: ts, updatedAt: ts
  };
}

function computeTrackSpeedSummary(track) {
  if (!track) return null;
  const elapsed = Number(track.speedElapsedSec) || 0, outTok = Number(track.speedOutputTokens) || 0;
  return {
    avgTps: elapsed > 0 ? Math.round((outTok / elapsed) * 10) / 10 : 0,
    avgSamples: Number(track.speedSamples) || 0,
    lastTps: Number(track.lastCompletedTps) || 0,
    prevTps: Number(track.prevCompletedTps) || 0
  };
}

function statsFields(s) {
  return {
    inputTokens: s.inputTokens, cacheReadTokens: s.cacheReadTokens, totalInputTokens: s.totalInputTokens,
    cacheHitPct: s.sessionCacheHitPct, stepCacheHitPct: s.stepCacheHitPct, sessionCalls: s.sessionCalls,
    sessionInputTokens: s.sessionInputTokens, sessionCacheReadTokens: s.sessionCacheReadTokens,
    sessionTotalInputTokens: s.sessionTotalInputTokens, sessionOutputTokens: s.sessionOutputTokens,
    sessionCacheHitPct: s.sessionCacheHitPct, stepIndex: s.stepIndex
  };
}

class TokenSpeedTracker {
  constructor({ resolveSafeCachePath, maxTracks = 16 } = {}) {
    this.resolveSafeCachePath = typeof resolveSafeCachePath === 'function' ? resolveSafeCachePath : defaultResolveSafeCachePath;
    this.maxTracks = Math.max(1, Number(maxTracks) || 16);
    this.tracks = new Map();
  }
  _touchTrack(cid, track) {
    this.tracks.delete(cid); this.tracks.set(cid, track);
    while (this.tracks.size > this.maxTracks) this.tracks.delete(this.tracks.keys().next().value);
    return track;
  }
  getConversationSpeedSummary(conversationId) {
    const cid = String(conversationId || '').trim();
    return cid ? computeTrackSpeedSummary(this.tracks.get(cid)) : null;
  }
  buildStreaming(prevTokenSpeed, conversationId, now, modelName = '') {
    const cid = String(conversationId || '').trim();
    const prev = prevTokenSpeed && typeof prevTokenSpeed === 'object' ? prevTokenSpeed : {};
    const summary = cid ? this.getConversationSpeedSummary(cid) : null;
    if (cid && prev.conversationId === cid) {
      const useSummary = Boolean(summary && summary.avgSamples > 0);
      return {
        ...prev,
        avgTps: useSummary ? summary.avgTps : (Number.isFinite(prev.avgTps) ? prev.avgTps : 0),
        avgSamples: useSummary ? summary.avgSamples : (Number.isFinite(prev.avgSamples) ? prev.avgSamples : 0),
        lastTps: useSummary ? summary.lastTps : (Number.isFinite(prev.lastTps) ? prev.lastTps : 0),
        prevTps: useSummary ? summary.prevTps : (Number.isFinite(prev.prevTps) ? prev.prevTps : 0),
        streaming: true, startedAt: now, model: modelName || prev.model || '', updatedAt: now
      };
    }
    const hist = CONV_ID_RE.test(cid) ? readTranscriptTokenStats(cid, this.resolveSafeCachePath) : null;
    const base = { ...createEmptyTokenSpeed(cid, now), ...(summary || {}) };
    return hist
      ? { ...base, streaming: true, ...statsFields(hist), model: modelName || hist.model || '' }
      : { ...base, streaming: true, model: modelName || '' };
  }
  beginTracking(conversationId, now, fromHook = false) {
    const cid = String(conversationId || '').trim();
    if (!cid) return null;
    const baseline = CONV_ID_RE.test(cid) ? readTranscriptTokenStats(cid, this.resolveSafeCachePath) : null;
    const baseStep = baseline ? baseline.stepIndex : -1;
    let track = this.tracks.get(cid);
    if (!track) {
      track = {
        conversationId: cid, hookStartMs: fromHook ? now : 0, pollStartMs: fromHook ? 0 : now,
        baselineStepIndex: baseStep, lastStepIndex: baseStep, lastStepSeenMs: now,
        speedOutputTokens: 0, speedElapsedSec: 0, speedSamples: 0, lastCompletedTps: 0, prevCompletedTps: 0
      };
    } else {
      if (fromHook) track.hookStartMs = now; else track.pollStartMs = now;
      if (baseStep >= 0) { track.baselineStepIndex = Math.max(track.baselineStepIndex, baseStep); track.lastStepIndex = Math.max(track.lastStepIndex, baseStep); }
      track.lastStepSeenMs = now;
    }
    return this._touchTrack(cid, track);
  }
  updateFromTranscript(prevTokenSpeed, conversationId, now, opts = {}) {
    const cid = String(conversationId || '').trim();
    if (!CONV_ID_RE.test(cid)) return { updated: false, tokenSpeed: prevTokenSpeed };
    const stats = readTranscriptTokenStats(cid, this.resolveSafeCachePath);
    if (!stats || (stats.outputTokens <= 0 && stats.totalInputTokens <= 0)) return { updated: false, tokenSpeed: prevTokenSpeed };
    const track = this.tracks.get(cid) || null, baselineStep = track ? track.baselineStepIndex : -1;
    const prevTs = prevTokenSpeed && typeof prevTokenSpeed === 'object' ? prevTokenSpeed : {}, isSameConv = prevTs.conversationId === cid;
    if (baselineStep >= 0 && stats.stepIndex <= baselineStep) return { updated: false, tokenSpeed: prevTokenSpeed };
    if (baselineStep < 0 && ((!stats.mtimeMs || now - stats.mtimeMs > 15000) || (isSameConv && stats.stepIndex <= prevTs.stepIndex))) return { updated: false, tokenSpeed: prevTokenSpeed };
    const inWin = (t) => t > 0 && now - t >= 400 && now - t <= 300000;
    let startMs = 0, exactSource = false;
    if (track && inWin(track.hookStartMs)) { startMs = track.hookStartMs; exactSource = true; }
    else if (track && inWin(track.lastStepSeenMs)) startMs = track.lastStepSeenMs;
    else if (track && inWin(track.pollStartMs)) startMs = track.pollStartMs;
    else if (inWin(stats.createdAtMs)) startMs = stats.createdAtMs;
    const rawElapsedSec = startMs > 0 ? (now - startMs) / 1000 : 0, validElapsed = rawElapsedSec >= 0.45 && rawElapsedSec <= 300;
    const elapsedSec = validElapsed ? Math.round(rawElapsedSec * 10) / 10 : 0, rawTps = validElapsed ? stats.outputTokens / rawElapsedSec : 0;
    const validSpeed = validElapsed && rawTps > 0 && rawTps <= 600;
    const tps = validSpeed ? Math.round(rawTps * 10) / 10 : (isSameConv ? (prevTs.tps || 0) : 0);
    const activeTrack = track || {
      conversationId: cid, hookStartMs: 0, pollStartMs: 0,
      baselineStepIndex: stats.stepIndex, lastStepIndex: stats.stepIndex, lastStepSeenMs: now,
      speedOutputTokens: 0, speedElapsedSec: 0, speedSamples: 0, lastCompletedTps: 0, prevCompletedTps: 0
    };
    if (track) {
      activeTrack.baselineStepIndex = Math.max(activeTrack.baselineStepIndex, stats.stepIndex);
      activeTrack.lastStepIndex = stats.stepIndex; activeTrack.lastStepSeenMs = now;
      if (opts.fromHook) activeTrack.hookStartMs = 0;
    }
    if (validSpeed) {
      activeTrack.speedOutputTokens = (Number(activeTrack.speedOutputTokens) || 0) + stats.outputTokens;
      activeTrack.speedElapsedSec = (Number(activeTrack.speedElapsedSec) || 0) + rawElapsedSec;
      activeTrack.speedSamples = (Number(activeTrack.speedSamples) || 0) + 1;
      if (activeTrack.lastCompletedTps > 0) activeTrack.prevCompletedTps = activeTrack.lastCompletedTps;
      activeTrack.lastCompletedTps = tps;
    }
    this._touchTrack(cid, activeTrack);
    const summary = computeTrackSpeedSummary(activeTrack);
    return {
      updated: true,
      tokenSpeed: {
        ...createEmptyTokenSpeed(cid, now), ...statsFields(stats), ...summary,
        streaming: Boolean(opts.streaming), exact: Boolean(exactSource && validSpeed),
        tps, outputTokens: stats.outputTokens, elapsedSec,
        model: stats.model || (isSameConv ? prevTs.model : '') || '',
        startedAt: startMs || (isSameConv ? prevTs.startedAt : 0) || 0, updatedAt: now
      }
    };
  }
}

module.exports = { CONV_ID_RE, parsePlannerLine, readTranscriptTokenStats, createEmptyTokenSpeed, TokenSpeedTracker };
