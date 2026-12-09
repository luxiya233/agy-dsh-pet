'use strict';

const http = require('node:http');
const https = require('node:https');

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

async function fetchWeatherData(targetCity, httpGetBuffer) {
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
  return {
    city,
    temp: cur.temperature_2m,
    feelsLike: cur.apparent_temperature,
    humidity: cur.relative_humidity_2m,
    windSpeed: cur.wind_speed_10m,
    weatherText: mapped.text,
    icon: mapped.icon,
    fetchedAt: Date.now()
  };
}

module.exports = {
  callLanguageServerRpc,
  parseQuotaGroups,
  mapWeatherCode,
  fetchWeatherData
};
