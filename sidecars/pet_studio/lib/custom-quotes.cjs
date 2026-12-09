'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_ITEMS_PER_POOL = 80;
const MAX_LINE_LEN = 220;
const ALLOWED_KEY_RE = /^[a-zA-Z0-9_-]{1,48}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty']);

function cleanStringList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const s = item.replace(/\r\n/g, '\n').trim().slice(0, MAX_LINE_LEN);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= MAX_ITEMS_PER_POOL) break;
  }
  return out;
}

function normalizeCustomQuotes(raw) {
  const statesMap = Object.create(null);
  const result = { states: {}, ambient: [] };
  if (!raw || typeof raw !== 'object') return result;

  const mergeStates = (src) => {
    if (!src || typeof src !== 'object') return;
    for (const [k, v] of Object.entries(src)) {
      if (!ALLOWED_KEY_RE.test(k) || FORBIDDEN_KEYS.has(k)) continue;
      const cleaned = cleanStringList(v);
      if (!cleaned.length) continue;
      const existing = Array.isArray(statesMap[k]) ? statesMap[k] : [];
      const merged = cleanStringList([...existing, ...cleaned]);
      if (merged.length) statesMap[k] = merged;
    }
  };

  mergeStates(raw.states);
  if (raw.languages && raw.languages.zh) {
    mergeStates(raw.languages.zh.states);
    if (Array.isArray(raw.languages.zh.ambient)) {
      result.ambient = cleanStringList([...result.ambient, ...raw.languages.zh.ambient]);
    }
  }
  if (Array.isArray(raw.ambient)) {
    result.ambient = cleanStringList([...result.ambient, ...raw.ambient]);
  }
  for (const [k, v] of Object.entries(statesMap)) {
    result.states[k] = v;
  }
  return result;
}

class CustomQuotesStore {
  constructor(dataDir) {
    this.filePath = path.join(dataDir, 'custom-quotes.json');
    this.mtimeMs = 0;
    this.hadFile = false;
    this.cached = { states: {}, ambient: [] };
  }

  _sync() {
    try {
      if (!fs.existsSync(this.filePath)) {
        const changed = this.hadFile || this.mtimeMs !== 0;
        this.hadFile = false;
        this.mtimeMs = 0;
        this.cached = { states: {}, ambient: [] };
        return { quotes: this.cached, changed };
      }
      const st = fs.statSync(this.filePath);
      if (!st.isFile() || st.size > 512 * 1024) return { quotes: this.cached, changed: false };
      if (this.hadFile && st.mtimeMs === this.mtimeMs) return { quotes: this.cached, changed: false };
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      this.cached = normalizeCustomQuotes(parsed);
      this.mtimeMs = st.mtimeMs;
      this.hadFile = true;
      return { quotes: this.cached, changed: true };
    } catch {
      return { quotes: this.cached, changed: false };
    }
  }

  load() {
    return this._sync().quotes;
  }

  checkChanged() {
    return this._sync();
  }

  getInfo() {
    const quotes = this.load();
    return {
      path: this.filePath,
      exists: fs.existsSync(this.filePath),
      quotes
    };
  }
}

module.exports = {
  cleanStringList,
  normalizeCustomQuotes,
  CustomQuotesStore
};
