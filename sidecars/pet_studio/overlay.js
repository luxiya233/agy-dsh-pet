(() => {
  'use strict';

  const STAGE_ID = 'agy-dsh-pet-stage';
  const STYLE_ID = 'agy-dsh-pet-style';
  const MENU_ID = 'agy-dsh-pet-ctxmenu';

  // Clean up any previous hot-reloaded instance first
  if (typeof window.__AGY_DSH_PET_UNMOUNT__ === 'function') {
    try { window.__AGY_DSH_PET_UNMOUNT__(); } catch {}
  }

  const boot = window.__AGY_DSH_PET_BOOT__ || {};
  const SERVER_URL = String(boot.serverUrl || '').replace(/\/+$/, '');
  const API_TOKEN = String(boot.token || '');
  const BUILD_ID = String(boot.buildId || '1');
  if (!SERVER_URL || !document.body) return;

  const MAX_SHEET_CACHE = 4;
  const WHISPER_LINES = [
    '今天也要好好写代码哦，别偷偷摸鱼~',
    '嗯哼…中午到底吃什么好呢？',
    '盯屏幕太久啦，记得眨眨眼喝口水！',
    '我帮你盯着报错呢，放心干活吧。',
    '感觉 Token 正在散发香喷喷的味道…',
    '要是有棘手的 Bug，让我一起想想办法？',
    '伸个大懒腰——今天状态很不错嘛！',
    '鼠标晃来晃去的，是想戳我玩吗？'
  ];
  const SLEEP_START_LINES = ['呼哇…困了，先眯一小会儿…', '我先睡啦，有急事再叫我…'];
  const SLEEP_TALK_LINES = ['呼噜…别抢我的小鱼干…', 'zzZ…编译全绿…没有 Bug…', '嗯呢…再睡五分钟…', 'zzZ…好多香喷喷的 Token…'];
  const SLEEP_END_LINES = ['哈啊——睡醒啦！继续开工！', '唔嗯？精神满格复活！'];
  const CLICK_LINES = ['干嘛戳我呀！', '嘿嘿，再摸一下头~', '被你发现我在偷偷发呆了！', '能量 +10%，元气满满！'];

  // ---- Inject isolated styles ----
  const styleEl = document.createElement('style');
  styleEl.id = STYLE_ID;
  styleEl.textContent = `
    #${STAGE_ID} {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 2147482800;
      overflow: hidden;
      font-family: "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif;
    }
    #${STAGE_ID}.is-hidden { display: none !important; }
    .agypet-actor {
      position: fixed;
      left: 0;
      top: 0;
      pointer-events: none;
      will-change: transform;
    }
    .agypet-sprite-wrap {
      position: relative;
      transform-origin: 50% 100%;
      transition: transform 0.14s cubic-bezier(0.34, 1.56, 0.64, 1);
      pointer-events: none;
    }
    .agypet-sprite-wrap.is-squish { transform: scaleX(1.1) scaleY(0.88); }
    .agypet-canvas {
      display: block;
      pointer-events: none;
      filter: drop-shadow(0 6px 12px rgba(15, 16, 42, 0.25));
    }
    .agypet-bubble {
      position: absolute;
      left: 50%;
      bottom: calc(100% - 14px);
      transform: translateX(-50%) translateY(6px) scale(0.92);
      max-width: 240px;
      min-width: 108px;
      padding: 8px 13px;
      border-radius: 16px;
      background: rgba(255, 255, 255, 0.96);
      color: #1e293b;
      border: 2.5px solid #4c4696;
      box-shadow: 0 6px 20px rgba(24, 24, 58, 0.22);
      font-size: 12.5px;
      line-height: 1.45;
      text-align: center;
      word-break: break-word;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.2s ease, transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1);
      z-index: 20;
    }
    .agypet-bubble.is-open {
      opacity: 1;
      pointer-events: auto;
      transform: translateX(-50%) translateY(0) scale(1);
      cursor: pointer;
    }
    .agypet-bubble::after {
      content: '';
      position: absolute;
      left: 50%;
      bottom: -8px;
      transform: translateX(-50%) rotate(45deg);
      width: 12px;
      height: 12px;
      background: rgba(255, 255, 255, 0.96);
      border-right: 2.5px solid #4c4696;
      border-bottom: 2.5px solid #4c4696;
    }
    .agypet-bubble[data-kind="waiting"] {
      background: rgba(255, 251, 235, 0.98);
      border-color: #d97706;
      color: #78350f;
    }
    .agypet-bubble[data-kind="waiting"]::after {
      background: rgba(255, 251, 235, 0.98);
      border-color: #d97706;
    }
    .agypet-bubble[data-kind="work"] {
      background: rgba(245, 243, 255, 0.96);
      border-color: #7c3aed;
      color: #3b0764;
    }
    .agypet-bubble[data-kind="work"]::after {
      background: rgba(245, 243, 255, 0.96);
      border-color: #7c3aed;
    }
    .agypet-bubble[data-kind="sleep"] {
      background: rgba(238, 242, 255, 0.94);
      border-color: #6366f1;
      color: #312e81;
      font-style: italic;
    }
    .agypet-bubble[data-kind="sleep"]::after {
      background: rgba(238, 242, 255, 0.94);
      border-color: #6366f1;
    }
    .agypet-bubble-title {
      font-size: 10.5px;
      font-weight: 700;
      opacity: 0.72;
      margin-bottom: 2px;
    }
    .agypet-bubble-text {
      font-weight: 600;
      white-space: pre-line;
    }
    .agypet-particle {
      position: fixed;
      font-size: 16px;
      font-weight: 800;
      pointer-events: none;
      z-index: 2147482850;
      animation: agypetFloatUp 0.85s ease-out forwards;
    }
    @keyframes agypetFloatUp {
      0% { opacity: 1; transform: translateY(0) scale(0.7); }
      40% { opacity: 1; transform: translateY(-18px) scale(1.15); }
      100% { opacity: 0; transform: translateY(-42px) scale(0.9); }
    }
    #${MENU_ID} {
      position: fixed;
      min-width: 178px;
      max-height: 74vh;
      overflow-y: auto;
      padding: 6px;
      border-radius: 12px;
      background: rgba(22, 25, 42, 0.96);
      border: 1px solid rgba(167, 139, 250, 0.35);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
      color: #eef1ff;
      font-size: 12.5px;
      pointer-events: auto;
      z-index: 2147482900;
      backdrop-filter: blur(12px);
      user-select: none;
    }
    #${MENU_ID} .agypet-mhead {
      padding: 5px 9px 7px;
      font-size: 11.5px;
      font-weight: 700;
      color: #c4b5fd;
      border-bottom: 1px solid rgba(255,255,255,0.08);
      margin-bottom: 4px;
    }
    #${MENU_ID} .agypet-msep {
      height: 1px;
      background: rgba(255,255,255,0.08);
      margin: 4px 2px;
    }
    #${MENU_ID} .agypet-mitem {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 6px 9px;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: #eef1ff;
      font-size: 12.5px;
      text-align: left;
      cursor: pointer;
    }
    #${MENU_ID} .agypet-mitem:hover {
      background: rgba(139, 92, 246, 0.35);
    }
    #${MENU_ID} .agypet-msub {
      padding: 4px 2px 6px 8px;
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    #${MENU_ID} .agypet-achip {
      padding: 4px 8px;
      border-radius: 7px;
      border: 1px solid rgba(167, 139, 250, 0.28);
      background: rgba(139, 92, 246, 0.16);
      color: #eef1ff;
      font-size: 11.5px;
      cursor: pointer;
    }
    #${MENU_ID} .agypet-achip:hover {
      background: #8b5cf6;
      border-color: #a78bfa;
      color: #fff;
    }
    #${MENU_ID} .agypet-msearch {
      width: 100%;
      margin: 4px 0 6px;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid rgba(167, 139, 250, 0.35);
      background: rgba(10, 12, 22, 0.85);
      color: #eef1ff;
      font-size: 12px;
      outline: none;
    }
    #${MENU_ID} .agypet-mlist {
      max-height: 50vh;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
  `;
  document.head.appendChild(styleEl);

  const stageEl = document.createElement('div');
  stageEl.id = STAGE_ID;
  document.body.appendChild(stageEl);

  // ---- Shared state ----
  let alive = true;
  let config = null;
  let telemetry = null;
  let eventSource = null;
  let reconnectTimer = null;
  let rafId = 0;
  let lastTs = performance.now();
  let menuEl = null;
  let draggingActor = null;
  let suppressClickUntil = 0;

  const packCache = new Map();
  const packInFlight = new Map();
  const sheetCache = new Map();
  const sheetInFlight = new Map();
  const actors = new Map(); // petId -> Actor

  function pick(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    return arr[Math.floor(Math.random() * arr.length)];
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

  function fetchPack(packId) {
    if (packCache.has(packId)) return Promise.resolve(packCache.get(packId));
    if (packInFlight.has(packId)) return packInFlight.get(packId);
    const p = fetch(`${SERVER_URL}/api/pack/${encodeURIComponent(packId)}`)
      .then((r) => r.json())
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

  function loadSheet(packId, webpRel) {
    const url = `${SERVER_URL}/assets/pet/${encodeURIComponent(packId)}/${webpRel.split('/').map(encodeURIComponent).join('/')}`;
    if (sheetCache.has(url)) {
      const img = sheetCache.get(url);
      sheetCache.delete(url);
      sheetCache.set(url, img);
      return Promise.resolve(img);
    }
    if (sheetInFlight.has(url)) return sheetInFlight.get(url);
    const prom = new Promise((resolve, reject) => {
      const finishImg = (img) => {
        sheetInFlight.delete(url);
        sheetCache.set(url, img);
        while (sheetCache.size > MAX_SHEET_CACHE) {
          const oldest = sheetCache.keys().next().value;
          sheetCache.delete(oldest);
        }
        resolve(img);
      };
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => finishImg(img);
      img.onerror = () => {
        // Fallback via fetch -> blob URL if host CSP blocks direct img-src http://127.0.0.1
        fetch(url)
          .then((r) => r.blob())
          .then((blob) => {
            const blobUrl = URL.createObjectURL(blob);
            const img2 = new Image();
            img2.onload = () => {
              URL.revokeObjectURL(blobUrl);
              finishImg(img2);
            };
            img2.onerror = () => {
              URL.revokeObjectURL(blobUrl);
              sheetInFlight.delete(url);
              reject(new Error('Blob image decode failed'));
            };
            img2.src = blobUrl;
          })
          .catch((e) => {
            sheetInFlight.delete(url);
            reject(e);
          });
      };
      img.src = url;
    });
    sheetInFlight.set(url, prom);
    return prom;
  }

  function spawnParticles(cx, cy, count = 4) {
    const glyphs = ['✦', '♥', '✨', '♪', '★'];
    const colors = ['#a78bfa', '#f472b6', '#60a5fa', '#fbbf24'];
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

      fetch(`${SERVER_URL}/api/catalog`)
        .then((r) => r.json())
        .then((j) => {
          listEl.innerHTML = '';
          const items = (j && Array.isArray(j.items)) ? j.items : [];
          for (const it of items) {
            const isCur = actor.pet.pack === it.id;
            addItem(listEl, `${isCur ? '✓ ' : ''}${it.name}`, () => {
              closeContextMenu();
              if (isCur) return;
              const nextName = it.id === 'gemini' ? 'Gemini 猫耳娘' : it.name;
              void apiPost('/api/pets/update', { id: actor.id, pack: it.id, name: nextName });
            }, it.count ? `${it.count}` : '');
          }
          requestAnimationFrame(reposition);
        })
        .catch(() => {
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
      addSep(menu);
      addItem(menu, actor.pet.roamEnabled ? '🛑 暂停随机漫游' : '🚶 开启随机漫游', () => {
        closeContextMenu();
        void apiPost('/api/pets/update', { id: actor.id, roamEnabled: !actor.pet.roamEnabled });
      });
      addItem(menu, actor.pet.soundEnabled ? '🔇 关闭动作原声' : '🔊 开启动作原声', () => {
        closeContextMenu();
        void apiPost('/api/pets/update', { id: actor.id, soundEnabled: !actor.pet.soundEnabled });
      });
      addItem(menu, '📍 回到初始位置', () => { closeContextMenu(); actor.resetPosition(); });
      addSep(menu);
      addItem(menu, '👁️ 隐藏桌宠', () => { closeContextMenu(); void apiPost('/api/desktop/toggle-visible', {}); });
      requestAnimationFrame(reposition);
    };

    renderMainView();
  }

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
      this.facing = 'left';

      this.currentAnim = null;
      this.currentImg = null;
      this.frameIndex = 0;
      this.frameAccumMs = 0;
      this.lastDrawSig = '';
      this.animLoop = true;
      this.onAnimComplete = null;
      this.playSeq = 0;
      this.loadingAnim = false;
      this.mode = 'idle';
      this.sleeping = false;
      this.audioEl = null;

      this.hoveredBubble = false;
      this.bubbleTimer = null;
      this.nextActionAt = 0;
      this.nextWhisperAt = Date.now() + ((config?.timing?.whisperSec || 28) * 1000);
      this.nextBalanceAt = Date.now() + ((config?.timing?.balanceSec || 900) * 1000);
      this.nextSleepTalkAt = 0;
      this.lastWorkStatus = 'idle';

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
      this.lastDrawSig = '';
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
      const { minX, maxX, minY, maxY } = this.getEdges();
      this.x = Math.max(minX, Math.min(maxX, this.x));
      this.y = Math.max(minY, Math.min(maxY, this.y));
    }

    resetPosition() {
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
      this.wrapEl.classList.remove('is-squish');
      void this.wrapEl.offsetWidth;
      this.wrapEl.classList.add('is-squish');
      setTimeout(() => this.wrapEl.classList.remove('is-squish'), ms);
    }

    isOpaqueAt(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return false;
      const px = Math.floor((clientX - rect.left) * (this.canvas.width / Math.max(1, rect.width)));
      const py = Math.floor((clientY - rect.top) * (this.canvas.height / Math.max(1, rect.height)));
      if (px < 0 || py < 0 || px >= this.canvas.width || py >= this.canvas.height) return false;
      try {
        return this.ctx.getImageData(px, py, 1, 1).data[3] > 20;
      } catch {
        return false;
      }
    }

    showBubble(text, opts = {}) {
      const { title = '', kind = 'normal', durationMs } = opts;
      if (!text) return;
      this.bubbleTitleEl.textContent = title;
      this.bubbleTitleEl.style.display = title ? 'block' : 'none';
      this.bubbleTextEl.textContent = text;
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
      this.bubbleEl.classList.remove('is-open');
    }

    stopAudio() {
      if (this.audioEl) {
        try { this.audioEl.pause(); this.audioEl.src = ''; } catch {}
        this.audioEl = null;
      }
    }

    async playAnim(animId, opts = {}) {
      if (!this.pack || !animId) {
        if (typeof opts.onComplete === 'function') opts.onComplete();
        return false;
      }
      const anim = this.pack.byId[animId];
      if (!anim) {
        if (typeof opts.onComplete === 'function') opts.onComplete();
        return false;
      }
      const seq = ++this.playSeq;
      this.loadingAnim = true;
      try {
        const img = await loadSheet(this.pack.id, anim.webp);
        if (!alive || seq !== this.playSeq) return false;
        this.loadingAnim = false;
        this.stopAudio();
        this.currentAnim = anim;
        this.currentImg = img;
        this.frameIndex = 0;
        this.frameAccumMs = 0;
        this.lastDrawSig = '';
        this.animLoop = Boolean(opts.loop);
        this.mode = opts.mode || 'casual';
        this.onAnimComplete = typeof opts.onComplete === 'function' ? opts.onComplete : null;

        // Paint frame 0 immediately so character swap is visible on the exact same tick
        try {
          this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
          this.ctx.drawImage(img, 0, 0, anim.frameWidth, anim.frameHeight, 0, 0, this.canvas.width, this.canvas.height);
          this.lastDrawSig = `${this.pack?.id || ''}|${anim.id}|0|0`;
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
        if (seq === this.playSeq) {
          this.loadingAnim = false;
          if (typeof opts.onComplete === 'function') {
            setTimeout(() => { if (alive && seq === this.playSeq) opts.onComplete(); }, 300);
          } else if (opts.mode !== 'idle') {
            this.returnToIdle();
          }
        }
        return false;
      }
    }

    scheduleNextAction() {
      const sec = (config?.timing?.roamIntervalSec || 18) * 1000;
      this.nextActionAt = Date.now() + Math.round(sec * (0.65 + Math.random() * 0.75));
    }

    async returnToIdle() {
      this.roaming = false;
      if (this.sleeping) {
        const loopId = this.pack?.pools?.sleep?.loop;
        if (loopId) return this.playAnim(loopId, { loop: true, mode: 'sleep-loop' });
        return false;
      }
      const activeWork = this.pet.workStatusEnabled && telemetry?.workStatus;
      if (activeWork === 'waiting' || activeWork === 'thinking' || activeWork === 'working') {
        return this.enterWorkPose(activeWork, telemetry, false);
      }
      this.scheduleNextAction();
      const idleId = pick(this.pack?.pools?.idle) || this.pack?.animations?.[0]?.id;
      if (idleId) return this.playAnim(idleId, { loop: true, mode: 'idle' });
      return false;
    }

    startRoam() {
      this.scheduleNextAction();
      if (!this.pet.roamEnabled || this.sleeping || this.dragging || this.inAir) {
        this.returnToIdle();
        return;
      }
      const moveId = pick(this.pack?.pools?.moves);
      if (!moveId) {
        this.triggerRandomCasual();
        return;
      }
      const { minX, maxX } = this.getEdges();
      const span = Math.max(60, maxX - minX);
      const dist = Math.min(span * 0.65, 110 + Math.random() * 260);
      const dir = Math.random() < 0.5 ? -1 : 1;
      let target = this.x + dir * dist;
      if (target < minX) target = Math.min(maxX, this.x + dist);
      if (target > maxX) target = Math.max(minX, this.x - dist);
      target = Math.max(minX, Math.min(maxX, target));

      this.roaming = true;
      this.roamTargetX = Math.round(target);
      this.facing = target < this.x ? 'left' : 'right';
      this.roamSpeed = 58 + Math.random() * 44;

      void this.playAnim(moveId, {
        loop: false,
        mode: 'move',
        onComplete: () => {
          this.roaming = false;
          this.returnToIdle();
        }
      });
    }

    triggerRandomCasual() {
      this.scheduleNextAction();
      if (this.sleeping || this.dragging || this.inAir) return;
      const aid = pick(this.pack?.pools?.casual || []);
      if (!aid) { this.returnToIdle(); return; }
      void this.playAnim(aid, { loop: false, mode: 'casual', onComplete: () => this.returnToIdle() });
    }

    triggerWhisper(customText) {
      if (this.sleeping || this.dragging) return;
      const aid = pick(this.pack?.pools?.whispers) || pick(this.pack?.pools?.casual);
      if (aid) void this.playAnim(aid, { loop: false, mode: 'whisper', onComplete: () => this.returnToIdle() });
      this.showBubble(customText || pick(WHISPER_LINES), { title: `💬 ${this.pet.name}`, kind: 'normal' });
    }

    playManual(animId, text) {
      if (this.sleeping) this.sleeping = false;
      this.roaming = false;
      void this.playAnim(animId, { loop: false, mode: 'manual', onComplete: () => this.returnToIdle() });
      if (text) this.showBubble(text, { title: `🎬 ${animId}`, kind: 'normal' });
    }

    enterSleep() {
      if (this.sleeping) return;
      const sl = this.pack?.pools?.sleep;
      if (!sl) {
        this.showBubble('这个角色还没有睡觉动作呢~', { kind: 'normal', durationMs: 4000 });
        return;
      }
      this.sleeping = true;
      this.roaming = false;
      this.nextSleepTalkAt = Date.now() + ((config?.timing?.sleepTalkSec || 45) * 1000);
      this.showBubble(pick(SLEEP_START_LINES), { title: '🌙 睡觉中', kind: 'sleep', durationMs: 5000 });
      void this.playAnim(sl.start, {
        loop: false,
        mode: 'sleep-start',
        onComplete: () => {
          if (this.sleeping) void this.playAnim(sl.loop, { loop: true, mode: 'sleep-loop' });
        }
      });
    }

    wakeUp() {
      if (!this.sleeping) return;
      this.sleeping = false;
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
      if (!this.pack || !this.pet.workStatusEnabled || this.sleeping || this.dragging) return false;
      const wm = this.pack.pools?.work || {};
      if (st === 'waiting') {
        this.roaming = false;
        const aid = wm.waiting || pick(this.pack.pools?.clicks);
        const ok = aid ? await this.playAnim(aid, { loop: true, mode: 'work' }) : false;
        if (showNotice) {
          this.showBubble(`【${(tel && tel.waitingProject) || '当前项目'}】\n请求主人确认啦！`, {
            title: '⚠️ 等待确认', kind: 'waiting', durationMs: 9000
          });
        }
        return ok;
      } else if (st === 'thinking' || st === 'working') {
        this.roaming = false;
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
                if (!this.sleeping && !this.dragging && this.pet.workStatusEnabled && (cur === 'thinking' || cur === 'working')) {
                  void this.enterWorkPose(cur, telemetry, false);
                } else {
                  void this.returnToIdle();
                }
              }
            })
          : false;
        if (showNotice) {
          this.showBubble(tel && tel.activeTitle ? `干活中：${tel.activeTitle}` : '正在努力思考干活中…', {
            title: '⚡ 工作中', kind: 'work', durationMs: 7000
          });
        }
        return ok;
      } else if (st === 'done') {
        this.roaming = false;
        const ok = wm.done
          ? await this.playAnim(wm.done, { loop: false, mode: 'work', onComplete: () => void this.returnToIdle() })
          : await this.returnToIdle();
        if (showNotice) {
          this.showBubble(tel && tel.activeTitle ? `「${tel.activeTitle}」搞定啦！` : '本轮任务处理完啦！', {
            title: '✨ 完成啦', kind: 'work', durationMs: 7000
          });
        }
        return ok;
      } else if (st === 'idle' && this.mode === 'work') {
        return this.returnToIdle();
      }
      return false;
    }

    handleWorkStatus(tel, force = false) {
      if (!tel || !this.pack || !this.pet.workStatusEnabled || this.sleeping) return Promise.resolve(false);
      const st = tel.workStatus || 'idle';
      if (!force && st === this.lastWorkStatus && (st === 'idle' || this.mode === 'work')) return Promise.resolve(false);
      this.lastWorkStatus = st;
      if (this.dragging) return Promise.resolve(false);
      return this.enterWorkPose(st, tel, true);
    }

    async loadPack(packId, isSwitch = false) {
      const switchSeq = ++this.playSeq;
      this.loadingAnim = true;
      this.roaming = false;
      this.stopAudio();
      if (isSwitch) {
        this.showBubble(`正在拉取「${this.pet.name}」素材…`, { title: '🎭 换装中', kind: 'normal', durationMs: 12000 });
      }
      try {
        const p = await fetchPack(packId);
        if (!alive || switchSeq !== this.playSeq) return;
        this.pack = p;
        this.lastDrawSig = '';
        this.lastWorkStatus = 'idle';

        const curWork = telemetry && telemetry.workStatus;
        let rendered = false;
        if (this.pet.workStatusEnabled && curWork && curWork !== 'idle') {
          rendered = await this.handleWorkStatus(telemetry, true);
        } else {
          rendered = await this.returnToIdle();
        }
        if (!alive || !rendered) return;

        if (isSwitch) {
          this.squish(200);
          spawnParticles(this.x + this.spriteW / 2, this.y + this.spriteH * 0.35, 5);
          this.showBubble(`换装完成！现在是 ${this.pet.name} 啦~`, { title: '✨ 切换成功', kind: 'normal', durationMs: 4500 });
        } else if (!this.pet.workStatusEnabled || !curWork || curWork === 'idle') {
          this.showBubble(`你好呀，我是 ${this.pet.name}！`, { title: '🐾 上线啦', kind: 'normal', durationMs: 5000 });
        }
      } catch {
        if (switchSeq === this.playSeq) {
          this.loadingAnim = false;
          this.showBubble('切换角色包失败，请检查网络后重试~', { title: '⚠️ 切换失败', kind: 'waiting', durationMs: 5000 });
        }
      }
    }

    updateConfig(nextPet) {
      const packChanged = this.pet.pack !== nextPet.pack;
      const sizeChanged = this.pet.size !== nextPet.size;
      this.pet = nextPet;
      if (sizeChanged) this.applySize(nextPet.size);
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

      // 2. Roaming
      if (this.roaming && !this.dragging && !this.inAir && !this.sleeping) {
        const diff = this.roamTargetX - this.x;
        const stepX = this.roamSpeed * dt;
        if (Math.abs(diff) <= stepX) {
          this.x = this.roamTargetX;
          this.roaming = false;
        } else {
          this.x += Math.sign(diff) * stepX;
          this.facing = diff < 0 ? 'left' : 'right';
        }
        this.syncTransform();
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
          if (liveWork === 'waiting' || liveWork === 'thinking' || liveWork === 'working') {
            this.handleWorkStatus(telemetry, true);
          } else if (this.pet.balanceEnabled && wall >= this.nextBalanceAt && telemetry?.quota) {
            this.nextBalanceAt = wall + ((config?.timing?.balanceSec || 900) * 1000);
            this.showBalanceFeedback(telemetry.quota);
          } else if (this.pet.whisperEnabled && wall >= this.nextWhisperAt) {
            const wSec = config?.timing?.whisperSec || 28;
            this.nextWhisperAt = wall + Math.round(wSec * 1000 * (0.8 + Math.random() * 0.5));
            this.triggerWhisper();
          } else if (this.nextActionAt > 0 && wall >= this.nextActionAt) {
            this.scheduleNextAction();
            const r = Math.random();
            if (r < 0.28 && this.pet.roamEnabled) this.startRoam();
            else if (r < 0.78) this.triggerRandomCasual();
            else {
              const turnId = pick(this.pack?.pools?.turn);
              if (turnId) void this.playAnim(turnId, { loop: false, mode: 'casual', onComplete: () => this.returnToIdle() });
              else this.triggerRandomCasual();
            }
          }
        }
      }

      // 4. Dirty-checked 12fps Canvas draw
      if (this.currentAnim && this.currentImg) {
        const anim = this.currentAnim;
        const frameDur = 1000 / (anim.fps || 12);
        this.frameAccumMs += dtMs;
        while (this.frameAccumMs >= frameDur) {
          this.frameAccumMs -= frameDur;
          this.frameIndex += 1;
          if (this.frameIndex >= anim.frameCount) {
            if (this.animLoop) {
              this.frameIndex = 0;
            } else {
              this.frameIndex = anim.frameCount - 1;
              const cb = this.onAnimComplete;
              this.onAnimComplete = null;
              if (cb) { cb(); break; }
            }
          }
        }
        const needFlip = this.facing !== (anim.facing || 'left') && this.mode === 'move';
        const drawSig = `${this.pack?.id || ''}|${anim.id}|${this.frameIndex}|${needFlip ? 1 : 0}`;
        if (drawSig !== this.lastDrawSig && this.currentAnim === anim) {
          this.lastDrawSig = drawSig;
          const r = Math.floor(this.frameIndex / anim.columns);
          const c = this.frameIndex % anim.columns;
          const sx = c * anim.frameWidth;
          const sy = r * anim.frameHeight;
          this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
          if (needFlip) {
            this.ctx.save();
            this.ctx.translate(this.canvas.width, 0);
            this.ctx.scale(-1, 1);
            this.ctx.drawImage(this.currentImg, sx, sy, anim.frameWidth, anim.frameHeight, 0, 0, this.canvas.width, this.canvas.height);
            this.ctx.restore();
          } else {
            this.ctx.drawImage(this.currentImg, sx, sy, anim.frameWidth, anim.frameHeight, 0, 0, this.canvas.width, this.canvas.height);
          }
        }
      }
    }

    destroy() {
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
      if (a.dragging || a.sleeping || wall - a.lastHitAt < 450) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.dragging || b.sleeping || wall - b.lastHitAt < 450) continue;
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
    hit.dragging = true;
    hit.dragMoved = false;
    hit.inAir = false;
    hit.roaming = false;
    hit.vx = 0;
    hit.vy = 0;
    hit.dragStartX = e.clientX;
    hit.dragStartY = e.clientY;
    hit.dragOrigX = hit.x;
    hit.dragOrigY = hit.y;
    hit.dragSamples = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
    hit.squish(120);
  };

  const onMouseMove = (e) => {
    if (!draggingActor) return;
    if ((e.buttons & 1) === 0) { cancelDrag(); return; }
    const a = draggingActor;
    const dx = e.clientX - a.dragStartX;
    const dy = e.clientY - a.dragStartY;
    if (!a.dragMoved && Math.hypot(dx, dy) >= 6) {
      a.dragMoved = true;
      if (!a.sleeping) {
        const dragId = pick(a.pack?.pools?.drag);
        if (dragId) void a.playAnim(dragId, { loop: true, mode: 'drag' });
      }
    }
    if (!a.dragMoved) return;
    a.x = a.dragOrigX + dx;
    a.y = a.dragOrigY + dy;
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
      if (a.sleeping) {
        a.wakeUp();
      } else {
        a.squish(220);
        spawnParticles(e.clientX, e.clientY, 4);
        const clickId = pick(a.pack?.pools?.clicks);
        if (clickId) void a.playAnim(clickId, { loop: false, mode: 'click', onComplete: () => a.returnToIdle() });
        a.showBubble(pick(CLICK_LINES), { title: `🐾 ${a.pet.name}`, kind: 'normal', durationMs: 4500 });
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

  // ---- Main Loop ----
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
    const dtMs = Math.min(50, Math.max(1, now - lastTs));
    const dt = dtMs / 1000;
    lastTs = now;
    const wall = Date.now();
    for (const actor of actors.values()) actor.step(dtMs, dt, wall);
    resolveCollisions(wall);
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
    for (const [id, actor] of actors.entries()) {
      if (cmd.petId && cmd.petId !== id) continue;
      if (cmd.action === 'play' && cmd.animId) actor.playManual(cmd.animId, cmd.text);
      else if (cmd.action === 'say' && cmd.text) {
        actor.showBubble(cmd.text, {
          title: cmd.title || (cmd.kind === 'todo' ? '📝 待办提醒' : `💬 ${actor.pet.name}`),
          kind: cmd.kind === 'waiting' ? 'waiting' : 'normal'
        });
      } else if (cmd.action === 'whisper') actor.triggerWhisper(cmd.text);
      else if (cmd.action === 'sleep') actor.enterSleep();
      else if (cmd.action === 'wake') actor.wakeUp();
      else if (cmd.action === 'reset-pos') actor.resetPosition();
      else if (cmd.action === 'check-balance') actor.showBalanceFeedback(cmd.quota);
      else if (cmd.action === 'check-weather' && cmd.weather) {
        const w = cmd.weather;
        actor.showBubble(`${w.icon} ${w.city} · ${w.weatherText}\n气温 ${w.temp}°C（体感 ${w.feelsLike}°C）\n湿度 ${w.humidity}% · 风速 ${w.windSpeed} km/h`, {
          title: '🌤️ 实时天气', kind: 'normal', durationMs: 10000
        });
      }
    }
  }

  function connectSSE() {
    if (!alive) return;
    if (eventSource) { try { eventSource.close(); } catch {} eventSource = null; }
    const es = new EventSource(`${SERVER_URL}/api/events`);
    eventSource = es;
    es.addEventListener('init', (e) => {
      const d = JSON.parse(e.data);
      config = d.config;
      telemetry = d.telemetry;
      syncActors();
      for (const a of actors.values()) a.handleWorkStatus(telemetry);
    });
    es.addEventListener('config', (e) => {
      config = JSON.parse(e.data);
      syncActors();
    });
    es.addEventListener('telemetry', (e) => {
      telemetry = JSON.parse(e.data);
      for (const a of actors.values()) a.handleWorkStatus(telemetry);
    });
    es.addEventListener('command', (e) => {
      handleCommand(JSON.parse(e.data));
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

  function unmount() {
    alive = false;
    stopLoop();
    closeContextMenu();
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
  connectSSE();
})();
