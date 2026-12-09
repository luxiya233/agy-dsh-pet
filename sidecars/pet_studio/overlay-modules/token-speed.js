(function () {
  'use strict';
  window.__AGY_PET_MODS__ = window.__AGY_PET_MODS__ || {};

  function createTokenSpeedWidget({ STAGE_ID, TPS_BADGE_ID, getAlive, getConfig, apiGet }) {
    let badgeEl = null;
    let dotEl = null;
    let labelEl = null;
    let cachePartEl = null;
    let cacheValEl = null;
    let tipEl = null;
    let tipRefs = null;
    let resizeObs = null;
    let footerMutObs = null;
    let observedFooter = null;
    let observedRightGroup = null;
    let anchorRaf = 0;
    let anchorTimer = null;
    let streamObs = null;
    let streamTickTimer = null;
    let compactDetail = false;
    let anchorVisible = false;
    let tightMode = false;
    let lastLeftBusyRight = 0;
    let lastAnchorSig = '';
    let lastRenderSig = '';
    let lastThemeBtn = null;
    let lastThemeColor = '';
    let lastThemeFont = '';
    let lastThemeCheckAt = 0;
    let overlapCheckRaf = 0;

    let streaming = false;
    let streamStartedAt = 0;
    let rollingSamples = []; // [{ t, tok }]
    let liveTps = 0;
    let liveTotalEst = 0;
    let serverStats = null;
    let lastFetchedConvId = null; // null distinguishes initial state from '' (home page)
    let hasSeenUrlConvId = false;
    let enteredBlankAt = 0;
    let routeCheckTimer = null;

    function clearTelemetryStats() {
      serverStats = null;
      liveTps = 0;
      liveTotalEst = 0;
      rollingSamples = [];
    }

    function isBlankHomeState(cid) {
      if (cid) return false;
      if (hasSeenUrlConvId) return true;
      const pathname = String(window.location.pathname || '');
      if (pathname === '/' || /^\/(new|home)\/?$/i.test(pathname)) return true;
      return !findChatScrollContainer();
    }

    function estimateTokens(str) {
      if (!str) return 0;
      let cjk = 0;
      let other = 0;
      for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3000 && c <= 0x303f) || (c >= 0xff00 && c <= 0xffef)) {
          cjk += 1;
        } else {
          other += 1;
        }
      }
      return cjk * 0.72 + other * 0.28;
    }

    function fmtNum(n) {
      const v = Number(n) || 0;
      if (v >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
      if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
      return String(Math.round(v));
    }

    function getCurrentConvId() {
      const m = String(window.location.pathname || '').match(/\/c\/([a-fA-F0-9-]{8,64})/);
      return m ? m[1] : '';
    }

    function findChatScrollContainer() {
      const candidates = document.querySelectorAll('div.overflow-y-auto');
      let best = null;
      let bestArea = 0;
      for (const el of candidates) {
        if (el.id === STAGE_ID || el.closest(`#${STAGE_ID}`) || el.closest('.surface-composer-card')) continue;
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (w < 360 || h < 200) continue;
        const area = w * h;
        if (area > bestArea) {
          bestArea = area;
          best = el;
        }
      }
      return best;
    }

    function ensureBadgeDom() {
      if (badgeEl) return badgeEl;
      badgeEl = document.createElement('button');
      badgeEl.type = 'button';
      badgeEl.id = TPS_BADGE_ID;
      badgeEl.className = 'is-hidden';
      badgeEl.setAttribute('aria-label', '生成速度与缓存命中率');
      dotEl = document.createElement('span');
      dotEl.className = 'agypet-tps-dot';
      labelEl = document.createElement('span');
      labelEl.textContent = '-- tok/s';
      cachePartEl = document.createElement('span');
      cachePartEl.className = 'agypet-cache-part';
      const sepEl = document.createElement('span');
      sepEl.className = 'agypet-tps-sep';
      sepEl.textContent = '·';
      const cLbl = document.createElement('span');
      cLbl.textContent = '缓存';
      cacheValEl = document.createElement('span');
      cacheValEl.className = 'agypet-cache-val';
      cacheValEl.textContent = '--%';
      cachePartEl.appendChild(sepEl);
      cachePartEl.appendChild(cLbl);
      cachePartEl.appendChild(cacheValEl);
      cachePartEl.style.display = 'none';
      tipEl = document.createElement('div');
      tipEl.className = 'agypet-tps-tip';

      const mk = (tag, cls, txt = '') => {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (txt) node.textContent = txt;
        return node;
      };

      const head = mk('div', 'agypet-tip-head');
      const modelWrap = mk('span', 'agypet-tip-model');
      const headDot = mk('span', 'agypet-tps-dot');
      const modelTxt = mk('span', 'agypet-tip-model-txt', 'Token 遥测');
      modelWrap.appendChild(headDot);
      modelWrap.appendChild(modelTxt);
      const callsBadge = mk('span', 'agypet-tip-calls', '待采样');
      head.appendChild(modelWrap);
      head.appendChild(callsBadge);

      const realModelRow = mk('div', 'agypet-tip-row');
      const realModelK = mk('span', 'agypet-tip-k', '真实型号');
      const realModelVWrap = mk('span', 'agypet-tip-v');
      const realModelVal = mk('span', '', '--');
      const realModelTag = mk('span', 'agypet-tip-tag', '');
      realModelTag.style.display = 'none';
      realModelVWrap.appendChild(realModelVal);
      realModelVWrap.appendChild(realModelTag);
      realModelRow.appendChild(realModelK);
      realModelRow.appendChild(realModelVWrap);
      realModelRow.style.display = 'none';

      const speedRow = mk('div', 'agypet-tip-row');
      const speedK = mk('span', 'agypet-tip-k', '生成速率');
      const speedVWrap = mk('span', 'agypet-tip-v is-hero');
      const speedVal = mk('span', '', '-- tok/s');
      const speedTag = mk('span', 'agypet-tip-tag', '');
      speedTag.style.display = 'none';
      speedVWrap.appendChild(speedVal);
      speedVWrap.appendChild(speedTag);
      speedRow.appendChild(speedK);
      speedRow.appendChild(speedVWrap);

      const speedSub = mk('div', 'agypet-tip-sub');
      const speedSubL = mk('span', '', '');
      const speedSubR = mk('span', '', '');
      speedSub.appendChild(speedSubL);
      speedSub.appendChild(speedSubR);
      speedSub.style.display = 'none';

      const cacheBlock = mk('div', '');
      const cacheRow = mk('div', 'agypet-tip-row');
      const cacheK = mk('span', 'agypet-tip-k', '整场缓存命中');
      const cacheV = mk('span', 'agypet-tip-v is-hero agypet-cache-val', '--%');
      cacheRow.appendChild(cacheK);
      cacheRow.appendChild(cacheV);
      const barTrack = mk('div', 'agypet-tip-bar-track');
      const barFill = mk('div', 'agypet-tip-bar-fill');
      barTrack.appendChild(barFill);
      const cacheSub = mk('div', 'agypet-tip-sub');
      const cacheSubL = mk('span', '', '');
      const cacheSubR = mk('span', '', '');
      cacheSub.appendChild(cacheSubL);
      cacheSub.appendChild(cacheSubR);
      cacheBlock.appendChild(cacheRow);
      cacheBlock.appendChild(barTrack);
      cacheBlock.appendChild(cacheSub);

      const divEl = mk('div', 'agypet-tip-div');

      const stepOutRow = mk('div', 'agypet-tip-row');
      const stepOutK = mk('span', 'agypet-tip-k', '本步输出');
      const stepOutV = mk('span', 'agypet-tip-v', '--');
      stepOutRow.appendChild(stepOutK);
      stepOutRow.appendChild(stepOutV);

      const sumOutRow = mk('div', 'agypet-tip-row');
      const sumOutK = mk('span', 'agypet-tip-k', '累计输出');
      const sumOutV = mk('span', 'agypet-tip-v', '--');
      sumOutRow.appendChild(sumOutK);
      sumOutRow.appendChild(sumOutV);

      const foot = mk('div', 'agypet-tip-foot', '点击胶囊切换 简略 / 详情');

      tipEl.appendChild(head);
      tipEl.appendChild(realModelRow);
      tipEl.appendChild(speedRow);
      tipEl.appendChild(speedSub);
      tipEl.appendChild(cacheBlock);
      tipEl.appendChild(divEl);
      tipEl.appendChild(stepOutRow);
      tipEl.appendChild(sumOutRow);
      tipEl.appendChild(foot);

      tipRefs = {
        modelTxt,
        callsBadge,
        realModelRow,
        realModelVal,
        realModelTag,
        speedK,
        speedVal,
        speedTag,
        speedSub,
        speedSubL,
        speedSubR,
        cacheBlock,
        cacheV,
        barFill,
        cacheSubL,
        cacheSubR,
        divEl,
        stepOutRow,
        stepOutK,
        stepOutV,
        sumOutRow,
        sumOutV
      };

      badgeEl.appendChild(dotEl);
      badgeEl.appendChild(labelEl);
      badgeEl.appendChild(cachePartEl);
      badgeEl.appendChild(tipEl);
      badgeEl.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        compactDetail = !compactDetail;
        syncAnchor();
      });
      document.body.appendChild(badgeEl);
      return badgeEl;
    }

    function syncAnchor() {
      if (!getAlive()) return;
      const el = ensureBadgeDom();
      const enabled = !getConfig() || getConfig().showTokenSpeed !== false;
      const footer = document.querySelector('.agy-composer-footer');

      if (footer !== observedFooter) {
        if (resizeObs) {
          resizeObs.disconnect();
          resizeObs = null;
        }
        if (footerMutObs) {
          footerMutObs.disconnect();
          footerMutObs = null;
        }
        observedFooter = footer;
        observedRightGroup = null;
        if (footer && typeof ResizeObserver === 'function') {
          resizeObs = new ResizeObserver(() => scheduleAnchorSync());
          resizeObs.observe(footer);
        }
        if (footer && typeof MutationObserver === 'function') {
          footerMutObs = new MutationObserver(() => scheduleAnchorSync());
          footerMutObs.observe(footer, { childList: true });
        }
      }

      if (!enabled || !footer || document.hidden) {
        anchorVisible = false;
        el.classList.add('is-hidden');
        return;
      }

      const children = [...footer.children];
      const rightGroup =
        children.find((c) => /极速|Fast|Planning|规划/.test(c.textContent || '')) ||
        children.find((c) => c.id !== 'agy-prism-pill' && /\bshrink-0\b/.test(String(c.className || '')));
      if (!rightGroup) {
        anchorVisible = false;
        el.classList.add('is-hidden');
        return;
      }
      if (rightGroup !== observedRightGroup) {
        if (resizeObs && observedRightGroup) {
          try { resizeObs.unobserve(observedRightGroup); } catch {}
        }
        observedRightGroup = rightGroup;
        if (resizeObs) {
          try { resizeObs.observe(rightGroup); } catch {}
        }
      }

      const rRect = rightGroup.getBoundingClientRect();
      if (rRect.width <= 0 || rRect.height <= 0 || rRect.bottom <= 0 || rRect.top >= window.innerHeight) {
        anchorVisible = false;
        el.classList.add('is-hidden');
        return;
      }

      // Check left composer controls so badge never overlaps model selector on ultra-narrow screens
      const leftGroup = children[0] !== rightGroup ? children[0] : null;
      let leftBusyRight = footer.getBoundingClientRect().left + 12;
      if (leftGroup) {
        const btns = leftGroup.querySelectorAll('button');
        for (const b of btns) {
          const br = b.getBoundingClientRect();
          if (br.width > 0 && br.right > leftBusyRight) leftBusyRight = br.right;
        }
      }
      let rightBarrierLeft = rRect.left;
      for (const c of children) {
        if (c === leftGroup || c === rightGroup) continue;
        const cr = c.getBoundingClientRect();
        if (cr.width > 0 && cr.height > 0 && cr.left > leftBusyRight + 40 && cr.left < rightBarrierLeft) {
          rightBarrierLeft = cr.left;
        }
      }
      const availSpace = rightBarrierLeft - leftBusyRight - 10;
      lastLeftBusyRight = leftBusyRight;
      const fullNeeded = compactDetail ? 248 : 172;
      const minNeeded = compactDetail ? 132 : 96;
      if (availSpace < minNeeded) {
        anchorVisible = false;
        el.classList.add('is-hidden');
        return;
      }
      tightMode = availSpace < fullNeeded;
      const rightOffset = Math.max(8, Math.round(window.innerWidth - rightBarrierLeft + 6));
      const topOffset = Math.round(rRect.top + (rRect.height - 24) / 2);
      const tipLeft = rightBarrierLeft < 280 && window.innerWidth - rightBarrierLeft >= 276;
      const anchorSig = `${rightOffset}|${topOffset}|${tightMode ? 1 : 0}|${tipLeft ? 1 : 0}|${compactDetail ? 1 : 0}|${Math.round(leftBusyRight)}`;
      const geomChanged = !anchorVisible || anchorSig !== lastAnchorSig;

      anchorVisible = true;
      if (geomChanged) {
        lastAnchorSig = anchorSig;
        el.classList.remove('is-hidden');
        el.classList.toggle('is-tight', tightMode);
        el.style.right = `${rightOffset}px`;
        el.style.left = 'auto';
        el.style.top = `${topOffset}px`;
        el.classList.toggle('tip-left', tipLeft);
      }

      const modeBtn = rightGroup.querySelector('button');
      const nowMs = Date.now();
      if (modeBtn && (modeBtn !== lastThemeBtn || nowMs - lastThemeCheckAt > 5000)) {
        lastThemeBtn = modeBtn;
        lastThemeCheckAt = nowMs;
        const cs = getComputedStyle(modeBtn);
        if (cs.color && cs.color !== lastThemeColor) {
          lastThemeColor = cs.color;
          el.style.color = cs.color;
          const rgb = cs.color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
          if (rgb) {
            const lum = 0.299 * Number(rgb[1]) + 0.587 * Number(rgb[2]) + 0.114 * Number(rgb[3]);
            el.classList.toggle('is-dark-ui', lum > 145);
          }
        }
        if (cs.fontFamily && cs.fontFamily !== lastThemeFont) {
          lastThemeFont = cs.fontFamily;
          el.style.fontFamily = cs.fontFamily;
        }
      }

      const cid = getCurrentConvId();
      if (cid) hasSeenUrlConvId = true;
      if (cid !== lastFetchedConvId) {
        lastFetchedConvId = cid;
        stopStreaming();
        if (!cid) enteredBlankAt = Date.now();
        // Clear stale stats from another conversation when navigating
        if (!cid || (serverStats && serverStats.conversationId && serverStats.conversationId !== cid)) {
          clearTelemetryStats();
        }
        if (cid) {
          void apiGet(`/api/token-speed?conversationId=${encodeURIComponent(cid)}`)
            .then((r) => {
              if (!getAlive() || !r || !r.ok || getCurrentConvId() !== cid) return;
              if (r.tokenSpeed && r.tokenSpeed.conversationId === cid && (r.tokenSpeed.tps > 0 || r.tokenSpeed.outputTokens > 0 || r.tokenSpeed.realModel)) {
                serverStats = r.tokenSpeed;
                scheduleAnchorSync();
              } else if (r.latestTranscript && (r.latestTranscript.outputTokens > 0 || r.latestTranscript.totalInputTokens > 0)) {
                serverStats = {
                  streaming: false,
                  exact: false,
                  tps: Number(r.latestTranscript.lastTps) || 0,
                  avgTps: Number(r.latestTranscript.avgTps) || 0,
                  avgSamples: Number(r.latestTranscript.avgSamples) || 0,
                  lastTps: Number(r.latestTranscript.lastTps) || 0,
                  prevTps: Number(r.latestTranscript.prevTps) || 0,
                  outputTokens: r.latestTranscript.outputTokens,
                  inputTokens: r.latestTranscript.inputTokens,
                  cacheReadTokens: r.latestTranscript.cacheReadTokens,
                  totalInputTokens: r.latestTranscript.totalInputTokens,
                  cacheHitPct: r.latestTranscript.sessionCacheHitPct ?? r.latestTranscript.cacheHitPct,
                  stepCacheHitPct: r.latestTranscript.stepCacheHitPct,
                  sessionCalls: r.latestTranscript.sessionCalls || 0,
                  sessionInputTokens: r.latestTranscript.sessionInputTokens || 0,
                  sessionCacheReadTokens: r.latestTranscript.sessionCacheReadTokens || 0,
                  sessionTotalInputTokens: r.latestTranscript.sessionTotalInputTokens || 0,
                  sessionOutputTokens: r.latestTranscript.sessionOutputTokens || 0,
                  sessionCacheHitPct: r.latestTranscript.sessionCacheHitPct,
                  elapsedSec: 0,
                  model: r.latestTranscript.model || r.realModelInfo?.displayModel || '',
                  realModel: r.latestTranscript.realModel || r.realModelInfo?.realModel || '',
                  displayModel: r.latestTranscript.displayModel || r.realModelInfo?.displayModel || '',
                  modelEnum: r.latestTranscript.modelEnum || r.realModelInfo?.modelEnum || '',
                  shortEnum: r.latestTranscript.shortEnum || r.realModelInfo?.shortEnum || '',
                  conversationId: cid
                };
                scheduleAnchorSync();
              } else if (r.realModelInfo && (r.realModelInfo.realModel || r.realModelInfo.displayModel)) {
                serverStats = {
                  streaming: false,
                  exact: false,
                  tps: 0,
                  outputTokens: 0,
                  inputTokens: 0,
                  cacheReadTokens: 0,
                  totalInputTokens: 0,
                  cacheHitPct: null,
                  stepCacheHitPct: null,
                  sessionCalls: 0,
                  sessionInputTokens: 0,
                  sessionCacheReadTokens: 0,
                  sessionTotalInputTokens: 0,
                  sessionOutputTokens: 0,
                  sessionCacheHitPct: null,
                  elapsedSec: 0,
                  model: r.realModelInfo.displayModel || r.realModelInfo.realModel || '',
                  realModel: r.realModelInfo.realModel || '',
                  displayModel: r.realModelInfo.displayModel || '',
                  modelEnum: r.realModelInfo.modelEnum || '',
                  shortEnum: r.realModelInfo.shortEnum || '',
                  conversationId: cid
                };
                scheduleAnchorSync();
              }
            })
            .catch(() => {});
        }
      } else if (isBlankHomeState(cid) && !streaming && serverStats !== null) {
        clearTelemetryStats();
      }
      const rendered = render();
      // Defer post-render overlap check to next rAF to avoid forced synchronous layout thrashing
      if ((geomChanged || rendered) && anchorVisible && !overlapCheckRaf) {
        overlapCheckRaf = requestAnimationFrame(() => {
          overlapCheckRaf = 0;
          if (!getAlive() || !badgeEl || !anchorVisible) return;
          const bRect = badgeEl.getBoundingClientRect();
          if (observedRightGroup) {
            const curR = observedRightGroup.getBoundingClientRect();
            const curStyleRight = parseFloat(badgeEl.style.right) || 0;
            const needRight = Math.max(8, Math.round(window.innerWidth - curR.left + 6));
            if (curR.width > 0 && bRect.right > curR.left - 2 && curStyleRight < needRight - 1) {
              lastAnchorSig = '';
              scheduleAnchorSync();
              return;
            }
          }
          if (bRect.width > 0 && bRect.left < lastLeftBusyRight + 8) {
            if (!tightMode) {
              tightMode = true;
              badgeEl.classList.add('is-tight');
              lastAnchorSig = '';
            } else {
              anchorVisible = false;
              badgeEl.classList.add('is-hidden');
              lastAnchorSig = '';
            }
          }
        });
      }
    }

    function detachStreamObserver() {
      if (streamObs) {
        streamObs.disconnect();
        streamObs = null;
      }
    }

    function attachStreamObserver() {
      detachStreamObserver();
      const container = findChatScrollContainer();
      if (!container) return;
      // Zero-reflow streaming observer: reads only mutated characterData / small newly appended nodes (never innerText)
      streamObs = new MutationObserver((mutations) => {
        if (!getAlive() || !streaming) return;
        const now = Date.now();
        let addedChars = '';
        for (const m of mutations) {
          if (m.type === 'characterData') {
            const cur = m.target.nodeValue || '';
            const old = m.oldValue || '';
            if (cur.length > old.length && cur.length - old.length < 600) {
              addedChars += cur.slice(old.length);
            }
          } else if (m.type === 'childList' && m.addedNodes.length > 0) {
            for (const node of m.addedNodes) {
              if (node.nodeType === 3) {
                const t = node.nodeValue || '';
                if (t.length > 0 && t.length < 600) addedChars += t;
              } else if (node.nodeType === 1) {
                // Skip large bulk mounts (e.g. expanding a folded block or virtual list recycle)
                const t = node.textContent || '';
                if (t.length > 0 && t.length < 600) addedChars += t;
              }
            }
          }
        }
        if (addedChars.length > 0 && addedChars.length < 1500) {
          const est = estimateTokens(addedChars);
          if (est > 0) {
            liveTotalEst += est;
            rollingSamples.push({ t: now, tok: est });
          }
        }
      });
      streamObs.observe(container, {
        characterData: true,
        characterDataOldValue: true,
        childList: true,
        subtree: true
      });
    }

    function tickStreamDisplay() {
      if (!getAlive() || !streaming) return;
      const now = Date.now();
      const cutoff = now - 2600;
      while (rollingSamples.length > 0 && rollingSamples[0].t < cutoff) {
        rollingSamples.shift();
      }
      if (rollingSamples.length > 0) {
        let sumTok = 0;
        for (const s of rollingSamples) sumTok += s.tok;
        const spanSec = Math.max(0.6, Math.min(2.6, (now - Math.max(cutoff, streamStartedAt)) / 1000));
        const inst = Math.min(450, sumTok / spanSec);
        liveTps = liveTps > 0 ? (liveTps * 0.45 + inst * 0.55) : inst;
      } else if (now - streamStartedAt > 3500) {
        liveTps *= 0.85;
        if (liveTps < 0.5) liveTps = 0;
      }
      render();
    }

    function startStreaming(startedAt) {
      if (streaming) return;
      streaming = true;
      streamStartedAt = startedAt || Date.now();
      liveTps = 0;
      liveTotalEst = 0;
      rollingSamples = [];
      attachStreamObserver();
      if (!streamTickTimer) {
        streamTickTimer = setInterval(tickStreamDisplay, 250);
      }
      render();
    }

    function stopStreaming() {
      if (!streaming) return;
      streaming = false;
      detachStreamObserver();
      if (streamTickTimer) {
        clearInterval(streamTickTimer);
        streamTickTimer = null;
      }
      render();
    }

    function onTelemetry(tel) {
      if (!tel) return;
      const cid = getCurrentConvId();
      if (cid) hasSeenUrlConvId = true;
      if (cid !== lastFetchedConvId) {
        lastFetchedConvId = cid;
        if (!cid) enteredBlankAt = Date.now();
        if (!cid || (serverStats && serverStats.conversationId && serverStats.conversationId !== cid)) {
          clearTelemetryStats();
        }
      }

      const ts = tel.tokenSpeed;
      const blankHome = isBlankHomeState(cid);
      let matchesConv = false;
      if (cid) {
        matchesConv = Boolean(ts && ts.conversationId === cid);
      } else if (blankHome) {
        // On blank/new-chat home page, block stale history from previous conversations.
        // Only allow freshly started streaming before the URL transitions to /c/<newId>.
        const startedAt = Number(ts && ts.startedAt) || 0;
        const freshStream = Boolean(ts && ts.streaming && (!enteredBlankAt || startedAt >= enteredBlankAt - 1500));
        matchesConv = freshStream;
        if (!freshStream && serverStats !== null) {
          clearTelemetryStats();
        }
      } else {
        matchesConv = !ts || !ts.conversationId || ts.conversationId === cid;
      }

      if (matchesConv && ts && (ts.tps > 0 || ts.outputTokens > 0 || ts.totalInputTokens > 0 || ts.realModel)) {
        serverStats = ts;
      }
      const isActive = Boolean(
        matchesConv &&
        ((ts && ts.streaming) || tel.workStatus === 'thinking' || tel.workStatus === 'working')
      );
      if (isActive) {
        startStreaming((ts && ts.startedAt) || Date.now());
      } else {
        stopStreaming();
      }
      render();
    }

    function render() {
      if (!badgeEl || !labelEl || !tipEl) return false;
      const enabled = !getConfig() || getConfig().showTokenSpeed !== false;
      if (!enabled || !anchorVisible) {
        if (lastRenderSig !== 'HIDDEN') {
          lastRenderSig = 'HIDDEN';
          badgeEl.classList.add('is-hidden');
        }
        return false;
      }

      const s = serverStats;
      const displayTps = streaming
        ? (liveTps >= 0.5 ? liveTps : (s && s.tps > 0 && s.updatedAt >= streamStartedAt ? s.tps : 0))
        : ((s && s.tps > 0) ? s.tps : (liveTps >= 0.5 ? liveTps : 0));

      const stepTotalIn = s ? (Number(s.totalInputTokens) || ((Number(s.inputTokens) || 0) + (Number(s.cacheReadTokens) || 0))) : 0;
      const sessTotalIn = s ? (Number(s.sessionTotalInputTokens) || 0) : 0;
      const sessCacheRead = s ? (Number(s.sessionCacheReadTokens) || 0) : 0;
      const totalIn = sessTotalIn > 0 ? sessTotalIn : stepTotalIn;
      const displayCacheRead = sessTotalIn > 0 ? sessCacheRead : (Number(s?.cacheReadTokens) || 0);
      const cachePct = s && typeof s.sessionCacheHitPct === 'number' && Number.isFinite(s.sessionCacheHitPct)
        ? s.sessionCacheHitPct
        : (s && typeof s.cacheHitPct === 'number' && Number.isFinite(s.cacheHitPct)
          ? s.cacheHitPct
          : (totalIn > 0 ? Math.round((displayCacheRead / totalIn) * 1000) / 10 : null));
      const stepCachePct = s && typeof s.stepCacheHitPct === 'number' && Number.isFinite(s.stepCacheHitPct)
        ? s.stepCacheHitPct
        : (stepTotalIn > 0 ? Math.round(((Number(s.cacheReadTokens) || 0) / stepTotalIn) * 1000) / 10 : null);

      const renderSig = [
        streaming ? 1 : 0,
        compactDetail ? 1 : 0,
        displayTps.toFixed(1),
        Math.round(liveTotalEst),
        cachePct === null ? '-' : cachePct.toFixed(1),
        stepCachePct === null ? '-' : stepCachePct.toFixed(1),
        displayCacheRead,
        totalIn,
        s?.outputTokens || 0,
        s?.sessionOutputTokens || 0,
        s?.sessionCalls || 0,
        s?.elapsedSec || 0,
        s?.exact ? 1 : 0,
        s?.avgTps || 0,
        s?.avgSamples || 0,
        s?.lastTps || 0,
        s?.prevTps || 0,
        s?.model || '',
        s?.realModel || '',
        s?.displayModel || '',
        s?.shortEnum || ''
      ].join('|');
      if (renderSig === lastRenderSig) return false;
      lastRenderSig = renderSig;

      badgeEl.classList.remove('is-hidden');

      badgeEl.classList.toggle('is-streaming', streaming);
      badgeEl.classList.toggle('is-waiting-token', streaming && displayTps < 0.5);

      if (streaming) {
        if (displayTps >= 0.5) {
          labelEl.textContent = compactDetail && liveTotalEst >= 1
            ? `${displayTps.toFixed(1)} t/s · ~${fmtNum(liveTotalEst)}`
            : `${displayTps.toFixed(1)} tok/s`;
        } else {
          labelEl.textContent = '… tok/s';
        }
      } else if (displayTps >= 0.5) {
        const outTok = s && s.outputTokens > 0 ? s.outputTokens : Math.round(liveTotalEst);
        labelEl.textContent = compactDetail && outTok > 0
          ? `${displayTps.toFixed(1)} t/s · ${fmtNum(outTok)}`
          : `${displayTps.toFixed(1)} tok/s`;
      } else if (s && s.outputTokens > 0) {
        labelEl.textContent = `${fmtNum(s.outputTokens)} tok`;
      } else {
        labelEl.textContent = '-- tok/s';
      }

      if (cachePartEl && cacheValEl) {
        if (cachePct !== null) {
          cachePartEl.style.display = '';
          const pctText = compactDetail
            ? `${cachePct.toFixed(1)}% (${fmtNum(displayCacheRead)})`
            : `${Math.round(cachePct)}%`;
          cacheValEl.textContent = pctText;
          cacheValEl.className = 'agypet-cache-val ' + (cachePct >= 80 ? 'is-high' : cachePct >= 40 ? 'is-mid' : 'is-low');
        } else {
          cachePartEl.style.display = 'none';
        }
      }

      if (tipRefs) {
        tipRefs.modelTxt.textContent = (s && (s.displayModel || s.model || s.realModel)) || 'Token 速率遥测';
        tipRefs.callsBadge.textContent = s && s.sessionCalls > 0
          ? `${s.sessionCalls} 次调用`
          : (streaming ? '生成中' : '待采样');
        if (s && s.realModel) {
          tipRefs.realModelRow.style.display = '';
          tipRefs.realModelVal.textContent = s.realModel;
          if (s.shortEnum && s.shortEnum !== s.realModel) {
            tipRefs.realModelTag.textContent = s.shortEnum;
            tipRefs.realModelTag.style.display = '';
          } else {
            tipRefs.realModelTag.style.display = 'none';
          }
        } else {
          tipRefs.realModelRow.style.display = 'none';
        }

        if (streaming) {
          tipRefs.speedK.textContent = '实时速率';
          tipRefs.speedVal.textContent = displayTps >= 0.5 ? `${displayTps.toFixed(1)} tok/s` : '等待首字…';
          tipRefs.speedTag.style.display = 'none';
        } else if (s && s.tps > 0) {
          tipRefs.speedK.textContent = '上步速率';
          tipRefs.speedVal.textContent = `${s.tps.toFixed(1)} tok/s`;
          if (s.exact) {
            tipRefs.speedTag.style.display = 'none';
          } else {
            tipRefs.speedTag.textContent = '估算';
            tipRefs.speedTag.style.display = '';
          }
        } else {
          tipRefs.speedK.textContent = '生成速率';
          tipRefs.speedVal.textContent = '-- tok/s';
          tipRefs.speedTag.style.display = 'none';
        }

        const avgTps = s && Number(s.avgTps) > 0 ? Number(s.avgTps) : 0;
        const avgSamples = s && Number(s.avgSamples) > 0 ? Number(s.avgSamples) : 0;
        const fellBackToServerTps = streaming && liveTps < 0.5 && displayTps > 0;
        const prevRoundTps = (streaming && !fellBackToServerTps)
          ? (s && Number(s.lastTps) > 0 ? Number(s.lastTps) : (s && Number(s.tps) > 0 ? Number(s.tps) : 0))
          : (s && Number(s.prevTps) > 0 ? Number(s.prevTps) : 0);
        if (avgTps > 0 || prevRoundTps > 0) {
          tipRefs.speedSub.style.display = '';
          tipRefs.speedSubL.style.display = avgTps > 0 ? '' : 'none';
          tipRefs.speedSubL.textContent = avgTps > 0
            ? `均速 ${avgTps.toFixed(1)} tok/s${avgSamples > 0 ? ` (${avgSamples}步)` : ''}`
            : '';
          tipRefs.speedSubR.style.display = prevRoundTps > 0 ? '' : 'none';
          tipRefs.speedSubR.textContent = prevRoundTps > 0
            ? `上一轮 ${prevRoundTps.toFixed(1)} tok/s`
            : '';
        } else {
          tipRefs.speedSub.style.display = 'none';
        }

        if (cachePct !== null) {
          const tier = cachePct >= 80 ? 'is-high' : cachePct >= 40 ? 'is-mid' : 'is-low';
          tipRefs.cacheBlock.style.display = '';
          tipRefs.cacheV.textContent = `${cachePct.toFixed(1)}%`;
          tipRefs.cacheV.className = `agypet-tip-v is-hero agypet-cache-val ${tier}`;
          tipRefs.barFill.style.width = `${Math.max(0, Math.min(100, cachePct)).toFixed(1)}%`;
          tipRefs.barFill.className = `agypet-tip-bar-fill ${tier}`;
          tipRefs.cacheSubL.textContent = `${fmtNum(displayCacheRead)} / ${fmtNum(totalIn)}`;
          tipRefs.cacheSubR.textContent = stepCachePct !== null ? `本步 ${stepCachePct.toFixed(1)}%` : '';
        } else {
          tipRefs.cacheBlock.style.display = 'none';
        }

        const showStepOut = Boolean(streaming || (s && s.outputTokens > 0));
        const showSumOut = Boolean(s && s.sessionOutputTokens > 0);
        tipRefs.divEl.style.display = (showStepOut || showSumOut) ? '' : 'none';
        if (streaming) {
          tipRefs.stepOutRow.style.display = '';
          tipRefs.stepOutK.textContent = '流式输出';
          tipRefs.stepOutV.textContent = liveTotalEst >= 1 ? `~${Math.round(liveTotalEst).toLocaleString()} tok` : '思考中…';
        } else if (s && s.outputTokens > 0) {
          tipRefs.stepOutRow.style.display = '';
          tipRefs.stepOutK.textContent = '本步输出';
          tipRefs.stepOutV.textContent = `${s.outputTokens.toLocaleString()} tok${s.elapsedSec > 0 ? ` · ${s.elapsedSec}s` : ''}`;
        } else {
          tipRefs.stepOutRow.style.display = 'none';
        }

        if (showSumOut) {
          tipRefs.sumOutRow.style.display = '';
          tipRefs.sumOutV.textContent = `${fmtNum(s.sessionOutputTokens)} tok`;
        } else {
          tipRefs.sumOutRow.style.display = 'none';
        }
      }
      return true;
    }

    function scheduleAnchorSync() {
      if (!getAlive() || anchorRaf) return;
      anchorRaf = requestAnimationFrame(() => {
        anchorRaf = 0;
        if (!getAlive() || document.hidden) return;
        syncAnchor();
      });
    }

    function scheduleRouteSync() {
      if (!getAlive() || routeCheckTimer) return;
      routeCheckTimer = setTimeout(() => {
        routeCheckTimer = null;
        if (!getAlive() || document.hidden) return;
        if (getCurrentConvId() !== lastFetchedConvId) {
          syncAnchor();
        }
      }, 120);
    }

    function init() {
      syncAnchor();
      anchorTimer = setInterval(() => {
        if (!getAlive() || document.hidden) return;
        syncAnchor();
      }, 2500);
      window.addEventListener('resize', syncAnchor);
      window.addEventListener('popstate', syncAnchor);
      window.addEventListener('hashchange', syncAnchor);
      document.addEventListener('click', scheduleRouteSync, true);
    }

    function destroy() {
      stopStreaming();
      if (anchorTimer) { clearInterval(anchorTimer); anchorTimer = null; }
      if (anchorRaf) { cancelAnimationFrame(anchorRaf); anchorRaf = 0; }
      if (routeCheckTimer) { clearTimeout(routeCheckTimer); routeCheckTimer = null; }
      if (overlapCheckRaf) { cancelAnimationFrame(overlapCheckRaf); overlapCheckRaf = 0; }
      if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
      if (footerMutObs) { footerMutObs.disconnect(); footerMutObs = null; }
      observedFooter = null;
      observedRightGroup = null;
      lastAnchorSig = '';
      lastRenderSig = '';
      lastThemeBtn = null;
      lastThemeColor = '';
      lastThemeFont = '';
      lastThemeCheckAt = 0;
      hasSeenUrlConvId = false;
      enteredBlankAt = 0;
      window.removeEventListener('resize', syncAnchor);
      window.removeEventListener('popstate', syncAnchor);
      window.removeEventListener('hashchange', syncAnchor);
      document.removeEventListener('click', scheduleRouteSync, true);
      if (badgeEl) {
        badgeEl.remove();
        badgeEl = null;
        dotEl = null;
        labelEl = null;
        cachePartEl = null;
        cacheValEl = null;
        tipEl = null;
        tipRefs = null;
      }
    }

    return { init, onTelemetry, onConfig: () => syncAnchor(), destroy };
  }

  window.__AGY_PET_MODS__.createTokenSpeedWidget = createTokenSpeedWidget;
})();
