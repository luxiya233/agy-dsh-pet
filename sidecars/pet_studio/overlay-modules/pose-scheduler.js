(function () {
  window.__AGY_PET_MODS__ = window.__AGY_PET_MODS__ || {};

  const MIN_POSE_DWELL_MS = 6500;
  const WORK_TO_IDLE_HOLD_MS = 2200;
  const WORK_PHASES = new Set(['thinking', 'coding', 'wrench', 'reading', 'searching', 'sweat', 'working']);
  const IMMEDIATE_STATES = new Set(['error', 'done', 'proud', 'spin', 'eat_tokens', 'reset_hype', 'waiting', 'pout']);

  function createPoseScheduler() {
    let currentPhase = 'idle';
    let currentAnimId = '';
    let shownAt = 0;
    let rotateAt = 0;
    let idleHoldSince = 0;
    let pendingPhase = null;

    function nextRotateDelay() {
      return Math.random() < 0.65 ? 9000 + Math.round(Math.random() * 2500) : 12000 + Math.round(Math.random() * 2500);
    }

    function isWorkPhase(phase) {
      return WORK_PHASES.has(phase);
    }

    function shouldSwitch(nextPhase, now, opts) {
      const immediate = Boolean(opts && opts.immediate) || IMMEDIATE_STATES.has(nextPhase);
      if (immediate) {
        pendingPhase = null;
        idleHoldSince = 0;
        currentPhase = nextPhase;
        shownAt = now;
        rotateAt = 0;
        return { allow: true, phase: nextPhase, reason: 'immediate' };
      }

      if (!isWorkPhase(nextPhase)) {
        pendingPhase = null;
        if (isWorkPhase(currentPhase)) {
          if (!idleHoldSince) idleHoldSince = now;
          if (now - idleHoldSince < WORK_TO_IDLE_HOLD_MS) {
            return { allow: false, phase: currentPhase, reason: 'idle-hold' };
          }
          idleHoldSince = 0;
        }
        if (currentPhase === nextPhase) return { allow: false, phase: currentPhase, reason: 'same' };
        currentPhase = nextPhase;
        shownAt = now;
        rotateAt = 0;
        return { allow: true, phase: nextPhase, reason: 'idle' };
      }

      idleHoldSince = 0;
      if (!isWorkPhase(currentPhase)) {
        currentPhase = nextPhase;
        shownAt = now;
        rotateAt = now + nextRotateDelay();
        pendingPhase = null;
        return { allow: true, phase: nextPhase, reason: 'enter-work' };
      }

      if (nextPhase !== currentPhase) {
        pendingPhase = nextPhase;
        if (now - shownAt >= MIN_POSE_DWELL_MS) {
          currentPhase = pendingPhase;
          pendingPhase = null;
          shownAt = now;
          rotateAt = now + nextRotateDelay();
          return { allow: true, phase: currentPhase, reason: 'phase-change' };
        }
        return { allow: false, phase: currentPhase, reason: 'dwell-guard' };
      }

      if (rotateAt > 0 && now >= rotateAt && now - shownAt >= MIN_POSE_DWELL_MS) {
        shownAt = now;
        rotateAt = now + nextRotateDelay();
        return { allow: true, phase: currentPhase, reason: 'rotate' };
      }

      return { allow: false, phase: currentPhase, reason: 'keep' };
    }

    function markPlayed(animId, now) {
      currentAnimId = animId || '';
      if (now) shownAt = now;
    }

    function commitPhase(phase, animId, now) {
      pendingPhase = null;
      idleHoldSince = 0;
      currentPhase = phase || 'thinking';
      currentAnimId = animId || '';
      shownAt = now || Date.now();
      rotateAt = isWorkPhase(currentPhase) ? shownAt + nextRotateDelay() : 0;
    }

    function tickPending(now) {
      if (pendingPhase && now - shownAt >= MIN_POSE_DWELL_MS) {
        const next = pendingPhase;
        pendingPhase = null;
        currentPhase = next;
        shownAt = now;
        rotateAt = now + nextRotateDelay();
        return { allow: true, phase: next, reason: 'pending-flush' };
      }
      if (isWorkPhase(currentPhase) && rotateAt > 0 && now >= rotateAt && now - shownAt >= MIN_POSE_DWELL_MS) {
        shownAt = now;
        rotateAt = now + nextRotateDelay();
        return { allow: true, phase: currentPhase, reason: 'rotate' };
      }
      return { allow: false, phase: currentPhase, reason: 'none' };
    }

    function reset() {
      currentPhase = 'idle';
      currentAnimId = '';
      shownAt = 0;
      rotateAt = 0;
      idleHoldSince = 0;
      pendingPhase = null;
    }

    return {
      isWorkPhase,
      shouldSwitch,
      markPlayed,
      commitPhase,
      tickPending,
      reset,
      getState: () => ({ currentPhase, currentAnimId, pendingPhase })
    };
  }

  window.__AGY_PET_MODS__.createPoseScheduler = createPoseScheduler;
})();
