(function () {
  'use strict';
  window.__AGY_PET_MODS__ = window.__AGY_PET_MODS__ || {};

  function buildOverlayCss({ STAGE_ID, MENU_ID, TPS_BADGE_ID }) {
  return `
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
    .agypet-sprite-wrap.is-petted { transform: scaleX(1.05) scaleY(0.95) rotate(-3deg); }
    .agypet-sprite-wrap.is-peeking-left { transform: rotate(12deg); }
    .agypet-sprite-wrap.is-peeking-right { transform: rotate(-12deg); }
    .agypet-sprite-wrap.is-shock { animation: agypetShock 0.36s ease-in-out; }
    @keyframes agypetShock {
      0%, 100% { transform: translateX(0); }
      20% { transform: translateX(-7px) rotate(-4deg); }
      45% { transform: translateX(7px) rotate(4deg); }
      70% { transform: translateX(-4px) rotate(-2deg); }
    }
    .agypet-actor.is-peeking-left .agypet-bubble {
      left: 58%;
      right: auto;
      transform: translateX(0) translateY(6px) scale(0.92);
    }
    .agypet-actor.is-peeking-left .agypet-bubble.is-open {
      transform: translateX(0) translateY(0) scale(1);
    }
    .agypet-actor.is-peeking-left .agypet-bubble::after {
      left: 24px;
      right: auto;
      transform: rotate(45deg);
    }
    .agypet-actor.is-peeking-right .agypet-bubble {
      left: auto;
      right: 58%;
      transform: translateX(0) translateY(6px) scale(0.92);
    }
    .agypet-actor.is-peeking-right .agypet-bubble.is-open {
      transform: translateX(0) translateY(0) scale(1);
    }
    .agypet-actor.is-peeking-right .agypet-bubble::after {
      left: auto;
      right: 24px;
      transform: rotate(45deg);
    }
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
    .agypet-bubble[data-kind="error"] {
      background: rgba(254, 242, 242, 0.98);
      border-color: #ef4444;
      color: #7f1d1d;
    }
    .agypet-bubble[data-kind="error"]::after {
      background: rgba(254, 242, 242, 0.98);
      border-color: #ef4444;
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
    #${TPS_BADGE_ID} {
      position: fixed;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 24px;
      padding: 0 8px;
      border-radius: 999px;
      border: 1px solid transparent;
      background: transparent;
      color: rgb(63, 63, 70);
      font-size: 11.5px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      line-height: 1;
      white-space: nowrap;
      opacity: 0.88;
      user-select: none;
      pointer-events: auto;
      cursor: pointer;
      z-index: 30;
      transition: opacity 0.16s ease, background-color 0.16s ease, border-color 0.16s ease;
    }
    #${TPS_BADGE_ID}:hover {
      opacity: 1;
      background: rgba(128, 128, 128, 0.12);
    }
    #${TPS_BADGE_ID}.is-streaming {
      opacity: 0.98;
      background: rgba(139, 92, 246, 0.10);
      border-color: rgba(139, 92, 246, 0.24);
    }
    #${TPS_BADGE_ID}.is-hidden {
      display: none !important;
    }
    #${TPS_BADGE_ID} .agypet-tps-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #94a3b8;
      flex-shrink: 0;
      transition: background-color 0.2s ease;
    }
    #${TPS_BADGE_ID}.is-streaming .agypet-tps-dot {
      background: #10b981;
      box-shadow: 0 0 6px rgba(16, 185, 129, 0.75);
      animation: agypetTpsPulse 1.1s ease-in-out infinite;
    }
    #${TPS_BADGE_ID}.is-waiting-token .agypet-tps-dot {
      background: #8b5cf6;
      box-shadow: 0 0 6px rgba(139, 92, 246, 0.75);
    }
    @keyframes agypetTpsPulse {
      0%, 100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(0.72); opacity: 0.55; }
    }
    #${TPS_BADGE_ID} .agypet-tps-tip {
      position: absolute;
      box-sizing: border-box;
      right: 0;
      bottom: calc(100% + 10px);
      width: 292px;
      max-width: calc(100vw - 16px);
      padding: 12px 14px 10px;
      border-radius: 14px;
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.11);
      box-shadow: 0 14px 36px -8px rgba(15, 23, 42, 0.18), 0 3px 10px rgba(15, 23, 42, 0.07);
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
      color: #0f172a;
      font-family: "Google Sans Flex", "Google Sans", "Segoe UI", "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif;
      font-size: 13px;
      line-height: 1.4;
      -webkit-font-smoothing: auto;
      text-align: left;
      white-space: normal;
      opacity: 0;
      transform: translateY(5px);
      transform-origin: bottom right;
      pointer-events: none;
      transition: opacity 0.16s ease, transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
      z-index: 40;
    }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-tps-tip {
      background: #171a24;
      border-color: rgba(255, 255, 255, 0.12);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.50);
      color: #f1f5f9;
    }
    @media (min-resolution: 1.5dppx) {
      #${TPS_BADGE_ID} .agypet-tps-tip {
        background: rgba(255, 255, 255, 0.94);
        backdrop-filter: blur(18px) saturate(170%);
        -webkit-backdrop-filter: blur(18px) saturate(170%);
      }
      #${TPS_BADGE_ID}.is-dark-ui .agypet-tps-tip {
        background: rgba(23, 26, 36, 0.94);
      }
    }
    #${TPS_BADGE_ID}.tip-left .agypet-tps-tip {
      left: 0;
      right: auto;
      transform-origin: bottom left;
    }
    #${TPS_BADGE_ID}:hover .agypet-tps-tip,
    #${TPS_BADGE_ID}.is-tip-open .agypet-tps-tip {
      opacity: 1;
      transform: translateY(0);
    }
    #${TPS_BADGE_ID} .agypet-tip-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 9px;
      margin-bottom: 9px;
      border-bottom: 1px solid rgba(15, 23, 42, 0.08);
    }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-tip-head {
      border-bottom-color: rgba(148, 163, 184, 0.16);
    }
    #${TPS_BADGE_ID} .agypet-tip-model {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      font-weight: 600;
      flex: 1;
      min-width: 0;
      overflow: hidden;
    }
    #${TPS_BADGE_ID} .agypet-tip-model-txt {
      display: block;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${TPS_BADGE_ID} .agypet-tip-calls {
      font-size: 12px;
      font-weight: 400;
      padding: 2px 8px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.06);
      color: #475569;
      flex-shrink: 0;
      white-space: nowrap;
    }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-tip-calls {
      background: rgba(148, 163, 184, 0.14);
      color: #cbd5e1;
    }
    #${TPS_BADGE_ID} .agypet-tip-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
    }
    #${TPS_BADGE_ID} .agypet-tip-k {
      font-size: 13px;
      font-weight: 400;
      color: #475569;
      white-space: nowrap;
      flex-shrink: 0;
    }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-tip-k {
      color: #cbd5e1;
    }
    #${TPS_BADGE_ID} .agypet-tip-v {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 13px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    #${TPS_BADGE_ID} .agypet-tip-v.is-hero {
      font-size: 14px;
      font-weight: 600;
    }
    #${TPS_BADGE_ID} .agypet-tip-tag {
      font-size: 12px;
      font-weight: 400;
      padding: 1px 6px;
      border-radius: 999px;
      background: rgba(139, 92, 246, 0.12);
      color: #6d28d9;
    }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-tip-tag {
      background: rgba(167, 139, 250, 0.18);
      color: #c4b5fd;
    }
    #${TPS_BADGE_ID} .agypet-tip-bar-track {
      width: 100%;
      height: 5px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.08);
      overflow: hidden;
      margin: 3px 0 6px;
    }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-tip-bar-track {
      background: rgba(148, 163, 184, 0.16);
    }
    #${TPS_BADGE_ID} .agypet-tip-bar-fill {
      height: 100%;
      width: 0%;
      border-radius: 999px;
      background: #047857;
      transition: width 0.25s ease, background-color 0.2s ease;
    }
    #${TPS_BADGE_ID} .agypet-tip-bar-fill.is-high { background: #10b981; }
    #${TPS_BADGE_ID} .agypet-tip-bar-fill.is-mid { background: #f59e0b; }
    #${TPS_BADGE_ID} .agypet-tip-bar-fill.is-low { background: #f43f5e; }
    #${TPS_BADGE_ID} .agypet-tip-sub {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 12px;
      font-weight: 400;
      color: #475569;
      font-variant-numeric: tabular-nums;
      margin-bottom: 9px;
    }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-tip-sub {
      color: #94a3b8;
    }
    #${TPS_BADGE_ID} .agypet-tip-div {
      height: 1px;
      background: rgba(15, 23, 42, 0.08);
      margin: 7px 0 8px;
    }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-tip-div {
      background: rgba(148, 163, 184, 0.14);
    }
    #${TPS_BADGE_ID} .agypet-tip-foot {
      margin-top: 7px;
      padding-top: 7px;
      border-top: 1px solid rgba(15, 23, 42, 0.08);
      font-size: 12px;
      font-weight: 400;
      color: #64748b;
      text-align: center;
      letter-spacing: 0.1px;
    }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-tip-foot {
      border-top-color: rgba(148, 163, 184, 0.14);
      color: #94a3b8;
    }
    #${TPS_BADGE_ID} .agypet-tps-sep {
      opacity: 0.4;
      margin: 0 1px;
    }
    #${TPS_BADGE_ID} .agypet-cache-part {
      display: inline-flex;
      align-items: center;
      gap: 3px;
    }
    #${TPS_BADGE_ID}.is-tight .agypet-cache-part {
      display: none;
    }
    #${TPS_BADGE_ID} .agypet-cache-val {
      font-weight: 600;
    }
    #${TPS_BADGE_ID} .agypet-cache-val.is-high { color: #047857; }
    #${TPS_BADGE_ID} .agypet-cache-val.is-mid { color: #b45309; }
    #${TPS_BADGE_ID} .agypet-cache-val.is-low { color: #be123c; }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-cache-val.is-high { color: #34d399; }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-cache-val.is-mid { color: #fbbf24; }
    #${TPS_BADGE_ID}.is-dark-ui .agypet-cache-val.is-low { color: #fb7185; }

    /* ---- Antigravity Native Model Selector & Submenu Beautification ---- */
    html:not(#_) body [role="menu"]:is(
      :has([data-testid="model-selector-panel"]),
      :has([data-testid="model-selector-effort-header"]),
      :has([data-testid="model-quota-panel"]),
      :has([data-testid="orchestrator-picker-row"])
    ) {
      --agypet-mm-accent: var(--prism-accent, #6366f1);
      --agypet-mm-accent-fg: var(--prism-accent, #4f46e5);
      --agypet-mm-bg: #ffffff;
      --agypet-mm-fg: #0f172a;
      --agypet-mm-sub: #334155;
      --agypet-mm-muted: #64748b;
      --agypet-mm-border: rgba(15, 23, 42, 0.11);
      --agypet-mm-sep: rgba(15, 23, 42, 0.08);
      --agypet-mm-hover: rgba(15, 23, 42, 0.055);
      --agypet-mm-pill-bg: rgba(15, 23, 42, 0.055);
      --agypet-mm-pill-fg: #475569;
      --agypet-mm-icon-bg: rgba(15, 23, 42, 0.045);
      --agypet-mm-icon-border: rgba(15, 23, 42, 0.06);
      --agypet-mm-icon-active-bg: color-mix(in srgb, var(--agypet-mm-accent) 13%, #ffffff);
      --agypet-mm-tile-bg: #f8fafc;
      --agypet-mm-tile-border: rgba(15, 23, 42, 0.07);
      background: var(--agypet-mm-bg) !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      border: 1px solid var(--agypet-mm-border) !important;
      border-radius: 16px !important;
      padding: 8px !important;
      box-sizing: border-box !important;
      box-shadow:
        0 18px 46px -14px rgba(15, 23, 42, 0.22),
        0 4px 14px -2px rgba(15, 23, 42, 0.08) !important;
      color: var(--agypet-mm-fg) !important;
      font-family: "Google Sans Flex", "Google Sans", "Segoe UI", "Microsoft YaHei UI", "PingFang SC", system-ui, -apple-system, sans-serif !important;
      -webkit-font-smoothing: auto;
    }
    html:not(#_):is(.dark, .vscode-dark, [data-theme="dark"], [data-prism-theme="dark"]) body [role="menu"]:is(
      :has([data-testid="model-selector-panel"]),
      :has([data-testid="model-selector-effort-header"]),
      :has([data-testid="model-quota-panel"]),
      :has([data-testid="orchestrator-picker-row"])
    ),
    html:not(#_) body:is(.dark, .vscode-dark, [data-agy-theme="dark"]) [role="menu"]:is(
      :has([data-testid="model-selector-panel"]),
      :has([data-testid="model-selector-effort-header"]),
      :has([data-testid="model-quota-panel"]),
      :has([data-testid="orchestrator-picker-row"])
    ) {
      --agypet-mm-accent-fg: color-mix(in srgb, var(--prism-accent, #818cf8) 68%, #ffffff);
      --agypet-mm-bg: #171a24;
      --agypet-mm-fg: #f1f5f9;
      --agypet-mm-sub: #cbd5e1;
      --agypet-mm-muted: #94a3b8;
      --agypet-mm-border: rgba(255, 255, 255, 0.12);
      --agypet-mm-sep: rgba(255, 255, 255, 0.09);
      --agypet-mm-hover: rgba(255, 255, 255, 0.08);
      --agypet-mm-pill-bg: rgba(255, 255, 255, 0.09);
      --agypet-mm-pill-fg: #cbd5e1;
      --agypet-mm-icon-bg: rgba(255, 255, 255, 0.07);
      --agypet-mm-icon-border: rgba(255, 255, 255, 0.09);
      --agypet-mm-icon-active-bg: color-mix(in srgb, var(--agypet-mm-accent) 24%, #1e2230);
      --agypet-mm-tile-bg: rgba(255, 255, 255, 0.045);
      --agypet-mm-tile-border: rgba(255, 255, 255, 0.08);
      box-shadow:
        0 22px 54px -12px rgba(0, 0, 0, 0.60),
        0 4px 16px rgba(0, 0, 0, 0.36) !important;
    }
    /* Enable frosted glass only on HiDPI (>=1.5x) so 1x Windows preserves native ClearType CJK sharpness */
    @media (min-resolution: 1.5dppx) {
      html:not(#_) body [role="menu"]:is(
        :has([data-testid="model-selector-panel"]),
        :has([data-testid="model-selector-effort-header"]),
        :has([data-testid="model-quota-panel"]),
        :has([data-testid="orchestrator-picker-row"])
      ) {
        background: rgba(255, 255, 255, 0.94) !important;
        backdrop-filter: blur(22px) saturate(180%) !important;
        -webkit-backdrop-filter: blur(22px) saturate(180%) !important;
      }
      html:not(#_):is(.dark, .vscode-dark, [data-theme="dark"], [data-prism-theme="dark"]) body [role="menu"]:is(
        :has([data-testid="model-selector-panel"]),
        :has([data-testid="model-selector-effort-header"]),
        :has([data-testid="model-quota-panel"]),
        :has([data-testid="orchestrator-picker-row"])
      ),
      html:not(#_) body:is(.dark, .vscode-dark, [data-agy-theme="dark"]) [role="menu"]:is(
        :has([data-testid="model-selector-panel"]),
        :has([data-testid="model-selector-effort-header"]),
        :has([data-testid="model-quota-panel"]),
        :has([data-testid="orchestrator-picker-row"])
      ) {
        background: rgba(22, 25, 35, 0.93) !important;
      }
    }
    html:not(#_) body [role="menu"]:has([data-testid="model-selector-panel"]) {
      width: 338px !important;
      min-width: 338px !important;
      max-width: 338px !important;
    }
    html:not(#_) body [role="menu"][data-nested]:has([data-testid="orchestrator-picker-row"]) {
      width: 296px !important;
      min-width: 296px !important;
      max-width: 324px !important;
      gap: 2px !important;
    }
    html:not(#_) body [role="menu"][data-nested]:has([data-testid="model-selector-effort-header"]) {
      width: 176px !important;
      min-width: 176px !important;
      max-width: 200px !important;
      gap: 2px !important;
    }
    html:not(#_) body [role="menu"][data-nested]:has([data-testid="model-quota-panel"]) {
      width: 316px !important;
      min-width: 316px !important;
      max-width: 348px !important;
    }
    html:not(#_) body [role="menu"]:is(
      :has([data-testid="model-selector-panel"]),
      :has([data-testid="model-selector-effort-header"]),
      :has([data-testid="model-quota-panel"]),
      :has([data-testid="orchestrator-picker-row"])
    ) * {
      text-decoration: none !important;
      text-decoration-line: none !important;
    }

    /* Section eyebrow headers (integer 12px + weight 400 keeps Windows 1x CJK razor-sharp) */
    html:not(#_) body [data-testid="model-selector-header"],
    html:not(#_) body [data-testid="model-selector-effort-header"],
    html:not(#_) body [data-testid="model-quota-panel"] > div:first-child {
      display: flex !important;
      align-items: center !important;
      gap: 7px !important;
      padding: 4px 10px 7px !important;
      font-size: 12px !important;
      font-weight: 400 !important;
      letter-spacing: 0.02em !important;
      color: var(--agypet-mm-muted) !important;
    }
    html:not(#_) body [data-testid="model-selector-effort-header"] {
      justify-content: space-between !important;
    }
    html:not(#_) body [data-testid="model-selector-header"]::before,
    html:not(#_) body [data-testid="model-quota-panel"] > div:first-child > span:first-child::before {
      content: "";
      display: inline-block;
      width: 6px;
      height: 6px;
      border-radius: 999px;
      background: var(--agypet-mm-accent);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--agypet-mm-accent) 18%, transparent);
      flex-shrink: 0;
    }
    html:not(#_) body [data-testid="model-quota-panel"] > div:first-child > span:first-child::before {
      margin-right: 7px;
      vertical-align: 1px;
    }

    /* Model rows, Orchestrator row & Orchestrator submenu picker rows */
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group-row"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-orchestrator"],
      [role="menu"] [data-testid="orchestrator-picker-row"]
    ) {
      min-height: 36px !important;
      padding: 6px 10px !important;
      border-radius: 10px !important;
      margin: 1px 0 !important;
      gap: 8px !important;
      font-size: 13px !important;
      font-weight: 500 !important;
      transition: background-color 140ms ease, box-shadow 140ms ease, color 140ms ease !important;
    }
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group-row"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-orchestrator"],
      [role="menu"] [data-testid="orchestrator-picker-row"]
    ) > span:first-child {
      gap: 8px !important;
      align-items: center !important;
    }

    /* Subtle divider before the first Claude row (uses ~ so Base UI inserting an inline portal after Orchestrator NEVER collapses the gap!) */
    html:not(#_) body [data-testid="model-selector-panel"] [role="menuitem"]:not([data-model-base^="Claude"]) ~ [role="menuitem"][data-model-base^="Claude"]:not([role="menuitem"][data-model-base^="Claude"] ~ [role="menuitem"][data-model-base^="Claude"]) {
      margin-top: 10px !important;
      position: relative !important;
    }
    html:not(#_) body [data-testid="model-selector-panel"] [role="menuitem"]:not([data-model-base^="Claude"]) ~ [role="menuitem"][data-model-base^="Claude"]:not([role="menuitem"][data-model-base^="Claude"] ~ [role="menuitem"][data-model-base^="Claude"])::before {
      content: "";
      position: absolute;
      left: 10px;
      right: 10px;
      top: -5px;
      height: 1px;
      background: var(--agypet-mm-sep);
      pointer-events: none;
    }

    /* Icon tile + Orchestrator CSS vector mask inheriting live accent */
    html:not(#_) body :is(
      [data-testid="model-selector-panel"],
      [role="menu"]:has([data-testid="orchestrator-picker-row"])
    ) img[data-testid="model-selector-icon"] {
      width: 24px !important;
      height: 24px !important;
      padding: 4px !important;
      box-sizing: border-box !important;
      border-radius: 7px !important;
      background: var(--agypet-mm-icon-bg) !important;
      border: 1px solid var(--agypet-mm-icon-border) !important;
      transition: background-color 140ms ease, border-color 140ms ease;
    }
    html:not(#_) body [data-testid="model-selector-orchestrator"] span[data-icon] {
      position: relative !important;
      width: 24px !important;
      height: 24px !important;
      box-sizing: border-box !important;
      border-radius: 7px !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      background: color-mix(in srgb, var(--agypet-mm-accent) 13%, var(--agypet-mm-icon-bg)) !important;
      border: 1px solid color-mix(in srgb, var(--agypet-mm-accent) 24%, transparent) !important;
    }
    html:not(#_) body [data-testid="model-selector-orchestrator"] span[data-icon]::after {
      content: "";
      width: 14px;
      height: 14px;
      display: block;
      background-color: var(--agypet-mm-accent-fg);
      -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='5.5' r='2.3'/%3E%3Ccircle cx='6' cy='18' r='2.3'/%3E%3Ccircle cx='18' cy='18' r='2.3'/%3E%3Cpath d='M12 7.8v3.7m0 0-4.4 4.4m4.4-4.4 4.4 4.4'/%3E%3C/svg%3E") center/contain no-repeat;
      mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='5.5' r='2.3'/%3E%3Ccircle cx='6' cy='18' r='2.3'/%3E%3Ccircle cx='18' cy='18' r='2.3'/%3E%3Cpath d='M12 7.8v3.7m0 0-4.4 4.4m4.4-4.4 4.4 4.4'/%3E%3C/svg%3E") center/contain no-repeat;
    }

    /* Matching Orchestrator icon on the bottom composer trigger button */
    html:not(#_) body [data-testid="model-selector-trigger"]:is(
      [data-model-label^="Orchestrator"],
      [aria-label*="Orchestrator"]
    ):not(:has(img[data-testid="model-selector-icon"]))::before {
      content: "";
      display: inline-block;
      width: 14px;
      height: 14px;
      flex-shrink: 0;
      margin-right: 1px;
      background-color: var(--prism-accent, #4f46e5);
      -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='5.5' r='2.3'/%3E%3Ccircle cx='6' cy='18' r='2.3'/%3E%3Ccircle cx='18' cy='18' r='2.3'/%3E%3Cpath d='M12 7.8v3.7m0 0-4.4 4.4m4.4-4.4 4.4 4.4'/%3E%3C/svg%3E") center/contain no-repeat;
      mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='5.5' r='2.3'/%3E%3Ccircle cx='6' cy='18' r='2.3'/%3E%3Ccircle cx='18' cy='18' r='2.3'/%3E%3Cpath d='M12 7.8v3.7m0 0-4.4 4.4m4.4-4.4 4.4 4.4'/%3E%3C/svg%3E") center/contain no-repeat;
    }
    html:not(#_):is(.dark, .vscode-dark, [data-theme="dark"], [data-prism-theme="dark"]) body [data-testid="model-selector-trigger"]:is(
      [data-model-label^="Orchestrator"],
      [aria-label*="Orchestrator"]
    ):not(:has(img[data-testid="model-selector-icon"]))::before,
    html:not(#_) body:is(.dark, .vscode-dark, [data-agy-theme="dark"]) [data-testid="model-selector-trigger"]:is(
      [data-model-label^="Orchestrator"],
      [aria-label*="Orchestrator"]
    ):not(:has(img[data-testid="model-selector-icon"]))::before {
      background-color: color-mix(in srgb, var(--prism-accent, #818cf8) 68%, #ffffff);
    }

    /* Typography: model names (English variable font) & effort micro-pills (integer 12px) */
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group"],
      [data-testid="model-selector-orchestrator"] > span:first-child > span:nth-child(2),
      [data-testid="orchestrator-picker-row"] > span:first-child > span:nth-child(2)
    ) {
      font-size: 13px !important;
      font-weight: 500 !important;
      letter-spacing: -0.01em !important;
      color: var(--agypet-mm-fg) !important;
    }
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group"] + span,
      [data-testid="model-selector-orchestrator-model"],
      [data-testid="orchestrator-picker-row"] > span:first-child > span:nth-child(3)
    ) {
      font-size: 12px !important;
      font-weight: 400 !important;
      line-height: 1.25 !important;
      padding: 1px 6px !important;
      border-radius: 6px !important;
      background: var(--agypet-mm-pill-bg) !important;
      color: var(--agypet-mm-pill-fg) !important;
      opacity: 1 !important;
    }
    /* Surgically hide ONLY verified "新" / "New" badges tagged by modelMenuEnhancer */
    html:not(#_) body [data-testid="model-selector-panel"] [data-agypet-new-badge="1"] {
      display: none !important;
    }

    /* Active selected model row (effort-group rows, Orchestrator, and Orchestrator picker rows) */
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group-row"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-orchestrator"],
      [role="menu"] [data-testid="orchestrator-picker-row"]
    ):has(> span.ml-auto) {
      background: color-mix(in srgb, var(--agypet-mm-accent) 11%, transparent) !important;
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--agypet-mm-accent) 26%, transparent) !important;
    }
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group-row"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-orchestrator"],
      [role="menu"] [data-testid="orchestrator-picker-row"]
    ):has(> span.ml-auto) :is(
      [data-testid="model-selector-effort-group"],
      > span:first-child > span:nth-child(2)
    ) {
      font-weight: 600 !important;
    }
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group-row"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-orchestrator"],
      [role="menu"] [data-testid="orchestrator-picker-row"]
    ):has(> span.ml-auto) :is(img[data-testid="model-selector-icon"], span[data-icon]) {
      background-color: var(--agypet-mm-icon-active-bg) !important;
      border-color: color-mix(in srgb, var(--agypet-mm-accent) 32%, transparent) !important;
    }
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group-row"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-orchestrator"],
      [role="menu"] [data-testid="orchestrator-picker-row"]
    ):has(> span.ml-auto) :is(
      [data-testid="model-selector-effort-group"] + span,
      [data-testid="model-selector-orchestrator-model"],
      > span:first-child > span:nth-child(3)
    ) {
      background: color-mix(in srgb, var(--agypet-mm-accent) 16%, transparent) !important;
      color: var(--agypet-mm-accent-fg) !important;
    }
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group-row"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-orchestrator"],
      [role="menu"] [data-testid="orchestrator-picker-row"]
    ):has(> span.ml-auto) > span.ml-auto {
      color: var(--agypet-mm-accent-fg) !important;
    }

    /* Hover & keyboard-highlighted states */
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group-row"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-orchestrator"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-view-usage"],
      [role="menu"] [data-testid="orchestrator-picker-row"]
    ):is(:hover, [data-highlighted], :focus-visible) {
      background: var(--agypet-mm-hover) !important;
    }
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group-row"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-orchestrator"],
      [role="menu"] [data-testid="orchestrator-picker-row"]
    ):has(> span.ml-auto):is(:hover, [data-highlighted], :focus-visible) {
      background: color-mix(in srgb, var(--agypet-mm-accent) 16%, transparent) !important;
    }
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group-row"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-orchestrator"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-view-usage"],
      [role="menu"] [data-testid="orchestrator-picker-row"]
    ) > span:last-child {
      transition: transform 140ms ease, opacity 140ms ease;
    }
    html:not(#_) body :is(
      [data-testid="model-selector-panel"] [data-testid="model-selector-effort-group-row"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-orchestrator"],
      [data-testid="model-selector-panel"] [data-testid="model-selector-view-usage"],
      [role="menu"] [data-testid="orchestrator-picker-row"]
    ):is(:hover, [data-highlighted]) > span:last-child {
      opacity: 0.9 !important;
      transform: translateX(1.5px);
    }

    /* Separators */
    html:not(#_) body [data-testid="model-selector-panel"] [role="separator"] {
      height: 1px !important;
      margin: 7px 6px !important;
      background: var(--agypet-mm-sep) !important;
    }

    /* View usage trigger row (weight 400 keeps CJK crisp on Windows 1x) */
    html:not(#_) body [data-testid="model-selector-view-usage"] {
      min-height: 36px !important;
      padding: 6px 10px !important;
      border-radius: 10px !important;
      font-size: 13px !important;
      font-weight: 400 !important;
      color: var(--agypet-mm-fg) !important;
    }
    html:not(#_) body [data-testid="model-selector-view-usage"] > span:first-child {
      gap: 8px !important;
      align-items: center !important;
    }
    html:not(#_) body [data-testid="model-selector-view-usage"] > span:first-child svg {
      width: 24px !important;
      height: 24px !important;
      padding: 4px !important;
      box-sizing: border-box !important;
      border-radius: 7px !important;
      background: color-mix(in srgb, var(--agypet-mm-accent) 12%, var(--agypet-mm-icon-bg)) !important;
      border: 1px solid color-mix(in srgb, var(--agypet-mm-accent) 22%, transparent) !important;
      color: var(--agypet-mm-accent-fg) !important;
      flex-shrink: 0 !important;
    }

    /* Hide promotional AI Ultra upsell footer and its preceding separator */
    html:not(#_) body [data-testid="model-selector-panel"] [data-testid="model-selector-plan-footer"],
    html:not(#_) body [data-testid="model-selector-panel"] [role="separator"]:has(+ [data-testid="model-selector-plan-footer"]) {
      display: none !important;
    }

    /* Effort submenu items */
    html:not(#_) body [role="menu"]:has([data-testid="model-selector-effort-header"]) [role="group"] {
      gap: 3px !important;
    }
    html:not(#_) body [role="menu"]:has([data-testid="model-selector-effort-header"]) [role="menuitemradio"] {
      min-height: 32px !important;
      padding: 5px 10px !important;
      border-radius: 9px !important;
      margin: 0 !important;
      font-size: 13px !important;
      font-weight: 500 !important;
      color: var(--agypet-mm-sub) !important;
      transition: background-color 140ms ease, box-shadow 140ms ease !important;
    }
    html:not(#_) body [role="menu"]:has([data-testid="model-selector-effort-header"]) [role="menuitemradio"]:is(:hover, [data-highlighted]) {
      background: var(--agypet-mm-hover) !important;
      color: var(--agypet-mm-fg) !important;
    }
    html:not(#_) body [role="menu"]:has([data-testid="model-selector-effort-header"]) [role="menuitemradio"][data-checked] {
      background: color-mix(in srgb, var(--agypet-mm-accent) 12%, transparent) !important;
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--agypet-mm-accent) 26%, transparent) !important;
      font-weight: 600 !important;
      color: var(--agypet-mm-accent-fg) !important;
    }

    /* Usage quota submenu tiles (integer 12/13px + weight 400 for crisp Windows 1x CJK) */
    html:not(#_) body [data-testid="model-quota-panel"] [role="group"] {
      gap: 6px !important;
      margin-bottom: 10px !important;
    }
    html:not(#_) body [data-testid="model-quota-panel"] [role="group"]:last-child {
      margin-bottom: 0 !important;
    }
    html:not(#_) body [data-testid="model-quota-panel"] [role="presentation"] {
      font-size: 12px !important;
      font-weight: 400 !important;
      padding: 4px 8px 2px !important;
      letter-spacing: 0.01em !important;
      color: var(--agypet-mm-sub) !important;
    }
    html:not(#_) body [data-testid="model-quota-panel"] [role="group"] > div.grid {
      padding: 8px 10px !important;
      border-radius: 10px !important;
      background: var(--agypet-mm-tile-bg) !important;
      border: 1px solid var(--agypet-mm-tile-border) !important;
      row-gap: 3px !important;
      font-variant-numeric: tabular-nums !important;
    }
    html:not(#_) body [data-testid="model-quota-panel"] [role="group"] > div.grid > span:first-child {
      font-size: 13px !important;
      font-weight: 400 !important;
      color: var(--agypet-mm-fg) !important;
    }
    html:not(#_) body [data-testid="model-quota-panel"] [role="group"] > div.grid > span:nth-child(2) > span:first-child {
      font-size: 13px !important;
      font-weight: 400 !important;
      color: var(--agypet-mm-fg) !important;
    }
    html:not(#_) body [data-testid="model-quota-panel"] [role="group"] > div.grid > span.col-span-2 {
      font-size: 12px !important;
      font-weight: 400 !important;
      color: var(--agypet-mm-muted) !important;
      opacity: 1 !important;
    }
  `;
  }

  window.__AGY_PET_MODS__.buildOverlayCss = buildOverlayCss;
})();
