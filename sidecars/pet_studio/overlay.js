(() => {
  'use strict';

  const STAGE_ID = 'agy-dsh-pet-stage';
  const STYLE_ID = 'agy-dsh-pet-style';
  const MENU_ID = 'agy-dsh-pet-ctxmenu';
  const TPS_BADGE_ID = 'agy-pet-tps-badge';

  // Clean up any previous hot-reloaded instance first
  if (typeof window.__AGY_DSH_PET_UNMOUNT__ === 'function') {
    try { window.__AGY_DSH_PET_UNMOUNT__(); } catch {}
  }

  const boot = window.__AGY_DSH_PET_BOOT__ || {};
  const SERVER_URL = String(boot.serverUrl || '').replace(/\/+$/, '');
  const API_TOKEN = String(boot.token || '');
  const BUILD_ID = String(boot.buildId || '1');
  if (!SERVER_URL || !document.body) return;

  const MAX_SHEET_CACHE = 14;
  const MAX_SHEET_CONCURRENCY = 3;
  const CLEAN_KEY_PACKS = new Set(['dsh', 'dsh1']);
  function despillCanvasFrame(ctx, w, h) {
    if (!ctx || w <= 0 || h <= 0) return;
    let imgData;
    try { imgData = ctx.getImageData(0, 0, w, h); } catch { return; }
    const d = imgData.data;
    const rowStride = w * 4;
    let dirty = false;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a === 0) continue;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const maxRb = r > b ? r : b;
      const spill = g - maxRb;
      if (a >= 225) {
        if (spill <= 12) continue;
        // Only despill literal 1px outer silhouette border touching transparent background (protects interior green props)
        const touchesBg =
          (i >= 4 && d[i - 1] < 80) ||
          (i + 7 < d.length && d[i + 7] < 80) ||
          (i >= rowStride && d[i - rowStride + 3] < 80) ||
          (i + rowStride + 3 < d.length && d[i + rowStride + 3] < 80);
        if (touchesBg) {
          d[i + 1] = maxRb;
          dirty = true;
        }
        continue;
      }
      const spillAvg = g - (r + b) * 0.5;
      if (a < 55 && (spill > 5 || (b >= r && spillAvg > 5))) {
        d[i + 3] = 0;
        dirty = true;
        continue;
      }
      if (spill <= 11 && spillAvg <= 4) continue;
      let rNew = r;
      let gNew = g;
      let bNew = b;
      let aNew = a;
      let changed = false;
      if (a < 115 && (spill > 15 || (g >= 145 && b >= r && spillAvg > 8))) {
        const w1 = a <= 80 ? 1 : (115 - a) / 35;
        const eff = spill > spillAvg * 0.9 ? spill : spillAvg * 0.9;
        gNew = g - (spill > 0 ? spill : spillAvg) * w1;
        aNew = a - (eff - 11) * 4.2 * w1;
        changed = true;
      } else if (a >= 115 && g >= 148 && r >= 110 && b >= r + 6 && spillAvg > 4) {
        const w2 = a <= 170 ? 1 : (225 - a) / 55;
        gNew = g - spillAvg * w2;
        aNew = a * (1 - 0.88 * w2);
        rNew = r + 65 * w2;
        gNew = gNew + 55 * w2;
        bNew = b + 65 * w2;
        changed = true;
      } else if (a >= 115 && g >= 140 && spill > 11) {
        const w3 = a <= 170 ? 1 : (225 - a) / 55;
        gNew = g - spill * w3;
        changed = true;
      }
      if (aNew < 34 && (spill > 6 || (b >= r && spillAvg > 5))) {
        aNew = 0;
        changed = true;
      }
      if (changed) {
        d[i] = rNew < 0 ? 0 : (rNew > 255 ? 255 : (rNew + 0.5) | 0);
        d[i + 1] = gNew < 0 ? 0 : (gNew > 255 ? 255 : (gNew + 0.5) | 0);
        d[i + 2] = bNew < 0 ? 0 : (bNew > 255 ? 255 : (bNew + 0.5) | 0);
        d[i + 3] = aNew < 0 ? 0 : (aNew > 255 ? 255 : (aNew + 0.5) | 0);
        dirty = true;
      }
    }
    if (dirty) ctx.putImageData(imgData, 0, 0);
  }
  const petMods = window.__AGY_PET_MODS__ || {};
  const {
    WHISPER_LINES,
    SLEEP_START_LINES,
    SLEEP_TALK_LINES,
    SLEEP_END_LINES,
    CLICK_LINES,
    PET_HEAD_LINES,
    PET_SHY_LINES,
    PEEK_ENTER_LINES,
    PEEK_EXIT_LINES,
    HOOK_ERROR_LINES,
    HOOK_SESSION_LINES,
    POUT_LINES,
    BUSY_POKE_LINES,
    SLEEP_MUMBLE_WAKE_LINES,
    RESET_HYPE_LINES,
    REWARD_EAT_TOKENS_LINES,
    REWARD_SPIN_LINES,
    REWARD_PROUD_LINES
  } = petMods.LINES || {};
  const formatPersonaLine = typeof petMods.formatPersonaLine === 'function' ? petMods.formatPersonaLine : (t) => t;
  const getOnlineLine = typeof petMods.getOnlineLine === 'function' ? petMods.getOnlineLine : (_p, n) => `${n || '桌宠'} 上线啦！`;

  // ---- Inject isolated styles ----
  const styleEl = document.createElement('style');
  styleEl.id = STYLE_ID;
  styleEl.textContent = typeof petMods.buildOverlayCss === 'function'
    ? petMods.buildOverlayCss({ STAGE_ID, MENU_ID, TPS_BADGE_ID })
    : '';
  document.head.appendChild(styleEl);

  const stageEl = document.createElement('div');
  stageEl.id = STAGE_ID;
  document.body.appendChild(stageEl);

  // ---- Shared state ----
  let alive = true;
  let config = null;
  let telemetry = null;
  let customQuotes = { states: {}, ambient: [] };
  let eventSource = null;
  let reconnectTimer = null;
  let rafId = 0;
  let lastTs = performance.now();
  let menuEl = null;
  let draggingActor = null;
  let suppressClickUntil = 0;
  let lastHoverCheckAt = 0;
  let lastMouseMoveAt = 0;
  let lastMousePosX = -1;
  let lastMousePosY = -1;
  const mountedAt = Date.now();

  const sfxPlayer = typeof petMods.createSfxPlayer === 'function'
    ? petMods.createSfxPlayer(() => config?.sfxEnabled !== false, () => 0.75)
    : { play: () => {}, unlock: () => {}, destroy: () => {} };

  function pickQuote(stateKey, fallbackArr) {
    const customList = customQuotes && customQuotes.states && Array.isArray(customQuotes.states[stateKey])
      ? customQuotes.states[stateKey]
      : [];
    if (!customList.length) return pick(fallbackArr);
    const merged = [...new Set([...customList, ...(Array.isArray(fallbackArr) ? fallbackArr : [])])];
    return pick(merged);
  }

  function pickContextualWhisper() {
    const extraAmbient = customQuotes && Array.isArray(customQuotes.ambient) ? customQuotes.ambient : [];
    const customWhispers = customQuotes && customQuotes.states && Array.isArray(customQuotes.states.whisper)
      ? customQuotes.states.whisper
      : [];
    const pool = [...(WHISPER_LINES || []), ...extraAmbient, ...customWhispers];
    const now = Date.now();
    const h = new Date().getHours();
    if (h >= 6 && h < 11) pool.push('早安铲屎官，咖啡泡好了没有？');
    else if (h >= 11 && h < 14) pool.push('嗯哼…中午到底吃什么好呢？');
    else if (h >= 14 && h < 17) pool.push('下午茶时间到啦，别光顾着敲键盘~');
    else if (h >= 17 && h < 20) pool.push('快到饭点啦，今晚打算吃点啥？');
    else if (h >= 20 && h < 23) pool.push('晚上写代码记得留点眼力，别太拼啦~');
    else pool.push('都这么晚了还不睡，小心明天变熊猫眼！');

    const idleSince = lastMouseMoveAt || mountedAt;
    if (lastMouseMoveAt > 0 && now - lastMouseMoveAt < 3500) {
      pool.push('鼠标晃来晃去的，是想戳我玩吗？');
    } else if (now - idleSince >= 30000) {
      pool.push('怎么半天没动静啦，是在思考大招还是在发呆？');
    }
    return pick(pool);
  }

  const packCache = new Map();
  const packInFlight = new Map();
  const sheetCache = new Map();
  const sheetInFlight = new Map();
  const actors = new Map(); // petId -> Actor

  function pick(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function isAnimAllowedForHour(animId, hour) {
    const id = String(animId || '');
    if (/吃早餐|晨间刷牙|早安/.test(id)) return hour >= 5 && hour < 11;
    if (/吃午餐|发呆碎碎念/.test(id)) return hour >= 11 && hour < 14;
    if (/吃晚餐/.test(id)) return hour >= 17 && hour < 22;
    if (/熬夜刷手机/.test(id)) return hour >= 22 || hour < 5;
    return true;
  }

  function pickTimed(pool) {
    if (!Array.isArray(pool) || pool.length === 0) return null;
    const h = new Date().getHours();
    const filtered = pool.filter((id) => isAnimAllowedForHour(id, h));
    return pick(filtered.length > 0 ? filtered : pool);
  }

  function apiPost(endpoint, payload = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (API_TOKEN) headers['X-Sidecar-Token'] = API_TOKEN;
    return fetch(`${SERVER_URL}${endpoint}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    }).then((r) => r.json()).catch(() => ({ ok: false }));
  }

  function apiGet(endpoint) {
    const headers = {};
    if (API_TOKEN) headers['X-Sidecar-Token'] = API_TOKEN;
    return fetch(`${SERVER_URL}${endpoint}`, { headers }).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    });
  }

  function fetchPack(packId) {
    if (packCache.has(packId)) return Promise.resolve(packCache.get(packId));
    if (packInFlight.has(packId)) return packInFlight.get(packId);
    const p = apiGet(`/api/pack/${encodeURIComponent(packId)}`)
      .then((j) => {
        packInFlight.delete(packId);
        if (j && j.ok && j.pack) {
          packCache.set(packId, j.pack);
          return j.pack;
        }
        throw new Error('Pack load failed');
      })
      .catch((err) => {
        packInFlight.delete(packId);
        throw err;
      });
    packInFlight.set(packId, p);
    return p;
  }

  let sheetActiveLoads = 0;
  const sheetLoadQueue = [];

  function drainSheetQueue() {
    while (sheetActiveLoads < MAX_SHEET_CONCURRENCY && sheetLoadQueue.length > 0) {
      const item = sheetLoadQueue.shift();
      if (typeof item.isStale === 'function' && item.isStale()) {
        item.reject(new Error('Stale sheet load'));
        continue;
      }
      sheetActiveLoads += 1;
      Promise.resolve().then(item.task).then(item.resolve, item.reject).finally(() => {
        sheetActiveLoads -= 1;
        drainSheetQueue();
      });
    }
  }

  function runSheetTask(task, isStale) {
    return new Promise((resolve, reject) => {
      sheetLoadQueue.push({ task, isStale, resolve, reject });
      drainSheetQueue();
    });
  }

  function loadSheet(packId, webpRel, isStale) {
    const url = `${SERVER_URL}/assets/pet/${encodeURIComponent(packId)}/${webpRel.split('/').map(encodeURIComponent).join('/')}`;
    if (sheetCache.has(url)) {
      const img = sheetCache.get(url);
      sheetCache.delete(url);
      sheetCache.set(url, img);
      return Promise.resolve(img);
    }
    const staleFn = typeof isStale === 'function' ? isStale : () => false;
    if (sheetInFlight.has(url)) {
      const entry = sheetInFlight.get(url);
      entry.staleChecks.push(staleFn);
      return entry.prom;
    }
    const staleChecks = [staleFn];
    const prom = runSheetTask(() =>
      fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.blob();
        })
        .then((blob) => new Promise((resolve, reject) => {
          const blobUrl = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            URL.revokeObjectURL(blobUrl);
            resolve(img);
          };
          img.onerror = () => {
            URL.revokeObjectURL(blobUrl);
            reject(new Error('Blob image decode failed'));
          };
          img.src = blobUrl;
        })),
      () => staleChecks.every((fn) => fn())
    ).then(
      (img) => {
        sheetInFlight.delete(url);
        sheetCache.set(url, img);
        while (sheetCache.size > MAX_SHEET_CACHE) {
          const oldest = sheetCache.keys().next().value;
          sheetCache.delete(oldest);
        }
        return img;
      },
      (err) => {
        sheetInFlight.delete(url);
        throw err;
      }
    );
    sheetInFlight.set(url, { prom, staleChecks });
    return prom;
  }

  function spawnParticles(cx, cy, count = 4, customGlyphs = null, customColors = null) {
    const glyphs = customGlyphs || ['✦', '♥', '✨', '♪', '★'];
    const colors = customColors || ['#a78bfa', '#f472b6', '#60a5fa', '#fbbf24'];
    for (let i = 0; i < count; i++) {
      const el = document.createElement('span');
      el.className = 'agypet-particle';
      el.textContent = glyphs[Math.floor(Math.random() * glyphs.length)];
      el.style.color = colors[Math.floor(Math.random() * colors.length)];
      el.style.left = `${Math.round(cx + (Math.random() - 0.5) * 48)}px`;
      el.style.top = `${Math.round(cy - 10 + (Math.random() - 0.5) * 24)}px`;
      stageEl.appendChild(el);
      setTimeout(() => el.remove(), 900);
    }
  }

  function closeContextMenu() {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
  }

  function openContextMenu(actor, clientX, clientY) {
    closeContextMenu();
    const menu = document.createElement('div');
    menu.id = MENU_ID;
    stageEl.appendChild(menu);
    menuEl = menu;

    const reposition = () => {
      const mw = menu.offsetWidth || 210;
      const mh = menu.offsetHeight || 260;
      const x = Math.max(8, Math.min(window.innerWidth - mw - 8, clientX));
      const y = Math.max(8, Math.min(window.innerHeight - mh - 8, clientY));
      menu.style.left = `${x}px`;
      menu.style.top = `${y}px`;
    };

    const addItem = (parent, label, onClick, arrow = '') => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agypet-mitem';
      const s1 = document.createElement('span');
      s1.textContent = label;
      btn.appendChild(s1);
      if (arrow) {
        const s2 = document.createElement('span');
        s2.textContent = arrow;
        s2.style.opacity = '0.65';
        btn.appendChild(s2);
      }
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick(btn);
      });
      parent.appendChild(btn);
      return btn;
    };

    const addSep = (parent) => {
      const sep = document.createElement('div');
      sep.className = 'agypet-msep';
      parent.appendChild(sep);
    };

    const renderActionsView = () => {
      menu.innerHTML = '';
      menu.style.width = '248px';

      const head = document.createElement('div');
      head.className = 'agypet-mhead';
      head.style.display = 'flex';
      head.style.alignItems = 'center';
      head.style.justifyContent = 'space-between';
      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'agypet-achip';
      backBtn.textContent = '← 返回';
      backBtn.addEventListener('click', (e) => { e.stopPropagation(); renderMainView(); });
      const title = document.createElement('span');
      title.textContent = `🎬 点播动作 (${actor.pack?.count || 0})`;
      head.appendChild(backBtn);
      head.appendChild(title);
      menu.appendChild(head);

      const search = document.createElement('input');
      search.type = 'text';
      search.className = 'agypet-msearch';
      search.placeholder = '搜索动作名，如 吃Token / 宅舞…';
      search.addEventListener('mousedown', (e) => e.stopPropagation());
      search.addEventListener('keydown', (e) => e.stopPropagation());
      menu.appendChild(search);

      const listEl = document.createElement('div');
      listEl.className = 'agypet-mlist';
      menu.appendChild(listEl);

      let expandedCat = '';
      const cats = (actor.pack && actor.pack.categories) || [];

      const renderList = () => {
        listEl.innerHTML = '';
        const q = search.value.trim().toLowerCase();
        for (const cat of cats) {
          const matched = q
            ? cat.ids.filter((id) => id.toLowerCase().includes(q) || cat.name.toLowerCase().includes(q))
            : cat.ids;
          if (matched.length === 0) continue;

          const isOpen = Boolean(q) || expandedCat === cat.name;
          addItem(listEl, `${cat.name} (${matched.length})`, () => {
            expandedCat = expandedCat === cat.name ? '' : cat.name;
            renderList();
            requestAnimationFrame(reposition);
          }, isOpen ? '▾' : '▸');

          if (isOpen) {
            const box = document.createElement('div');
            box.className = 'agypet-msub';
            for (const aid of matched) {
              const chip = document.createElement('button');
              chip.type = 'button';
              chip.className = 'agypet-achip';
              chip.textContent = aid;
              chip.addEventListener('click', (ev) => {
                ev.stopPropagation();
                closeContextMenu();
                actor.playManual(aid);
              });
              box.appendChild(chip);
            }
            listEl.appendChild(box);
          }
        }
        if (!listEl.childNodes.length) {
          const empty = document.createElement('div');
          empty.style.padding = '8px';
          empty.style.opacity = '0.6';
          empty.textContent = '没有匹配的动作';
          listEl.appendChild(empty);
        }
      };

      search.addEventListener('input', () => {
        renderList();
        requestAnimationFrame(reposition);
      });

      renderList();
      requestAnimationFrame(reposition);
    };

    const renderPacksView = () => {
      menu.innerHTML = '';
      menu.style.width = '226px';

      const head = document.createElement('div');
      head.className = 'agypet-mhead';
      head.style.display = 'flex';
      head.style.alignItems = 'center';
      head.style.justifyContent = 'space-between';
      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'agypet-achip';
      backBtn.textContent = '← 返回';
      backBtn.addEventListener('click', (e) => { e.stopPropagation(); renderMainView(); });
      const title = document.createElement('span');
      title.textContent = '🎭 切换角色';
      head.appendChild(backBtn);
      head.appendChild(title);
      menu.appendChild(head);

      const listEl = document.createElement('div');
      listEl.className = 'agypet-mlist';
      listEl.textContent = '加载角色列表…';
      menu.appendChild(listEl);
      requestAnimationFrame(reposition);

      const curMenu = menu;
      apiGet('/api/catalog')
        .then((j) => {
          if (!alive || menuEl !== curMenu) return;
          listEl.innerHTML = '';
          const items = (j && Array.isArray(j.items)) ? j.items : [];
          for (const it of items) {
            const isCur = actor.pet.pack === it.id;
            addItem(listEl, `${isCur ? '✓ ' : ''}${it.name}`, () => {
              closeContextMenu();
              if (isCur) return;
              const nextName = it.petName || (it.id === 'gemini' ? '墨璃' : String(it.name || it.id).replace(/\s*[·・]?(?:新)?动作包\s*$/u, '').trim() || it.id);
              void apiPost('/api/pets/update', { id: actor.id, pack: it.id, name: nextName });
            }, it.count ? `${it.count}` : '');
          }
          requestAnimationFrame(reposition);
        })
        .catch(() => {
          if (!alive || menuEl !== curMenu) return;
          listEl.textContent = '加载失败';
        });
    };

    const renderMainView = () => {
      menu.innerHTML = '';
      menu.style.width = '';

      const head = document.createElement('div');
      head.className = 'agypet-mhead';
      head.textContent = `🐾 ${actor.pet.name} (${actor.pet.pack})`;
      menu.appendChild(head);

      addItem(menu, '🎬 点播动作', () => renderActionsView(), '▸');
      addItem(menu, '🎭 切换角色', () => renderPacksView(), '▸');
      addItem(menu, '💬 碎碎念一句', () => { closeContextMenu(); actor.triggerWhisper(); });
      addItem(menu, '💰 查看模型额度', () => { closeContextMenu(); void apiPost('/api/command', { petId: actor.id, action: 'check-balance' }); });
      addItem(menu, '🌤️ 查询当前天气', () => { closeContextMenu(); void apiPost('/api/command', { petId: actor.id, action: 'check-weather' }); });
      if (actor.pack?.pools?.sleep) {
        addItem(menu, actor.sleeping ? '☀️ 叫醒她' : '🌙 去睡觉', () => {
          closeContextMenu();
          if (actor.sleeping) actor.wakeUp(); else actor.enterSleep();
        });
      }
      addItem(menu, actor.peeking ? '👀 出来活动' : '👀 缩边偷看', () => {
        closeContextMenu();
        actor.togglePeek();
      });
      addSep(menu);
      addItem(menu, '🚶 立刻走两步', () => {
        closeContextMenu();
        void actor.startRoam(true);
      });
      addItem(menu, actor.pet.roamEnabled ? '🛑 暂停随机漫游' : '🚶 开启随机漫游', () => {
        closeContextMenu();
        void apiPost('/api/pets/update', { id: actor.id, roamEnabled: !actor.pet.roamEnabled });
      });
      addItem(menu, actor.pet.soundEnabled ? '🔇 关闭动作原声' : '🔊 开启动作原声', () => {
        closeContextMenu();
        void apiPost('/api/pets/update', { id: actor.id, soundEnabled: !actor.pet.soundEnabled });
      });
      addItem(menu, config?.sfxEnabled !== false ? '🔕 关闭轻音效' : '🔔 开启轻音效', () => {
        closeContextMenu();
        void apiPost('/api/config', { sfxEnabled: config?.sfxEnabled === false });
      });
      addItem(menu, config?.quietBubbles !== false ? '💬 关闭静默防刷屏' : '🤫 开启静默防刷屏', () => {
        closeContextMenu();
        void apiPost('/api/config', { quietBubbles: config?.quietBubbles === false });
      });
      addItem(menu, '📍 回到初始位置', () => { closeContextMenu(); actor.resetPosition(); });
      addSep(menu);
      addItem(menu, '👁️ 隐藏桌宠', () => { closeContextMenu(); void apiPost('/api/desktop/toggle-visible', {}); });
      requestAnimationFrame(reposition);
    };

    renderMainView();
  }

  // Shared 1x1 offscreen canvas for pixel-exact alpha hit testing (keeps main display canvas GPU-accelerated)
  const hitCanvas = document.createElement('canvas');
  hitCanvas.width = 1;
  hitCanvas.height = 1;
  const hitCtx = hitCanvas.getContext('2d', { willReadFrequently: true });

  class PetActor {
    constructor(petCfg) {
      this.id = petCfg.id;
      this.pet = petCfg;
      this.pack = null;
      this.spriteH = Math.round(petCfg.size || 220);
      this.spriteW = Math.round(this.spriteH * (640 / 360));

      this.x = 0;
      this.y = 0;
      this.vx = 0;
      this.vy = 0;
      this.inAir = false;
      this.dragging = false;
      this.dragMoved = false;
      this.dragStartX = 0;
      this.dragStartY = 0;
      this.dragOrigX = 0;
      this.dragOrigY = 0;
      this.dragSamples = [];
      this.lastHitAt = 0;

      this.roaming = false;
      this.roamTargetX = 0;
      this.roamSpeed = 72;
      this.roamMoveSeq = 0;
      this.facing = 'left';
      this.peeking = null; // null | 'left' | 'right'

      this.petRubDist = 0;
      this.petRubTurns = 0;
      this.petRubDir = 0;
      this.petRubLastX = 0;
      this.petRubLastAt = 0;
      this.petRubStartAt = 0;
      this.petRubHappyAt = 0;
      this.petRubShyAt = 0;
      this.pettedTimer = null;
      this.shockTimer = null;
      this.squishTimer = null;
      this.destroyed = false;
      this.errorHoldUntil = 0;
      this.draggedFromPeek = null;

      this.currentAnim = null;
      this.currentImg = null;
      this.frameIndex = 0;
      this.frameAccumMs = 0;
      this.lastDrawPackId = '';
      this.lastDrawAnimId = '';
      this.lastDrawFrame = -1;
      this.lastDrawFlip = false;
      this.animLoop = true;
      this.animLoopRange = null;
      this.animEndFrame = -1;
      this.onAnimComplete = null;
      this.playSeq = 0;
      this.packLoadSeq = 0;
      this.loadingAnim = false;
      this.loadingMode = '';
      this.userActionSeq = 0;
      this.mode = 'idle';
      this.sleeping = false;
      this.audioEl = null;

      this.hoveredBubble = false;
      this.bubbleTimer = null;
      this.nextActionAt = 0;
      this.nextRoamAt = Date.now() + Math.round(((config?.timing?.roamIntervalSec || 18) * 1000) * (0.55 + Math.random() * 0.5));
      this.nextWhisperAt = this.computeNextWhisperAt(Date.now());
      this.nextBalanceAt = Date.now() + ((config?.timing?.balanceSec || 900) * 1000);
      this.nextSleepTalkAt = 0;
      this.lastWorkStatus = 'idle';
      this.poseScheduler = typeof petMods.createPoseScheduler === 'function' ? petMods.createPoseScheduler() : null;
      this.pokeTimestamps = [];
      this.lastSleepTapAt = 0;
      this.lastHookPhase = '';
      this.lastHookPhaseAt = 0;
      this.pendingHookPhase = null;
      this.pendingReward = null;
      this.idleLoopJustWrapped = false;
      this.turnRewardUntil = 0;

      // Build DOM
      this.el = document.createElement('div');
      this.el.className = 'agypet-actor';

      this.bubbleEl = document.createElement('div');
      this.bubbleEl.className = 'agypet-bubble';
      this.bubbleEl.setAttribute('data-kind', 'normal');
      this.bubbleTitleEl = document.createElement('div');
      this.bubbleTitleEl.className = 'agypet-bubble-title';
      this.bubbleTextEl = document.createElement('div');
      this.bubbleTextEl.className = 'agypet-bubble-text';
      this.bubbleEl.appendChild(this.bubbleTitleEl);
      this.bubbleEl.appendChild(this.bubbleTextEl);

      this.bubbleEl.addEventListener('mouseenter', () => { this.hoveredBubble = true; });
      this.bubbleEl.addEventListener('mouseleave', () => {
        this.hoveredBubble = false;
        const sec = config?.timing?.bubbleAutoHideSec ?? 12;
        if (sec > 0 && this.bubbleEl.classList.contains('is-open')) {
          if (this.bubbleTimer) clearTimeout(this.bubbleTimer);
          this.bubbleTimer = setTimeout(() => {
            this.bubbleTimer = null;
            if (!this.hoveredBubble) this.hideBubble();
          }, Math.min(sec * 1000, 6000));
        }
      });
      this.bubbleEl.addEventListener('click', (e) => {
        e.stopPropagation();
        sfxPlayer.play('pop');
        this.hideBubble();
      });

      this.wrapEl = document.createElement('div');
      this.wrapEl.className = 'agypet-sprite-wrap';
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'agypet-canvas';
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
      this.wrapEl.appendChild(this.canvas);

      this.el.appendChild(this.bubbleEl);
      this.el.appendChild(this.wrapEl);
      stageEl.appendChild(this.el);

      this.applySize(petCfg.size);
      this.resetPosition();
      void this.loadPack(petCfg.pack);
    }

    applySize(size) {
      const nextH = Math.round(size || 220);
      const nextW = Math.round(nextH * (640 / 360));
      const oldH = this.spriteH;
      const oldW = this.spriteW;
      this.spriteH = nextH;
      this.spriteW = nextW;
      this.canvas.width = nextW;
      this.canvas.height = nextH;
      this.canvas.style.width = `${nextW}px`;
      this.canvas.style.height = `${nextH}px`;
      this.lastDrawFrame = -1;
      if (oldH && oldW) {
        this.y += (oldH - nextH);
        this.x += Math.round((oldW - nextW) / 2);
      }
      this.clampToViewport();
      this.syncTransform();
    }

    getEdges() {
      const sideInset = Math.round(this.spriteW * 0.25);
      const minX = -sideInset;
      const maxX = Math.max(minX, window.innerWidth - this.spriteW + sideInset);
      const minY = 36;
      const maxY = Math.max(minY, window.innerHeight - this.spriteH - 6);
      return { minX, maxX, minY, maxY };
    }

    clampToViewport() {
      if (this.peeking) {
        this.updatePeekPosition();
        return;
      }
      const { minX, maxX, minY, maxY } = this.getEdges();
      this.x = Math.max(minX, Math.min(maxX, this.x));
      this.y = Math.max(minY, Math.min(maxY, this.y));
    }

    updatePeekPosition() {
      if (!this.peeking) return;
      const { minY, maxY } = this.getEdges();
      this.x = this.peeking === 'left'
        ? -Math.round(this.spriteW * 0.56)
        : window.innerWidth - Math.round(this.spriteW * 0.44);
      this.y = Math.max(minY, Math.min(maxY, this.y));
    }

    enterPeek(side) {
      const s = side === 'left' ? 'left' : 'right';
      const wasMovingOrSleep =
        this.mode === 'move' ||
        this.loadingAnim ||
        this.mode === 'sleep-start' ||
        this.mode === 'sleep-loop' ||
        this.mode === 'sleep-end';
      if (this.sleeping) {
        this.sleeping = false;
      }
      this.cancelRoam(false);
      this.resetPetRub();
      this.peeking = s;
      this.inAir = false;
      this.vx = 0;
      this.vy = 0;
      this.facing = s === 'left' ? 'right' : 'left';
      this.el.classList.remove('is-peeking-left', 'is-peeking-right');
      this.wrapEl.classList.remove('is-peeking-left', 'is-peeking-right');
      this.el.classList.add(`is-peeking-${s}`);
      this.wrapEl.classList.add(`is-peeking-${s}`);
      this.updatePeekPosition();
      this.syncTransform();
      if (wasMovingOrSleep) {
        void this.returnToIdle();
      }
      this.showBubble(pick(PEEK_ENTER_LINES), { title: '👀 缩边偷看', kind: 'normal', durationMs: 4500 });
    }

    exitPeek(announce = true) {
      if (!this.peeking) return;
      const wasSide = this.peeking;
      this.peeking = null;
      this.el.classList.remove('is-peeking-left', 'is-peeking-right');
      this.wrapEl.classList.remove('is-peeking-left', 'is-peeking-right');
      const { minX, maxX, minY, maxY } = this.getEdges();
      this.x = wasSide === 'left' ? Math.min(maxX, minX + 28) : Math.max(minX, maxX - 28);
      this.y = Math.max(minY, Math.min(maxY, this.y));
      this.syncTransform();
      if (announce) {
        this.squish(200);
        spawnParticles(this.x + this.spriteW / 2, this.y + this.spriteH * 0.35, 4);
        this.showBubble(pick(PEEK_EXIT_LINES), { title: `🐾 ${this.pet.name}`, kind: 'normal', durationMs: 4000 });
        if (!this.sleeping) void this.returnToIdle();
      }
    }

    togglePeek() {
      if (this.peeking) {
        this.exitPeek(true);
      } else {
        const cx = this.x + this.spriteW / 2;
        this.enterPeek(cx < window.innerWidth / 2 ? 'left' : 'right');
      }
    }

    resetPosition() {
      this.cancelRoam(true);
      this.exitPeek(false);
      this.resetPetRub();
      const { minX, maxX, minY, maxY } = this.getEdges();
      const mx = Number(this.pet.marginX) || 24;
      const my = Number(this.pet.marginY) || 14;
      this.inAir = false;
      this.roaming = false;
      this.vx = 0;
      this.vy = 0;
      if (this.pet.corner === 'bottom-left') {
        this.x = minX + mx;
        this.y = maxY - my;
      } else if (this.pet.corner === 'top-right') {
        this.x = maxX - mx;
        this.y = minY + my;
      } else if (this.pet.corner === 'top-left') {
        this.x = minX + mx;
        this.y = minY + my;
      } else {
        this.x = maxX - mx;
        this.y = maxY - my;
      }
      this.clampToViewport();
      this.syncTransform();
    }

    syncTransform() {
      this.el.style.transform = `translate3d(${Math.round(this.x)}px, ${Math.round(this.y)}px, 0)`;
    }

    squish(ms = 180) {
      if (this.peeking || this.destroyed) return;
      this.wrapEl.classList.remove('is-squish');
      void this.wrapEl.offsetWidth;
      this.wrapEl.classList.add('is-squish');
      if (this.squishTimer) clearTimeout(this.squishTimer);
      this.squishTimer = setTimeout(() => {
        this.squishTimer = null;
        if (!this.destroyed) this.wrapEl.classList.remove('is-squish');
      }, ms);
    }

    resetPetRub() {
      this.petRubDist = 0;
      this.petRubTurns = 0;
      this.petRubDir = 0;
      this.petRubLastAt = 0;
      this.petRubStartAt = 0;
      if (this.pettedTimer) {
        clearTimeout(this.pettedTimer);
        this.pettedTimer = null;
      }
      this.wrapEl.classList.remove('is-petted');
    }

    isInHeadZone(clientX, clientY) {
      if (clientX < this.x || clientX > this.x + this.spriteW || clientY < this.y || clientY > this.y + this.spriteH) {
        return false;
      }
      const rx = (clientX - this.x) / Math.max(1, this.spriteW);
      const ry = (clientY - this.y) / Math.max(1, this.spriteH);
      if (rx < 0.2 || rx > 0.8 || ry < 0.08 || ry > 0.5) return false;
      return this.isOpaqueAt(clientX, clientY);
    }

    handleHeadRub(clientX, clientY, now) {
      if (this.sleeping || this.dragging || this.inAir || this.peeking) return false;
      if (!this.isInHeadZone(clientX, clientY)) {
        if (this.petRubLastAt && now - this.petRubLastAt > 700) this.resetPetRub();
        return false;
      }
      if (!this.petRubLastAt || now - this.petRubLastAt > 700) {
        this.petRubDist = 0;
        this.petRubTurns = 0;
        this.petRubDir = 0;
        this.petRubLastX = clientX;
        this.petRubStartAt = now;
        this.petRubLastAt = now;
        return true;
      }
      const dx = clientX - this.petRubLastX;
      this.petRubLastX = clientX;
      this.petRubLastAt = now;
      if (Math.abs(dx) < 3) return true;
      this.petRubDist += Math.abs(dx);
      const dir = dx > 0 ? 1 : -1;
      if (Math.abs(dx) >= 5 && this.petRubDir !== 0 && dir !== this.petRubDir) {
        this.petRubTurns += 1;
      }
      if (Math.abs(dx) >= 5) this.petRubDir = dir;

      if (this.petRubTurns >= 2 && this.petRubDist >= 44 && now - this.petRubHappyAt >= 3800) {
        this.petRubHappyAt = now;
        this.wrapEl.classList.add('is-petted');
        if (this.pettedTimer) clearTimeout(this.pettedTimer);
        this.pettedTimer = setTimeout(() => {
          this.pettedTimer = null;
          this.wrapEl.classList.remove('is-petted');
        }, 720);
        spawnParticles(clientX, clientY - 12, 4, ['♥', '♪', '✨'], ['#f472b6', '#fbbf24', '#a78bfa']);
        sfxPlayer.play('pet');
        this.showBubble(pickQuote('petHead', PET_HEAD_LINES), { title: '💕 摸头中', kind: 'normal', durationMs: 4000 });
      }

      if (
        this.petRubStartAt > 0 &&
        now - this.petRubStartAt >= 2200 &&
        this.petRubTurns >= 5 &&
        this.petRubDist >= 150 &&
        now - this.petRubShyAt >= 8000
      ) {
        this.petRubShyAt = now;
        this.resetPetRub();
        this.roaming = false;
        const cx = this.x + this.spriteW / 2;
        const hopDir = cx > window.innerWidth / 2 ? -1 : 1;
        this.vx = hopDir * 210;
        this.vy = -340;
        this.inAir = true;
        this.squish(220);
        spawnParticles(cx, this.y + this.spriteH * 0.28, 7, ['♥', '✨', '💢', '♪'], ['#f472b6', '#fb7185', '#fbbf24']);
        const shyAnim =
          this.pack?.byId?.['傲娇生气']?.id ||
          this.pack?.byId?.['开心跃动']?.id ||
          pick(this.pack?.pools?.clicks);
        if (shyAnim) void this.playAnim(shyAnim, { loop: false, mode: 'click', onComplete: () => this.returnToIdle() });
        this.showBubble(pick(PET_SHY_LINES), { title: '😳 害羞跳开', kind: 'normal', durationMs: 5000 });
      }
      return true;
    }

    computeNextWhisperAt(now = Date.now()) {
      const rawSec = config?.timing?.whisperSec || 28;
      const quiet = config?.quietBubbles !== false;
      const baseSec = quiet ? Math.max(rawSec, 90) : rawSec;
      const spanSec = quiet ? Math.max(baseSec * 1.55, 150) : baseSec * 1.3;
      return now + Math.round((baseSec + Math.random() * Math.max(10, spanSec - baseSec)) * 1000);
    }

    triggerHookError(toolName, errorText) {
      if (!this.pet.workStatusEnabled || this.sleeping || this.dragging || this.destroyed) return;
      this.cancelRoam(false);
      const now = Date.now();
      this.errorHoldUntil = now + 5500;
      this.poseScheduler?.shouldSwitch('error', now, { immediate: true });
      this.wrapEl.classList.remove('is-shock');
      void this.wrapEl.offsetWidth;
      this.wrapEl.classList.add('is-shock');
      if (this.shockTimer) clearTimeout(this.shockTimer);
      this.shockTimer = setTimeout(() => {
        this.shockTimer = null;
        this.wrapEl.classList.remove('is-shock');
      }, 400);

      const errAnim = this.pack?.pools?.work?.error || pick(this.pack?.pools?.impacts);
      if (errAnim) {
        void this.playAnim(errAnim, {
          loop: false,
          mode: 'error',
          onComplete: () => {
            this.errorHoldUntil = 0;
            void this.returnToIdle();
          }
        });
      }
      const cx = this.x + this.spriteW / 2;
      const cy = this.y + this.spriteH * 0.25;
      spawnParticles(cx, cy, 5, ['💢', '⚡', '!'], ['#ef4444', '#f59e0b', '#fb7185']);

      const shortErr = String(errorText || '').trim().slice(0, 72);
      const toolTag = toolName ? `【${toolName}】` : '';
      const line = `${toolTag}${pickQuote('error', HOOK_ERROR_LINES)}${shortErr ? `\n${shortErr}` : ''}`;
      this.showBubble(line, { title: '⚡ 报错提醒', kind: 'error', durationMs: 7500 });
    }

    triggerPout() {
      if (this.sleeping || this.dragging || this.destroyed) return;
      this.userActionSeq += 1;
      this.cancelRoam(false);
      this.poseScheduler?.shouldSwitch('pout', Date.now(), { immediate: true });
      this.squish(220);
      sfxPlayer.play('pout');
      const cx = this.x + this.spriteW / 2;
      const cy = this.y + this.spriteH * 0.28;
      spawnParticles(cx, cy, 5, ['💢', '😤', '!'], ['#fb7185', '#f59e0b', '#f472b6']);
      const poutAnim =
        this.pack?.byId?.['傲娇生气']?.id ||
        this.pack?.byId?.['生气']?.id ||
        pick(this.pack?.pools?.clicks) ||
        pick(this.pack?.pools?.impacts) ||
        pick(this.pack?.pools?.turn);
      if (poutAnim) {
        void this.playAnim(poutAnim, { loop: false, mode: 'click', onComplete: () => this.returnToIdle() });
      }
      this.showBubble(pickQuote('pout', POUT_LINES), { title: '💢 惹毛啦', kind: 'normal', durationMs: 4800 });
    }

    pickPhaseAnim(phase) {
      if (!this.pack) return null;
      const wm = this.pack.pools?.work || {};
      const byId = this.pack.byId || {};
      const allIds = (this.pack.animations || []).map((a) => a.id);
      const matchByRe = (re) => allIds.filter((id) => re.test(id));
      let candidates = [];
      if (phase === 'coding') {
        candidates = [byId['写代码']?.id, wm.working, ...matchByRe(/写代码|敲键盘|代码|编程|打字/)];
      } else if (phase === 'wrench') {
        candidates = [wm.working, ...matchByRe(/修|工具|终端|调试|干活|搬砖/)];
      } else if (phase === 'reading') {
        candidates = [wm.organizing, ...matchByRe(/看书|阅读|笔记|文档|学习|查资料/)];
      } else if (phase === 'searching') {
        candidates = [wm.thinking, ...matchByRe(/搜索|放大镜|找|观察|望远镜/)];
      } else if (phase === 'sweat') {
        candidates = [wm.error, ...matchByRe(/流汗|慌|紧张|擦汗|头疼|委屈|晕/)];
      } else {
        candidates = [wm.thinking, wm.working, wm.organizing, byId['写代码']?.id];
      }
      const clean = [...new Set(candidates.filter(Boolean))];
      if (!clean.length) return wm.working || wm.thinking || null;
      const filtered = clean.length > 1 && this.currentAnim ? clean.filter((id) => id !== this.currentAnim.id) : clean;
      return pick(filtered.length ? filtered : clean);
    }

    isMidAnimation() {
      const anim = this.currentAnim;
      if (!anim) return false;
      const fc = Math.max(0, Number(anim.frameCount) || 0);
      if (!this.animLoop) {
        if (fc < 8) return false;
        const stopF = this.animEndFrame >= 0 ? Math.min(fc - 1, this.animEndFrame) : fc - 1;
        return this.frameIndex >= 0 && this.frameIndex < Math.max(1, stopF - 1);
      }
      if (this.animLoopRange && Array.isArray(this.animLoopRange)) {
        const [rs, re] = this.animLoopRange;
        if (re - rs < 16) return false;
        return this.frameIndex > rs + 2 && this.frameIndex < re - 2;
      }
      if (fc < 24) return false;
      return this.frameIndex > 2 && this.frameIndex < fc - 3;
    }

    isProtectedPlayback(modes = ['work', 'move', 'manual', 'click', 'casual', 'whisper', 'balance']) {
      if (this.loadingAnim && this.loadingMode === 'pack-switch') return true;
      if (this.loadingAnim && this.loadingMode && modes.includes(this.loadingMode)) return true;
      return !this.animLoop && modes.includes(this.mode) && this.isMidAnimation();
    }

    playHookWorkAnim(phase, now = Date.now()) {
      const aid = this.pickPhaseAnim(phase);
      if (!aid) return;
      this.lastHookPhase = phase;
      this.lastHookPhaseAt = now;
      this.lastWorkStatus = 'working';
      this.pendingHookPhase = null;
      this.poseScheduler?.commitPhase(phase, aid, now);
      void this.playAnim(aid, {
        loop: false,
        mode: 'work',
        onComplete: () => {
          if (this.destroyed || this.sleeping || this.dragging) return;
          if (!this.pet.workStatusEnabled) {
            void this.returnToIdle();
            return;
          }
          const nowDone = Date.now();
          if (this.lastWorkStatus === 'waiting') return;
          if (this.pendingReward) {
            const pr = this.pendingReward;
            this.pendingReward = null;
            this.triggerTurnReward(pr.reward, pr.toolCount, pr.durationMs, pr.tokenDelta, true);
            return;
          }
          if (nowDone < this.turnRewardUntil) {
            void this.returnToIdle();
            return;
          }
          const nextPhase = this.pendingHookPhase;
          this.pendingHookPhase = null;
          const liveWork = telemetry?.workStatus;
          if (nextPhase) {
            this.playHookWorkAnim(nextPhase, nowDone);
          } else if (liveWork === 'thinking' || liveWork === 'working' || nowDone - this.lastHookPhaseAt < 12000) {
            this.playHookWorkAnim(this.lastHookPhase || 'thinking', nowDone);
          } else {
            void this.returnToIdle();
          }
        }
      });
    }

    triggerHookPhase(phase, toolName, hadError) {
      if (!this.pack || !this.pet.workStatusEnabled || this.sleeping || this.dragging || this.destroyed) return;
      const now = Date.now();
      if (this.mode === 'error' && now < this.errorHoldUntil) return;
      if (this.lastWorkStatus === 'waiting') return;
      const targetPhase = hadError ? 'sweat' : (phase || 'thinking');
      if (this.isProtectedPlayback()) {
        this.pendingHookPhase = targetPhase;
        this.lastHookPhaseAt = now;
        return;
      }
      if (this.poseScheduler) {
        const dec = this.poseScheduler.shouldSwitch(targetPhase, now);
        if (!dec.allow) {
          this.pendingHookPhase = targetPhase;
          return;
        }
      }
      this.cancelRoam(false);
      this.playHookWorkAnim(targetPhase, now);
    }

    triggerTurnReward(reward, toolCount, durationMs, tokenDelta, fromPending = false) {
      if (!this.pack || !this.pet.workStatusEnabled || this.sleeping || this.dragging || this.destroyed) return;
      const now = Date.now();
      if (!fromPending && this.isProtectedPlayback()) {
        this.pendingReward = { reward, toolCount, durationMs, tokenDelta };
        this.lastWorkStatus = 'done';
        this.turnRewardUntil = now + 11000;
        this.pendingHookPhase = null;
        this.lastHookPhaseAt = 0;
        return;
      }
      this.pendingReward = null;
      this.poseScheduler?.shouldSwitch('done', now, { immediate: true });
      this.poseScheduler?.reset();
      this.lastWorkStatus = 'done';
      this.turnRewardUntil = now + 11000;
      this.lastHookPhaseAt = 0;
      this.cancelRoam(false);
      sfxPlayer.play('done');
      const wm = this.pack.pools?.work || {};
      const byId = this.pack.byId || {};
      const allIds = (this.pack.animations || []).map((a) => a.id);
      const findMatch = (re) => allIds.find((id) => re.test(id));
      let aid = wm.done;
      let line = pickQuote('done', ['本轮任务处理完啦！', '搞定收工~']);
      let title = '✨ 完成啦';
      if (reward === 'eat_tokens') {
        aid = byId['吃Token']?.id || findMatch(/吃Token|吃东西|干饭/) || wm.done;
        line = pickQuote('eatTokens', REWARD_EAT_TOKENS_LINES);
        title = `🍽️ 吃掉 ${(tokenDelta / 1000).toFixed(1)}k Token`;
      } else if (reward === 'spin') {
        aid = byId['开心跃动']?.id || findMatch(/转圈|旋转|跃动|庆祝|宅舞/) || wm.done;
        line = pickQuote('spin', REWARD_SPIN_LINES);
        title = `🌟 ${toolCount} 连招收工`;
      } else if (reward === 'proud') {
        aid = byId['得意']?.id || findMatch(/得意|叉腰|骄傲|开心/) || wm.done;
        line = pickQuote('proud', REWARD_PROUD_LINES);
        title = `💪 ${Math.round(durationMs / 1000)}s 硬仗拿下`;
      }
      if (aid) {
        void this.playAnim(aid, { loop: false, mode: 'work', onComplete: () => void this.returnToIdle() });
      } else {
        void this.returnToIdle();
      }
      this.showBubble(line, { title, kind: 'work', durationMs: 6500 });
    }

    triggerResetHype(refilled) {
      if (!this.pet.balanceEnabled || this.sleeping || this.dragging || this.destroyed) return;
      sfxPlayer.play('resetHype');
      const cx = this.x + this.spriteW / 2;
      const cy = this.y + this.spriteH * 0.25;
      spawnParticles(cx, cy, 8, ['🎉', '✨', '⚡', '♥'], ['#fbbf24', '#34d399', '#60a5fa', '#f472b6']);
      if (!this.isProtectedPlayback()) {
        this.cancelRoam(false);
        const aid = this.pack?.byId?.['开心跃动']?.id || this.pack?.pools?.work?.done || pick(this.pack?.pools?.clicks);
        if (aid) void this.playAnim(aid, { loop: false, mode: 'click', onComplete: () => this.returnToIdle() });
      }
      const first = Array.isArray(refilled) && refilled[0] ? `${refilled[0].label} (${refilled[0].remainingPct}%) ` : '';
      this.showBubble(`${first}${pickQuote('resetHype', RESET_HYPE_LINES)}`, { title: '🎉 额度回满啦', kind: 'normal', durationMs: 8000 });
    }

    drawFrame(anim, img, frameIndex, needFlip) {
      const r = Math.floor(frameIndex / anim.columns);
      const c = frameIndex % anim.columns;
      const sx = c * anim.frameWidth;
      const sy = r * anim.frameHeight;
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      if (needFlip) {
        this.ctx.save();
        this.ctx.translate(this.canvas.width, 0);
        this.ctx.scale(-1, 1);
        this.ctx.drawImage(img, sx, sy, anim.frameWidth, anim.frameHeight, 0, 0, this.canvas.width, this.canvas.height);
        this.ctx.restore();
      } else {
        this.ctx.drawImage(img, sx, sy, anim.frameWidth, anim.frameHeight, 0, 0, this.canvas.width, this.canvas.height);
      }
      if (!CLEAN_KEY_PACKS.has(this.pack?.id)) {
        despillCanvasFrame(this.ctx, this.canvas.width, this.canvas.height);
      }
      this.lastDrawPackId = this.pack?.id || '';
      this.lastDrawAnimId = anim.id;
      this.lastDrawFrame = frameIndex;
      this.lastDrawFlip = needFlip;
    }

    isOpaqueAt(clientX, clientY) {
      if (!this.currentAnim || !this.currentImg || !hitCtx) return false;
      let ux;
      let uy;
      if (this.peeking) {
        // Inverse-rotate around transform-origin (50% 100%) so ±12deg tilted peeking hits stay pixel-accurate
        const deg = this.peeking === 'left' ? 12 : -12;
        const rad = (-deg * Math.PI) / 180;
        const ox = this.x + this.spriteW * 0.5;
        const oy = this.y + this.spriteH;
        const dx = clientX - ox;
        const dy = clientY - oy;
        ux = dx * Math.cos(rad) - dy * Math.sin(rad) + this.spriteW * 0.5;
        uy = dx * Math.sin(rad) + dy * Math.cos(rad) + this.spriteH;
      } else {
        ux = clientX - this.x;
        uy = clientY - this.y;
      }
      if (ux < 0 || ux >= this.spriteW || uy < 0 || uy >= this.spriteH) return false;
      const anim = this.currentAnim;
      const needFlip = this.facing !== (anim.facing || 'left') && this.mode === 'move';
      const nx = needFlip ? (1 - ux / Math.max(1, this.spriteW)) : (ux / Math.max(1, this.spriteW));
      const ny = uy / Math.max(1, this.spriteH);
      const r = Math.floor(this.frameIndex / anim.columns);
      const c = this.frameIndex % anim.columns;
      const srcX = c * anim.frameWidth + Math.min(anim.frameWidth - 1, Math.max(0, Math.floor(nx * anim.frameWidth)));
      const srcY = r * anim.frameHeight + Math.min(anim.frameHeight - 1, Math.max(0, Math.floor(ny * anim.frameHeight)));
      try {
        hitCtx.clearRect(0, 0, 1, 1);
        hitCtx.drawImage(this.currentImg, srcX, srcY, 1, 1, 0, 0, 1, 1);
        return hitCtx.getImageData(0, 0, 1, 1).data[3] > 20;
      } catch {
        return false;
      }
    }

    showBubble(text, opts = {}) {
      const { title = '', kind = 'normal', durationMs } = opts;
      if (!text) return;
      this.bubbleTitleEl.textContent = title;
      this.bubbleTitleEl.style.display = title ? 'block' : 'none';
      const finalText = formatPersonaLine(text, this.pet?.pack);
      this.bubbleTextEl.textContent = finalText;
      this.bubbleEl.setAttribute('data-kind', kind);
      this.bubbleEl.classList.add('is-open');
      if (this.bubbleTimer) {
        clearTimeout(this.bubbleTimer);
        this.bubbleTimer = null;
      }
      const defSec = config?.timing?.bubbleAutoHideSec ?? 12;
      const ms = durationMs !== undefined ? durationMs : (defSec > 0 ? defSec * 1000 : 0);
      if (ms > 0) {
        this.bubbleTimer = setTimeout(() => {
          this.bubbleTimer = null;
          if (!this.hoveredBubble) this.hideBubble();
        }, ms);
      }
    }

    hideBubble() {
      if (this.bubbleTimer) {
        clearTimeout(this.bubbleTimer);
        this.bubbleTimer = null;
      }
      this.hoveredBubble = false;
      this.bubbleEl.classList.remove('is-open');
    }

    stopAudio() {
      if (this.audioEl) {
        try { this.audioEl.pause(); this.audioEl.src = ''; } catch {}
        this.audioEl = null;
      }
    }

    async playAnim(animId, opts = {}) {
      if (this.destroyed || !this.pack || !animId) {
        if (!this.destroyed && typeof opts.onComplete === 'function') opts.onComplete();
        return false;
      }
      const anim = this.pack.byId[animId];
      if (!anim) {
        if (typeof opts.onComplete === 'function') opts.onComplete();
        return false;
      }
      const seq = ++this.playSeq;
      this.onAnimComplete = null;
      this.loadingAnim = true;
      this.loadingMode = opts.mode || 'casual';
      try {
        const img = await loadSheet(this.pack.id, anim.webp, () => !alive || this.destroyed || seq !== this.playSeq);
        if (!alive || this.destroyed || seq !== this.playSeq) return false;
        this.loadingAnim = false;
        this.loadingMode = '';
        this.stopAudio();
        if (opts.facing) this.facing = opts.facing;
        this.currentAnim = anim;
        this.currentImg = img;
        const maxFrame = Math.max(0, (Number(anim.frameCount) || 1) - 1);
        const startFrame = Number.isFinite(Number(opts.startFrame))
          ? Math.max(0, Math.min(maxFrame, Math.floor(Number(opts.startFrame))))
          : 0;
        const rawEndFrame = opts.endFrame !== undefined && opts.endFrame !== null && Number.isFinite(Number(opts.endFrame))
          ? Math.max(startFrame, Math.min(maxFrame, Math.floor(Number(opts.endFrame))))
          : -1;
        this.frameIndex = startFrame;
        this.frameAccumMs = 0;
        this.idleLoopJustWrapped = false;
        this.lastDrawFrame = -1;
        this.animLoop = Boolean(opts.loop);
        this.animEndFrame = this.animLoop ? -1 : rawEndFrame;
        let validRange = null;
        if (Array.isArray(opts.loopRange) && opts.loopRange.length === 2) {
          const rs = Math.max(0, Math.floor(Number(opts.loopRange[0]) || 0));
          const re = Math.min(anim.frameCount - 1, Math.floor(Number(opts.loopRange[1]) || 0));
          if (rs < re) validRange = [rs, re];
        }
        this.animLoopRange = this.animLoop ? validRange : null;
        this.mode = opts.mode || 'casual';
        this.onAnimComplete = typeof opts.onComplete === 'function' ? opts.onComplete : null;

        // Paint initial frame immediately with proper horizontal flip so move/swap never flickers
        try {
          const needFlip0 = this.facing !== (anim.facing || 'left') && this.mode === 'move';
          this.drawFrame(anim, img, startFrame, needFlip0);
        } catch {}

        if (this.pet.soundEnabled && anim.audio && !this.sleeping) {
          const audioUrl = `${SERVER_URL}/assets/pet/${encodeURIComponent(this.pack.id)}/${anim.audio.split('/').map(encodeURIComponent).join('/')}`;
          try {
            const a = new Audio(audioUrl);
            a.volume = this.pet.soundVolume ?? 0.65;
            a.play().catch(() => {});
            this.audioEl = a;
          } catch {}
        }
        return true;
      } catch {
        if (seq === this.playSeq && !this.destroyed) {
          this.loadingAnim = false;
          this.loadingMode = '';
          if (opts.mode === 'manual') {
            this.showBubble(`动作「${animId}」加载失败，请重试~`, { title: '⚠️ 加载失败', kind: 'waiting', durationMs: 3600 });
          }
          if (typeof opts.onComplete === 'function') {
            setTimeout(() => { if (alive && !this.destroyed && seq === this.playSeq) opts.onComplete(); }, 300);
          } else if (opts.mode !== 'idle' && opts.mode !== 'sleep-loop') {
            void this.returnToIdle();
          }
        }
        return false;
      }
    }

    scheduleNextAction() {
      const sec = (config?.timing?.roamIntervalSec || 18) * 1000;
      this.nextActionAt = Date.now() + Math.round(sec * (0.65 + Math.random() * 0.75));
    }

    scheduleNextRoam() {
      const sec = (config?.timing?.roamIntervalSec || 18) * 1000;
      this.nextRoamAt = Date.now() + Math.round(sec * (0.75 + Math.random() * 0.6));
    }

    cancelRoam(resetToIdle = false) {
      const wasRoam = this.roaming || this.mode === 'move' || this.loadingAnim;
      this.roaming = false;
      this.roamMoveSeq += 1;
      if (resetToIdle && wasRoam && !this.sleeping && !this.dragging) {
        void this.returnToIdle();
      }
    }

    getMoveStartFrame(anim) {
      const mv = Array.isArray(anim?.moving) ? anim.moving : [];
      let minStart = Infinity;
      for (const seg of mv) {
        if (Array.isArray(seg) && seg.length >= 2) {
          const s = Number(seg[0]);
          const e = Number(seg[1]);
          if (Number.isFinite(s) && Number.isFinite(e) && e >= s && (seg[2] === undefined || Number(seg[2]) > 0)) {
            if (s < minStart) minStart = s;
          }
        }
      }
      return Number.isFinite(minStart) ? minStart : -1;
    }

    getMoveStrideScale(anim) {
      const label = `${anim?.id || ''} ${anim?.name || ''}`;
      return /螃蟹|横走|碎步|踮脚/i.test(label) ? 0.52 : 1;
    }

    getMoveEndFrame(anim) {
      const mv = Array.isArray(anim?.moving) ? anim.moving : [];
      let maxEnd = -1;
      for (const seg of mv) {
        if (Array.isArray(seg) && seg.length >= 2) {
          const e = Number(seg[1]);
          if (Number.isFinite(e) && e > maxEnd) maxEnd = e;
        }
      }
      return maxEnd;
    }

    getMoveFrameFactor(anim, frameIdx) {
      if (!anim) return 0;
      const maxFrame = Math.max(0, (Number(anim.frameCount) || 120) - 1);
      if (frameIdx < 0 || frameIdx > maxFrame) return 0;
      const mv = Array.isArray(anim.moving) ? anim.moving : [];
      if (mv.length > 0) {
        for (const seg of mv) {
          if (Array.isArray(seg) && seg.length >= 2) {
            const s = Math.max(0, Number(seg[0]));
            const e = Math.min(maxFrame, Number(seg[1]));
            const mult = seg[2] === undefined ? 1 : Number(seg[2]);
            if (!Number.isFinite(mult) || mult <= 0) continue;
            if (Number.isFinite(s) && Number.isFinite(e) && e >= s && frameIdx >= s && frameIdx <= e) {
              // Smooth ease-in over first 4 frames and ease-out braking over last 5 frames
              const rampIn = frameIdx - s < 4 ? (0.3 + 0.7 * ((frameIdx - s + 1) / 4)) : 1;
              const rampOut = e - frameIdx < 5 ? (0.2 + 0.8 * ((e - frameIdx + 1) / 5)) : 1;
              return mult * Math.min(rampIn, rampOut);
            }
          }
        }
        return 0;
      }
      return frameIdx >= 4 ? 1 : 0;
    }

    getMoveEffectiveUnits(anim) {
      const fps = Number(anim?.fps) || 12;
      const fc = Math.max(1, Number(anim?.frameCount) || 120);
      const mv = Array.isArray(anim?.moving) ? anim.moving : [];
      if (mv.length > 0) {
        let weightedFrames = 0;
        for (let f = 0; f < fc; f++) {
          weightedFrames += this.getMoveFrameFactor(anim, f);
        }
        if (weightedFrames > 0) return weightedFrames / fps;
      }
      return 0;
    }

    async returnToIdle() {
      this.roaming = false;
      if (this.sleeping) {
        const sl = this.pack?.pools?.sleep;
        if (sl && sl.loop) return this.playAnim(sl.loop, { loop: true, mode: 'sleep-loop', loopRange: sl.loopRange });
        return false;
      }
      if (this.pet.workStatusEnabled && this.pendingReward) {
        const pr = this.pendingReward;
        this.pendingReward = null;
        this.triggerTurnReward(pr.reward, pr.toolCount, pr.durationMs, pr.tokenDelta, true);
        return true;
      }
      if (this.pet.workStatusEnabled && this.pendingHookPhase) {
        const nextPhase = this.pendingHookPhase;
        this.pendingHookPhase = null;
        this.playHookWorkAnim(nextPhase, Date.now());
        return true;
      }
      const activeWork = this.pet.workStatusEnabled && telemetry?.workStatus;
      if (activeWork === 'waiting' || activeWork === 'thinking' || activeWork === 'working') {
        return this.enterWorkPose(activeWork, telemetry, false);
      }
      this.scheduleNextAction();
      const idleId = pickTimed(this.pack?.pools?.idle) || this.pack?.animations?.[0]?.id;
      if (idleId) return this.playAnim(idleId, { loop: true, mode: 'idle' });
      return false;
    }

    async startRoam(manual = false) {
      this.scheduleNextRoam();
      this.scheduleNextAction();
      if ((!manual && (!this.pet.roamEnabled || this.sleeping || this.peeking)) || this.dragging || this.inAir) {
        if (!manual) void this.returnToIdle();
        return false;
      }
      const moveId = pick(this.pack?.pools?.moves);
      if (!moveId) {
        if (!manual) this.triggerRandomCasual();
        return false;
      }
      const anim = this.pack?.byId?.[moveId];
      const { minX, maxX } = this.getEdges();
      const padMin = minX + 18;
      const padMax = Math.max(padMin, maxX - 18);
      const span = Math.max(60, padMax - padMin);
      const baseX = this.peeking
        ? (this.peeking === 'left' ? Math.min(padMax, padMin + 10) : Math.max(padMin, padMax - 10))
        : this.x;
      const leftRoom = Math.max(0, baseX - padMin);
      const rightRoom = Math.max(0, padMax - baseX);
      let dir;
      if (leftRoom < 140 && rightRoom < 140) dir = rightRoom >= leftRoom ? 1 : -1;
      else if (leftRoom < 140) dir = 1;
      else if (rightRoom < 140) dir = -1;
      else dir = Math.random() < 0.5 ? -1 : 1;

      const avail = dir < 0 ? leftRoom : rightRoom;
      const sizeScale = Math.max(0.6, Math.min(1.6, this.spriteH / 220));
      const strideScale = this.getMoveStrideScale(anim);
      const baseStrideSpeed = 48 * sizeScale * strideScale; // foot-matched base walk speed (~48 px/s at 220px height)
      const effUnits = this.getMoveEffectiveUnits(anim);
      const naturalDist = effUnits > 0
        ? baseStrideSpeed * effUnits * (0.88 + Math.random() * 0.24)
        : (180 + Math.random() * 140) * sizeScale;
      const dist = Math.min(Math.max(80, avail * 0.9), Math.min(span * 0.65, naturalDist));
      const target = Math.round(Math.max(padMin, Math.min(padMax, baseX + dir * dist)));
      const actualDist = Math.abs(target - baseX);
      if (actualDist < 24) {
        if (!manual) this.triggerRandomCasual();
        return false;
      }

      if (manual) {
        this.userActionSeq += 1;
        if (this.peeking) this.exitPeek(false);
        if (this.sleeping) this.sleeping = false;
      }

      const nextFacing = target < this.x ? 'left' : 'right';
      const minSpeed = Math.max(10, Math.round(18 * strideScale));
      const maxSpeed = Math.max(24, 72 * sizeScale * Math.max(0.75, strideScale));
      const speed = effUnits > 0
        ? Math.max(minSpeed, Math.min(maxSpeed, actualDist / effUnits))
        : (54 * sizeScale * strideScale);

      const firstMoveF = this.getMoveStartFrame(anim);
      const startFrame = strideScale < 1 && firstMoveF > 14
        ? Math.min(14, firstMoveF - 12)
        : 0;

      // Pause displacement until spritesheet is decoded so the pet never ice-skates while loading
      this.roaming = false;
      this.roamTargetX = target;
      this.roamSpeed = speed;
      const moveSeq = ++this.roamMoveSeq;

      const ok = await this.playAnim(moveId, {
        loop: false,
        mode: 'move',
        facing: nextFacing,
        startFrame,
        onComplete: () => {
          if (this.roamMoveSeq === moveSeq) this.roaming = false;
          void this.returnToIdle();
        }
      });
      if (
        !ok ||
        !alive ||
        this.roamMoveSeq !== moveSeq ||
        (!manual && !this.pet.roamEnabled) ||
        this.dragging ||
        this.sleeping ||
        this.inAir ||
        this.peeking
      ) {
        return false;
      }
      this.roaming = true;
      return true;
    }

    triggerRandomCasual() {
      this.scheduleNextAction();
      if (this.sleeping || this.dragging || this.inAir) return;
      const aid = pickTimed(this.pack?.pools?.casual || []);
      if (!aid) { this.returnToIdle(); return; }
      void this.playAnim(aid, { loop: false, mode: 'casual', onComplete: () => this.returnToIdle() });
    }

    triggerWhisper(customText) {
      if (this.sleeping || this.dragging || this.destroyed) return;
      this.userActionSeq += 1;
      this.cancelRoam(false);
      const aid = pickTimed(this.pack?.pools?.whispers) || pickTimed(this.pack?.pools?.casual);
      if (aid) void this.playAnim(aid, { loop: false, mode: 'whisper', onComplete: () => this.returnToIdle() });
      this.showBubble(customText || pickContextualWhisper(), { title: `💬 ${this.pet.name}`, kind: 'normal' });
    }

    playManual(animId, text) {
      this.userActionSeq += 1;
      if (this.sleeping) this.sleeping = false;
      this.cancelRoam(false);
      void this.playAnim(animId, { loop: false, mode: 'manual', onComplete: () => this.returnToIdle() });
      if (text) this.showBubble(text, { title: `🎬 ${animId}`, kind: 'normal' });
    }

    enterSleep() {
      if (this.sleeping) return;
      const sl = this.pack?.pools?.sleep;
      if (!sl || !sl.loop) {
        this.showBubble('这个角色还没有睡觉动作呢~', { kind: 'normal', durationMs: 4000 });
        return;
      }
      this.userActionSeq += 1;
      this.cancelRoam(false);
      if (this.peeking) this.exitPeek(false);
      this.resetPetRub();
      this.sleeping = true;
      this.poseScheduler?.reset();
      this.lastSleepTapAt = 0;
      this.errorHoldUntil = 0;
      this.nextSleepTalkAt = Date.now() + ((config?.timing?.sleepTalkSec || 45) * 1000);
      this.showBubble(pick(SLEEP_START_LINES), { title: '🌙 睡觉中', kind: 'sleep', durationMs: 5000 });
      if (sl.start && sl.start !== sl.loop) {
        void this.playAnim(sl.start, {
          loop: false,
          mode: 'sleep-start',
          onComplete: () => {
            if (this.sleeping) void this.playAnim(sl.loop, { loop: true, mode: 'sleep-loop', loopRange: sl.loopRange });
          }
        });
      } else {
        void this.playAnim(sl.loop, { loop: true, mode: 'sleep-loop', loopRange: sl.loopRange });
      }
    }

    wakeUp() {
      if (!this.sleeping) return;
      this.userActionSeq += 1;
      this.sleeping = false;
      this.lastSleepTapAt = 0;
      const sl = this.pack?.pools?.sleep;
      this.showBubble(pick(SLEEP_END_LINES), { title: '☀️ 醒啦', kind: 'normal', durationMs: 5000 });
      if (sl && sl.end) {
        void this.playAnim(sl.end, { loop: false, mode: 'sleep-end', onComplete: () => this.returnToIdle() });
      } else {
        this.returnToIdle();
      }
    }

    showBalanceFeedback(quota) {
      if (this.sleeping || !this.pet.balanceEnabled) return;
      this.userActionSeq += 1;
      const q = quota || telemetry?.quota;
      if (!q || !Array.isArray(q.groups) || q.groups.length === 0) {
        this.showBubble('暂未同步到 Antigravity 模型额度~', { title: '💰 模型额度', kind: 'normal', durationMs: 6000 });
        return;
      }
      const gem = q.groups.find((g) => /gemini/i.test(g.label)) || q.groups[0];
      const b5 = gem.buckets.find((b) => b.windowKind === '5h') || gem.buckets[0];
      const rem = b5 ? b5.remainingPct : 100;
      const balAnims = this.pack?.pools?.balance || [];
      if (balAnims.length > 0) {
        const idx = rem >= 85 ? 0 : rem >= 65 ? 1 : rem >= 45 ? 2 : rem >= 25 ? 3 : rem >= 5 ? 4 : 5;
        const chosen = balAnims[Math.min(idx, balAnims.length - 1)];
        if (chosen) void this.playAnim(chosen, { loop: false, mode: 'balance', onComplete: () => this.returnToIdle() });
      }
      const lines = [];
      for (const g of q.groups.slice(0, 2)) {
        const g5 = g.buckets.find((b) => b.windowKind === '5h') || g.buckets[0];
        const gw = g.buckets.find((b) => b.windowKind === 'weekly');
        const shortName = String(g.label || 'Model').replace(/\s*models?\s*/gi, '').trim();
        const parts = [];
        if (g5) parts.push(`5h ${g5.remainingPct}%`);
        if (gw) parts.push(`周 ${gw.remainingPct}%`);
        if (parts.length) lines.push(`${shortName}：${parts.join(' · ')}`);
      }
      this.showBubble(lines.join('\n') || `5h 剩余：${rem}%`, { title: '💰 模型剩余额度', kind: 'normal', durationMs: 9000 });
    }

    async enterWorkPose(st, tel, showNotice = true) {
      if (this.destroyed || !this.pack || !this.pet.workStatusEnabled || this.sleeping || this.dragging) return false;
      const wm = this.pack.pools?.work || {};
      if (st === 'waiting') {
        this.cancelRoam(false);
        this.poseScheduler?.shouldSwitch('waiting', Date.now(), { immediate: true });
        const aid = wm.waiting || pick(this.pack.pools?.clicks);
        const ok = aid ? await this.playAnim(aid, { loop: true, mode: 'work' }) : false;
        if (ok && showNotice && !this.destroyed && this.mode === 'work') {
          this.showBubble(`【${(tel && tel.waitingProject) || '当前项目'}】\n请求铲屎官确认啦！`, {
            title: '⚠️ 等待确认', kind: 'waiting', durationMs: 9000
          });
        }
        return ok;
      } else if (st === 'thinking' || st === 'working') {
        this.cancelRoam(false);
        const candidates = [wm.thinking, wm.working, wm.organizing, this.pack.byId?.['吃Token']?.id, this.pack.byId?.['写代码']?.id].filter(Boolean);
        const unique = [...new Set(candidates)];
        const pool = unique.length > 1 && this.currentAnim ? unique.filter((id) => id !== this.currentAnim.id) : unique;
        const aid = pick(pool) || unique[0];
        const ok = aid
          ? await this.playAnim(aid, {
              loop: false,
              mode: 'work',
              onComplete: () => {
                const cur = telemetry?.workStatus;
                if (!this.destroyed && !this.sleeping && !this.dragging && this.pet.workStatusEnabled && (cur === 'thinking' || cur === 'working')) {
                  void this.enterWorkPose(cur, telemetry, false);
                } else {
                  void this.returnToIdle();
                }
              }
            })
          : false;
        if (ok && showNotice && !this.destroyed && this.mode === 'work') {
          this.showBubble(tel && tel.activeTitle ? `干活中：${tel.activeTitle}` : '正在努力思考干活中…', {
            title: '⚡ 工作中', kind: 'work', durationMs: 7000
          });
        }
        return ok;
      } else if (st === 'done') {
        if (this.isProtectedPlayback()) {
          if (!this.pendingReward) {
            this.pendingReward = { reward: 'done', toolCount: 0, durationMs: 0, tokenDelta: 0 };
          }
          return false;
        }
        this.cancelRoam(false);
        const ok = wm.done
          ? await this.playAnim(wm.done, { loop: false, mode: 'work', onComplete: () => void this.returnToIdle() })
          : await this.returnToIdle();
        if (ok && showNotice && !this.destroyed) {
          this.showBubble(tel && tel.activeTitle ? `「${tel.activeTitle}」搞定啦！` : '本轮任务处理完啦！', {
            title: '✨ 完成啦', kind: 'work', durationMs: 7000
          });
        }
        return ok;
      } else if (st === 'idle' && this.mode === 'work') {
        const loadingNonWork = this.loadingAnim && this.loadingMode && this.loadingMode !== 'work';
        if (loadingNonWork || (!this.loadingAnim && !this.animLoop && this.isMidAnimation())) {
          this.pendingHookPhase = null;
          this.lastHookPhaseAt = 0;
          return false;
        }
        return this.returnToIdle();
      }
      return false;
    }

    handleWorkStatus(tel, force = false) {
      if (!tel || !this.pack || !this.pet.workStatusEnabled || this.sleeping) return Promise.resolve(false);
      const now = Date.now();
      if (!force && this.mode === 'error' && now < this.errorHoldUntil) return Promise.resolve(false);
      const st = tel.workStatus || 'idle';
      if (!force && st === 'done' && now < this.turnRewardUntil) {
        this.lastWorkStatus = 'done';
        return Promise.resolve(false);
      }
      if (!force && (st === 'thinking' || st === 'working') && this.isProtectedPlayback()) {
        this.lastWorkStatus = st;
        return Promise.resolve(false);
      }
      if (!force && (st === 'thinking' || st === 'working') && this.mode === 'work' && now - this.lastHookPhaseAt < 15000) {
        this.lastWorkStatus = st;
        return Promise.resolve(false);
      }
      if (!force && st === this.lastWorkStatus && (st === 'idle' || this.mode === 'work')) return Promise.resolve(false);
      this.lastWorkStatus = st;
      if (this.dragging) return Promise.resolve(false);
      return this.enterWorkPose(st, tel, true);
    }

    async loadPack(packId, isSwitch = false) {
      if (this.destroyed) return;
      const switchSeq = ++this.packLoadSeq;
      this.playSeq += 1;
      this.onAnimComplete = null;
      this.loadingAnim = true;
      this.loadingMode = 'pack-switch';
      this.cancelRoam(false);
      this.stopAudio();
      if (isSwitch) {
        this.showBubble(`正在拉取「${this.pet.name}」素材…`, { title: '🎭 换装中', kind: 'normal', durationMs: 12000 });
      }
      try {
        const p = await fetchPack(packId);
        if (!alive || this.destroyed || switchSeq !== this.packLoadSeq) return;
        this.pack = p;
        this.lastDrawFrame = -1;
        this.lastWorkStatus = 'idle';
        this.pendingHookPhase = null;
        this.pendingReward = null;
        this.lastHookPhase = '';
        this.lastHookPhaseAt = 0;
        this.errorHoldUntil = 0;
        this.turnRewardUntil = 0;
        this.mode = 'idle';
        this.loadingMode = '';
        this.poseScheduler?.reset();

        // If pet was sleeping but the new pack lacks a sleep loop, wake cleanly so loadingAnim never deadlocks
        if (this.sleeping && !p.pools?.sleep?.loop) {
          this.sleeping = false;
        }

        const userSeq0 = this.userActionSeq;
        const initPlaySeq = this.playSeq;
        const shouldAbortInit = () => {
          if (!alive || this.destroyed || switchSeq !== this.packLoadSeq) return true;
          if (this.userActionSeq !== userSeq0) {
            if (this.playSeq === initPlaySeq) {
              this.loadingAnim = false;
              this.loadingMode = '';
            }
            return true;
          }
          return false;
        };
        const curWork = telemetry && telemetry.workStatus;
        let rendered = false;
        if (!this.sleeping && !this.dragging && this.pet.workStatusEnabled && curWork && curWork !== 'idle') {
          rendered = await this.handleWorkStatus(telemetry, true);
        }
        if (shouldAbortInit()) return;
        if (!rendered) {
          rendered = await this.returnToIdle();
        }
        if (shouldAbortInit()) return;
        if (!rendered) {
          const fallbackIdle = pick(p.pools?.idle) || p.animations?.[0]?.id;
          if (fallbackIdle) rendered = await this.playAnim(fallbackIdle, { loop: true, mode: 'idle' });
        }
        if (shouldAbortInit()) return;
        if (!rendered) {
          this.loadingAnim = false;
          this.loadingMode = '';
          return;
        }

        if (isSwitch) {
          this.squish(200);
          spawnParticles(this.x + this.spriteW / 2, this.y + this.spriteH * 0.35, 5);
          this.showBubble(`换装完成！现在是 ${this.pet.name} 啦~`, { title: '✨ 切换成功', kind: 'normal', durationMs: 4500 });
        } else if (!this.pet.workStatusEnabled || !curWork || curWork === 'idle') {
          this.showBubble(getOnlineLine(this.pet.pack, this.pet.name), { title: '🐾 上线啦', kind: 'normal', durationMs: 5000 });
        }
      } catch {
        if (!this.destroyed && switchSeq === this.packLoadSeq) {
          this.loadingAnim = false;
          this.loadingMode = '';
          this.showBubble('切换角色包失败，请检查网络后重试~', { title: '⚠️ 切换失败', kind: 'waiting', durationMs: 5000 });
        }
      }
    }

    updateConfig(nextPet) {
      const packChanged = this.pet.pack !== nextPet.pack;
      const sizeChanged = this.pet.size !== nextPet.size;
      const roamTurnedOn = !this.pet.roamEnabled && nextPet.roamEnabled;
      const roamTurnedOff = this.pet.roamEnabled && !nextPet.roamEnabled;
      this.pet = nextPet;
      if (this.audioEl) {
        if (!nextPet.soundEnabled) this.stopAudio();
        else this.audioEl.volume = nextPet.soundVolume ?? 0.65;
      }
      if (sizeChanged) this.applySize(nextPet.size);
      if (roamTurnedOn) this.nextRoamAt = Math.min(this.nextRoamAt, Date.now() + 2500);
      if (roamTurnedOff) this.cancelRoam(true);
      if (packChanged) void this.loadPack(nextPet.pack, true);
    }

    step(dtMs, dt, wall) {
      // 1. Physics
      if (this.inAir && !this.dragging) {
        const phys = config?.physics || {};
        const grav = Number(phys.gravity ?? 1450);
        const bounce = Number(phys.bounce ?? 0.56);
        const friction = Number(phys.friction ?? 0.9);
        const topBounce = phys.topBounce !== false;

        this.vy += grav * dt;
        this.x += this.vx * dt;
        this.y += this.vy * dt;

        const { minX, maxX, minY, maxY } = this.getEdges();
        let impactSpeed = 0;
        if (this.x < minX) {
          this.x = minX;
          impactSpeed = Math.max(impactSpeed, Math.abs(this.vx));
          this.vx = Math.abs(this.vx) * bounce;
        } else if (this.x > maxX) {
          this.x = maxX;
          impactSpeed = Math.max(impactSpeed, Math.abs(this.vx));
          this.vx = -Math.abs(this.vx) * bounce;
        }
        if (this.y < minY && topBounce) {
          this.y = minY;
          impactSpeed = Math.max(impactSpeed, Math.abs(this.vy));
          this.vy = Math.abs(this.vy) * bounce;
        }
        if (this.y >= maxY) {
          this.y = maxY;
          if (Math.abs(this.vy) > 95) {
            impactSpeed = Math.max(impactSpeed, Math.abs(this.vy));
            this.vy = -Math.abs(this.vy) * bounce;
            this.vx *= friction;
            this.squish(140);
          } else {
            this.vy = 0;
            this.vx *= Math.pow(friction, dt * 15);
            if (Math.abs(this.vx) < 18) {
              this.vx = 0;
              this.inAir = false;
            }
          }
        } else if (grav === 0) {
          const damp = Math.pow(friction, dt * 12);
          this.vx *= damp;
          this.vy *= damp;
          if (Math.hypot(this.vx, this.vy) < 18) {
            this.vx = 0;
            this.vy = 0;
            this.inAir = false;
          }
        }
        if (impactSpeed > 650 && phys.impactAnim !== false && !this.sleeping && this.mode !== 'impact') {
          const imp = pick(this.pack?.pools?.impacts);
          if (imp) void this.playAnim(imp, { loop: false, mode: 'impact', onComplete: () => this.returnToIdle() });
        }
        this.syncTransform();
      }

      // 2. Roaming (frame-accurate eased stride synced with animation moving window)
      if (this.roaming && !this.dragging && !this.inAir && !this.sleeping && !this.peeking) {
        if (this.mode !== 'move' || !this.currentAnim) {
          this.roaming = false;
        } else {
          const factor = this.getMoveFrameFactor(this.currentAnim, this.frameIndex);
          if (factor > 0) {
            const diff = this.roamTargetX - this.x;
            const stepX = this.roamSpeed * factor * dt;
            if (Math.abs(diff) <= stepX) {
              this.x = this.roamTargetX;
              this.roaming = false;
              this.syncTransform();
              // Let non-loop move animation finish naturally via onComplete instead of hard-cutting mid-clip
              if (this.animLoop) {
                void this.returnToIdle();
              }
            } else {
              this.x += Math.sign(diff) * stepX;
              this.facing = diff < 0 ? 'left' : 'right';
              this.syncTransform();
            }
          }
        }
      }

      // 3. Scheduler
      if (this.pack && !this.dragging && !this.inAir && !this.loadingAnim) {
        if (this.sleeping) {
          if (wall >= this.nextSleepTalkAt) {
            this.nextSleepTalkAt = wall + ((config?.timing?.sleepTalkSec || 45) * 1000);
            this.showBubble(pick(SLEEP_TALK_LINES), { title: '💤 梦话', kind: 'sleep', durationMs: 5000 });
          }
        } else if (this.mode === 'idle') {
          const liveWork = this.pet.workStatusEnabled && telemetry?.workStatus;
          const canScheduleIdle = !this.isMidAnimation() || this.idleLoopJustWrapped;
          if (this.idleLoopJustWrapped) this.idleLoopJustWrapped = false;
          if (liveWork === 'waiting' || liveWork === 'thinking' || liveWork === 'working') {
            if (this.lastWorkStatus !== liveWork) {
              this.handleWorkStatus(telemetry, true);
            }
          } else if (!canScheduleIdle) {
            // Wait until the current long idle animation wraps a full loop before triggering roam/whisper/casual
          } else if (this.pet.balanceEnabled && wall >= this.nextBalanceAt && telemetry?.quota) {
            this.nextBalanceAt = wall + ((config?.timing?.balanceSec || 900) * 1000);
            this.showBalanceFeedback(telemetry.quota);
          } else if (this.pet.roamEnabled && !this.peeking && wall >= this.nextRoamAt) {
            void this.startRoam(false);
          } else if (this.pet.whisperEnabled && wall >= this.nextWhisperAt) {
            this.nextWhisperAt = this.computeNextWhisperAt(wall);
            this.triggerWhisper();
          } else if (this.nextActionAt > 0 && wall >= this.nextActionAt) {
            this.scheduleNextAction();
            if (this.peeking) {
              this.triggerRandomCasual();
            } else {
              const r = Math.random();
              if (r < 0.72) this.triggerRandomCasual();
              else {
                const rawTurns = Array.isArray(this.pack?.pools?.turn) ? this.pack.pools.turn : [];
                const movesSet = !this.pet.roamEnabled && Array.isArray(this.pack?.pools?.moves)
                  ? new Set(this.pack.pools.moves)
                  : null;
                const turnPool = movesSet ? rawTurns.filter((id) => !movesSet.has(id)) : rawTurns;
                const turnId = pick(turnPool);
                if (turnId) void this.playAnim(turnId, { loop: false, mode: 'casual', onComplete: () => this.returnToIdle() });
                else this.triggerRandomCasual();
              }
            }
          }
        }
      }

      // 4. Dirty-checked 12fps Canvas draw
      if (this.currentAnim && this.currentImg) {
        const anim = this.currentAnim;
        const fc = Math.max(1, Number(anim.frameCount) || 1);
        const frameDur = 1000 / (anim.fps || 12);
        this.frameAccumMs += dtMs;
        const stopFrame = Math.max(
          0,
          !this.animLoop && this.animEndFrame >= 0
            ? Math.min(fc - 1, this.animEndFrame)
            : fc - 1
        );
        while (this.frameAccumMs >= frameDur) {
          this.frameAccumMs -= frameDur;
          this.frameIndex += 1;
          if (this.animLoop && this.animLoopRange) {
            if (this.frameIndex > this.animLoopRange[1]) {
              this.frameIndex = this.animLoopRange[0];
              if (this.mode === 'idle') this.idleLoopJustWrapped = true;
            }
          } else if (this.animLoop) {
            if (this.frameIndex >= fc) {
              this.frameIndex = 0;
              if (this.mode === 'idle') this.idleLoopJustWrapped = true;
            }
          } else if (this.frameIndex > stopFrame) {
            this.frameIndex = stopFrame;
            const cb = this.onAnimComplete;
            this.onAnimComplete = null;
            if (cb) { cb(); break; }
          }
        }
        const needFlip = this.facing !== (anim.facing || 'left') && this.mode === 'move';
        const curPackId = this.pack?.id || '';
        if (
          this.currentAnim === anim &&
          (this.lastDrawFrame !== this.frameIndex ||
            this.lastDrawFlip !== needFlip ||
            this.lastDrawAnimId !== anim.id ||
            this.lastDrawPackId !== curPackId)
        ) {
          this.drawFrame(anim, this.currentImg, this.frameIndex, needFlip);
        }
      }
    }

    destroy() {
      this.destroyed = true;
      this.packLoadSeq += 1;
      this.playSeq += 1;
      this.onAnimComplete = null;
      this.cancelRoam(false);
      if (draggingActor === this) draggingActor = null;
      this.resetPetRub();
      if (this.shockTimer) { clearTimeout(this.shockTimer); this.shockTimer = null; }
      if (this.squishTimer) { clearTimeout(this.squishTimer); this.squishTimer = null; }
      this.stopAudio();
      this.hideBubble();
      this.el.remove();
    }
  }

  function resolveCollisions(wall) {
    if (!config?.physics?.petCollision || actors.size < 2) return;
    const list = [...actors.values()];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.dragging || a.sleeping || a.peeking || wall - a.lastHitAt < 450) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.dragging || b.sleeping || b.peeking || wall - b.lastHitAt < 450) continue;
        const aCx = a.x + a.spriteW / 2;
        const aCy = a.y + a.spriteH / 2;
        const bCx = b.x + b.spriteW / 2;
        const bCy = b.y + b.spriteH / 2;
        const minDist = (a.spriteH + b.spriteH) * 0.30;
        const dx = aCx - bCx;
        const dy = aCy - bCy;
        let dist = Math.hypot(dx, dy);
        if (dist < minDist) {
          const nx = dist > 0.5 ? dx / dist : (a.id < b.id ? -1 : 1);
          const ny = dist > 0.5 ? dy / dist : -0.15;
          if (dist <= 0.5) dist = 1;
          const rvx = a.vx - b.vx;
          const rvy = a.vy - b.vy;
          const relNorm = rvx * nx + rvy * ny;
          const effRel = relNorm < 0 ? relNorm : -140;
          const mA = a.spriteH * a.spriteH;
          const mB = b.spriteH * b.spriteH;
          const e = config.physics.bounce || 0.56;
          const impJ = (-(1 + e) * effRel) / (1 / mA + 1 / mB);
          const push = (minDist - dist) * 0.52;
          a.x += nx * push; a.y += ny * push;
          b.x -= nx * push; b.y -= ny * push;
          a.vx += (impJ / mA) * nx; a.vy += (impJ / mA) * ny;
          b.vx -= (impJ / mB) * nx; b.vy -= (impJ / mB) * ny;
          a.cancelRoam(false); b.cancelRoam(false);
          a.inAir = true; b.inAir = true;
          a.lastHitAt = wall; b.lastHitAt = wall;
          a.squish(150); b.squish(150);
          a.syncTransform(); b.syncTransform();
        }
      }
    }
  }

  function syncActors() {
    if (!config) return;
    const vis = config.desktopVisible !== false;
    stageEl.classList.toggle('is-hidden', !vis);
    if (!vis) cancelDrag();
    const activePets = (config.pets || []).filter((p) => p.enabled !== false);
    const ids = new Set(activePets.map((p) => p.id));

    for (const [id, actor] of actors.entries()) {
      if (!ids.has(id)) {
        actor.destroy();
        actors.delete(id);
      }
    }
    for (const pet of activePets) {
      if (actors.has(pet.id)) {
        actors.get(pet.id).updateConfig(pet);
      } else {
        actors.set(pet.id, new PetActor(pet));
      }
    }
    if (vis && !document.hidden) ensureLoop();
    else stopLoop();
  }

  // ---- Pixel-exact hit detection on document capture phase (100% click-through on transparent pixels) ----
  function hitTestActor(clientX, clientY) {
    if (!config || config.desktopVisible === false) return null;
    const list = [...actors.values()].reverse();
    for (const actor of list) {
      if (actor.isOpaqueAt(clientX, clientY)) return actor;
    }
    return null;
  }

  function cancelDrag() {
    if (!draggingActor) return;
    const a = draggingActor;
    draggingActor = null;
    a.dragging = false;
    a.dragMoved = false;
    a.draggedFromPeek = null;
    if (!a.sleeping) a.returnToIdle();
  }

  const onMouseDown = (e) => {
    if (menuEl && !menuEl.contains(e.target)) closeContextMenu();
    if (e.button !== 0) return;
    if (menuEl && menuEl.contains(e.target)) return;
    const hit = hitTestActor(e.clientX, e.clientY);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    draggingActor = hit;
    hit.cancelRoam(false);
    hit.resetPetRub();
    hit.dragging = true;
    hit.dragMoved = false;
    hit.inAir = false;
    hit.vx = 0;
    hit.vy = 0;
    hit.dragStartX = e.clientX;
    hit.dragStartY = e.clientY;
    hit.dragOrigX = hit.x;
    hit.dragOrigY = hit.y;
    hit.draggedFromPeek = hit.peeking || null;
    hit.dragSamples = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
    hit.squish(120);
  };

  const onMouseMove = (e) => {
    if (lastMousePosX < 0 || Math.hypot(e.clientX - lastMousePosX, e.clientY - lastMousePosY) >= 4) {
      lastMousePosX = e.clientX;
      lastMousePosY = e.clientY;
      lastMouseMoveAt = Date.now();
    }
    if (!draggingActor) {
      if (menuEl || e.buttons !== 0 || !config || config.desktopVisible === false) return;
      const nowMs = Date.now();
      if (nowMs - lastHoverCheckAt < 55) return;
      lastHoverCheckAt = nowMs;
      for (const actor of actors.values()) {
        actor.handleHeadRub(e.clientX, e.clientY, nowMs);
      }
      return;
    }
    if ((e.buttons & 1) === 0) { cancelDrag(); return; }
    const a = draggingActor;
    const dx = e.clientX - a.dragStartX;
    const dy = e.clientY - a.dragStartY;
    if (!a.dragMoved && Math.hypot(dx, dy) >= 6) {
      a.dragMoved = true;
      if (a.peeking) {
        const wasSide = a.peeking;
        a.peeking = null;
        a.el.classList.remove('is-peeking-left', 'is-peeking-right');
        a.wrapEl.classList.remove('is-peeking-left', 'is-peeking-right');
        const { minX, maxX } = a.getEdges();
        a.dragOrigX = wasSide === 'left' ? Math.min(maxX, minX + 24) : Math.max(minX, maxX - 24);
        a.dragStartX = e.clientX;
        a.dragStartY = e.clientY;
      }
      if (!a.sleeping) {
        a.userActionSeq += 1;
        const dragId = pick(a.pack?.pools?.drag);
        if (dragId) void a.playAnim(dragId, { loop: true, mode: 'drag' });
      }
    }
    if (!a.dragMoved) return;
    a.x = a.dragOrigX + (e.clientX - a.dragStartX);
    a.y = a.dragOrigY + (e.clientY - a.dragStartY);
    a.clampToViewport();
    a.syncTransform();
    const now = performance.now();
    a.dragSamples.push({ x: e.clientX, y: e.clientY, t: now });
    while (a.dragSamples.length > 2 && now - a.dragSamples[0].t > 110) a.dragSamples.shift();
  };

  const onMouseUp = (e) => {
    if (!draggingActor) return;
    e.preventDefault();
    e.stopPropagation();
    suppressClickUntil = Date.now() + 350;
    const a = draggingActor;
    draggingActor = null;
    a.dragging = false;
    if (!a.dragMoved) {
      const nowClick = Date.now();
      if (a.peeking) {
        a.exitPeek(true);
      } else if (a.sleeping) {
        if (nowClick - a.lastSleepTapAt <= 3600) {
          a.lastSleepTapAt = 0;
          sfxPlayer.play('pet');
          a.wakeUp();
        } else {
          a.lastSleepTapAt = nowClick;
          a.squish(150);
          sfxPlayer.play('poke');
          a.showBubble(pickQuote('sleepMumble', SLEEP_MUMBLE_WAKE_LINES), {
            title: '💤 迷糊梦话（再点一下叫醒）', kind: 'sleep', durationMs: 3600
          });
        }
      } else {
        a.pokeTimestamps = a.pokeTimestamps.filter((t) => nowClick - t <= 6000);
        a.pokeTimestamps.push(nowClick);
        const isWorking = a.mode === 'work';
        const poutThreshold = isWorking ? 3 : 5;
        if (a.pokeTimestamps.length >= poutThreshold) {
          a.pokeTimestamps = [];
          a.triggerPout();
          return;
        }
        a.squish(220);
        sfxPlayer.play('poke');
        spawnParticles(e.clientX, e.clientY, 4);
        if (isWorking) {
          a.showBubble(pickQuote('busyPoke', BUSY_POKE_LINES), { title: `⚡ ${a.pet.name}`, kind: 'work', durationMs: 3200 });
          if (!a.animLoop && !a.onAnimComplete && a.currentAnim && a.frameIndex >= Math.max(0, (a.currentAnim.frameCount || 1) - 1)) {
            void a.returnToIdle();
          }
        } else {
          a.userActionSeq += 1;
          const clickId = pick(a.pack?.pools?.clicks);
          if (clickId) void a.playAnim(clickId, { loop: false, mode: 'click', onComplete: () => a.returnToIdle() });
          a.showBubble(pickQuote('click', CLICK_LINES), { title: `🐾 ${a.pet.name}`, kind: 'normal', durationMs: 4500 });
        }
      }
      return;
    }
    const phys = config?.physics || { throwPower: 1.0 };
    let vx = 0, vy = 0;
    if (a.dragSamples.length >= 2) {
      const first = a.dragSamples[0];
      const last = a.dragSamples[a.dragSamples.length - 1];
      const dt = Math.max(0.016, (last.t - first.t) / 1000);
      vx = ((last.x - first.x) / dt) * (phys.throwPower || 1.0);
      vy = ((last.y - first.y) / dt) * (phys.throwPower || 1.0);
    }
    const { minX, maxX } = a.getEdges();
    const fromSide = a.draggedFromPeek;
    a.draggedFromPeek = null;
    if (!a.sleeping && Math.abs(vx) < 280 && Math.abs(vy) < 420) {
      if (a.x <= minX + 18 && fromSide !== 'left') {
        a.enterPeek('left');
        return;
      }
      if (a.x >= maxX - 18 && fromSide !== 'right') {
        a.enterPeek('right');
        return;
      }
    }
    a.vx = Math.max(-2400, Math.min(2400, vx));
    a.vy = Math.max(-2400, Math.min(2400, vy));
    a.inAir = true;
    if (!a.sleeping) a.returnToIdle();
  };

  const onClickCapture = (e) => {
    if (menuEl && menuEl.contains(e.target)) return;
    if (Date.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickUntil = 0;
    }
  };

  const onContextMenu = (e) => {
    const hit = hitTestActor(e.clientX, e.clientY);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    openContextMenu(hit, e.clientX, e.clientY);
  };

  const onResize = () => {
    for (const actor of actors.values()) {
      actor.clampToViewport();
      actor.syncTransform();
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') closeContextMenu();
  };

  const onVisChange = () => {
    if (document.hidden) {
      cancelDrag();
      stopLoop();
    } else if (config && config.desktopVisible !== false) {
      ensureLoop();
    }
  };

  document.addEventListener('mousedown', onMouseDown, true);
  window.addEventListener('mousemove', onMouseMove, true);
  window.addEventListener('mouseup', onMouseUp, true);
  document.addEventListener('click', onClickCapture, true);
  document.addEventListener('contextmenu', onContextMenu, true);
  window.addEventListener('resize', onResize);
  window.addEventListener('blur', cancelDrag);
  window.addEventListener('keydown', onKeyDown);
  document.addEventListener('visibilitychange', onVisChange);

  // ---- Main Loop (adaptive: 60fps during motion, ~25fps when all actors are idle to align cleanly with 12fps sprites) ----
  const IDLE_TICK_MS = 40;
  function stopLoop() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  }
  function ensureLoop() {
    if (!alive || rafId || document.hidden || (config && config.desktopVisible === false)) return;
    lastTs = performance.now();
    rafId = requestAnimationFrame(tick);
  }
  function tick(now) {
    rafId = 0;
    if (!alive || document.hidden || (config && config.desktopVisible === false)) return;
    let hasMotion = false;
    for (const actor of actors.values()) {
      if (actor.inAir || actor.roaming || actor.dragging) {
        hasMotion = true;
        break;
      }
    }
    const elapsed = now - lastTs;
    if (!hasMotion && elapsed < IDLE_TICK_MS) {
      rafId = requestAnimationFrame(tick);
      return;
    }
    const dtMs = hasMotion ? Math.min(50, Math.max(1, elapsed)) : Math.min(120, Math.max(1, elapsed));
    const dt = dtMs / 1000;
    lastTs = now;
    const wall = Date.now();
    for (const actor of actors.values()) actor.step(dtMs, dt, wall);
    if (hasMotion) resolveCollisions(wall);
    rafId = requestAnimationFrame(tick);
  }

  // ---- SSE Connection ----
  function handleCommand(cmd) {
    if (!cmd || !cmd.action) return;
    if (cmd.action === 'shutdown') {
      unmount();
      return;
    }
    if (cmd.action === 'notify') {
      try {
        if (typeof Notification === 'function' && Notification.permission === 'granted') {
          new Notification(cmd.title || '桌宠提醒', { body: cmd.body || '' });
        }
      } catch {}
      return;
    }
    if (cmd.action === 'compaction') {
      sfxPlayer.play('compaction');
      return;
    }
    for (const [id, actor] of actors.entries()) {
      if (cmd.petId && cmd.petId !== id) continue;
      if (cmd.action === 'play' && cmd.animId) actor.playManual(cmd.animId, cmd.text);
      else if (cmd.action === 'say' && cmd.text) {
        actor.showBubble(cmd.text, {
          title: cmd.title || `💬 ${actor.pet.name}`,
          kind: cmd.kind === 'waiting' ? 'waiting' : 'normal'
        });
      } else if (cmd.action === 'whisper') actor.triggerWhisper(cmd.text);
      else if (cmd.action === 'sleep') actor.enterSleep();
      else if (cmd.action === 'wake') actor.wakeUp();
      else if (cmd.action === 'roam-now') void actor.startRoam(true);
      else if (cmd.action === 'toggle-peek') actor.togglePeek();
      else if (cmd.action === 'reset-pos') actor.resetPosition();
      else if (cmd.action === 'hook-error') actor.triggerHookError(cmd.toolName, cmd.error);
      else if (cmd.action === 'hook-phase') actor.triggerHookPhase(cmd.phase, cmd.toolName, cmd.hadError);
      else if (cmd.action === 'hook-turn-complete') actor.triggerTurnReward(cmd.reward, cmd.toolCount, cmd.durationMs, cmd.tokenDelta);
      else if (cmd.action === 'reset-hype') actor.triggerResetHype(cmd.refilled);
      else if (cmd.action === 'hook-session-start') {
        if (!actor.sleeping && actor.pet.workStatusEnabled) {
          actor.showBubble(pickQuote('sessionStart', HOOK_SESSION_LINES), { title: `🐾 ${actor.pet.name}`, kind: 'normal', durationMs: 4500 });
        }
      }
      else if (cmd.action === 'check-balance') actor.showBalanceFeedback(cmd.quota);
      else if (cmd.action === 'check-weather' && cmd.weather) {
        const w = cmd.weather;
        actor.showBubble(`${w.icon} ${w.city} · ${w.weatherText}\n气温 ${w.temp}°C（体感 ${w.feelsLike}°C）\n湿度 ${w.humidity}% · 风速 ${w.windSpeed} km/h`, {
          title: '🌤️ 实时天气', kind: 'normal', durationMs: 10000
        });
      }
    }
  }

  // ---- Composer Token/s Indicator (mounted inside our own #agy-dsh-pet-stage, anchored 4px left of 极速; zero React DOM mutation) ----
  const tokenSpeedWidget = typeof petMods.createTokenSpeedWidget === 'function'
    ? petMods.createTokenSpeedWidget({ STAGE_ID, TPS_BADGE_ID, getAlive: () => alive, getConfig: () => config, apiGet })
    : { init: () => {}, onTelemetry: () => {}, onConfig: () => {}, destroy: () => {} };

  function connectSSE() {
    if (!alive) return;
    if (eventSource) { try { eventSource.close(); } catch {} eventSource = null; }
    const sseUrl = API_TOKEN
      ? `${SERVER_URL}/api/events?token=${encodeURIComponent(API_TOKEN)}`
      : `${SERVER_URL}/api/events`;
    const es = new EventSource(sseUrl);
    eventSource = es;
    const safeJson = (raw) => { try { return JSON.parse(raw); } catch { return null; } };
    es.addEventListener('init', (e) => {
      const d = safeJson(e.data);
      if (!d) return;
      config = d.config;
      telemetry = d.telemetry;
      if (d.customQuotes) customQuotes = d.customQuotes;
      syncActors();
      tokenSpeedWidget.onConfig();
      tokenSpeedWidget.onTelemetry(telemetry);
      for (const a of actors.values()) a.handleWorkStatus(telemetry);
    });
    es.addEventListener('custom-quotes', (e) => {
      const d = safeJson(e.data);
      if (d) customQuotes = d;
    });
    es.addEventListener('config', (e) => {
      const d = safeJson(e.data);
      if (!d) return;
      config = d;
      syncActors();
      tokenSpeedWidget.onConfig();
    });
    es.addEventListener('telemetry', (e) => {
      const d = safeJson(e.data);
      if (!d) return;
      telemetry = d;
      tokenSpeedWidget.onTelemetry(telemetry);
      for (const a of actors.values()) a.handleWorkStatus(telemetry);
    });
    es.addEventListener('command', (e) => {
      const d = safeJson(e.data);
      if (d) handleCommand(d);
    });
    es.onerror = () => {
      try { es.close(); } catch {}
      eventSource = null;
      if (alive && !reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connectSSE();
        }, 2500);
      }
    };
  }

  // ---- Surgical "新" / "New" badge tagger for native model selector (zero DOM mutation) ----
  const modelMenuEnhancer = (() => {
    let obs = null;
    function scanPanel(root) {
      if (!root || typeof root.querySelectorAll !== 'function') return;
      const panel = root.matches && root.matches('[data-testid="model-selector-panel"]')
        ? root
        : root.querySelector('[data-testid="model-selector-panel"]');
      if (!panel) return;
      const badges = panel.querySelectorAll(
        '[data-testid="model-selector-effort-group-row"] > span:first-child > div.rounded-full,' +
        '[data-testid="model-selector-orchestrator"] > span:first-child > div.rounded-full'
      );
      for (const el of badges) {
        const txt = String(el.textContent || '').trim();
        if (/^(新|new)$/i.test(txt)) {
          el.setAttribute('data-agypet-new-badge', '1');
        }
      }
    }
    function init() {
      scanPanel(document.body);
      if (typeof MutationObserver !== 'function') return;
      obs = new MutationObserver((muts) => {
        for (const m of muts) {
          for (const n of m.addedNodes) {
            if (n && n.nodeType === 1) scanPanel(n);
          }
        }
      });
      obs.observe(document.body, { childList: true, subtree: false });
    }
    function destroy() {
      if (obs) { obs.disconnect(); obs = null; }
      for (const el of document.querySelectorAll('[data-agypet-new-badge="1"]')) {
        el.removeAttribute('data-agypet-new-badge');
      }
    }
    return { init, destroy };
  })();

  function unmount() {
    alive = false;
    stopLoop();
    closeContextMenu();
    sfxPlayer.destroy();
    tokenSpeedWidget.destroy();
    modelMenuEnhancer.destroy();
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (eventSource) { try { eventSource.close(); } catch {} eventSource = null; }
    document.removeEventListener('mousedown', onMouseDown, true);
    window.removeEventListener('mousemove', onMouseMove, true);
    window.removeEventListener('mouseup', onMouseUp, true);
    document.removeEventListener('click', onClickCapture, true);
    document.removeEventListener('contextmenu', onContextMenu, true);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('blur', cancelDrag);
    window.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('visibilitychange', onVisChange);
    for (const actor of actors.values()) actor.destroy();
    actors.clear();
    stageEl.remove();
    styleEl.remove();
    if (window.__AGY_DSH_PET_INSTANCE__ && window.__AGY_DSH_PET_INSTANCE__.buildId === BUILD_ID) {
      window.__AGY_DSH_PET_INSTANCE__.alive = false;
    }
  }

  window.__AGY_DSH_PET_UNMOUNT__ = unmount;
  window.__AGY_DSH_PET_INSTANCE__ = { alive: true, serverUrl: SERVER_URL, buildId: BUILD_ID };
  tokenSpeedWidget.init();
  modelMenuEnhancer.init();
  connectSSE();
})();

