(function () {
  window.__AGY_PET_MODS__ = window.__AGY_PET_MODS__ || {};

  const NOTES = {
    pet: [{ hz: 1046.5, endHz: 987.77, length: 0.19, peak: 0.045, overtone: 0.1, cutoff: 2600 }],
    poke: [{ hz: 392, length: 0.105, peak: 0.048, overtone: 0.22, cutoff: 1750 }],
    pout: [
      { hz: 330, endHz: 261.63, at: 0, length: 0.14, peak: 0.045, overtone: 0.18, cutoff: 1500 },
      { hz: 246.94, endHz: 220, at: 0.11, length: 0.16, peak: 0.04, overtone: 0.16, cutoff: 1400 }
    ],
    bell: [{ hz: 1760, length: 0.24, peak: 0.052, overtone: 0.32, cutoff: 4800 }],
    pop: [{ hz: 620, endHz: 370, length: 0.11, peak: 0.032, overtone: 0.08, cutoff: 1400 }],
    compaction: [1174.66, 1567.98, 2093].map((hz, i) => ({
      hz, at: i * 0.09, length: 0.26, peak: 0.038, overtone: 0.2, cutoff: 4200
    })),
    done: [523.25, 659.25, 783.99].map((hz, i) => ({
      hz, at: i * 0.092, length: 0.29, peak: 0.052 - i * 0.004, overtone: 0.15, cutoff: 2350
    })),
    resetHype: [523.25, 659.25, 783.99, 1046.5].map((hz, i) => ({
      hz, at: i * 0.08, length: 0.28, peak: 0.048, overtone: 0.22, cutoff: 3600
    }))
  };

  function createSfxPlayer(isEnabled, getVolume) {
    let ctx = null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;

    function unlock() {
      if (!isEnabled() || !AudioCtx) return null;
      if (!ctx) ctx = new AudioCtx();
      if (ctx.state !== 'running') return ctx.resume().catch(() => {});
      return null;
    }

    async function play(scene) {
      if (!Object.prototype.hasOwnProperty.call(NOTES, scene) || !isEnabled()) return;
      try {
        const pending = unlock();
        if (pending) await pending;
        if (!isEnabled() || !ctx || ctx.state !== 'running') return;
        const vol = typeof getVolume === 'function' ? Math.max(0.1, Math.min(1.5, Number(getVolume()) || 0.7)) : 0.7;
        const now = ctx.currentTime + 0.006;
        for (const n of NOTES[scene]) {
          const start = now + (n.at || 0);
          const filter = ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = n.cutoff;
          filter.Q.value = 0.45;
          filter.connect(ctx.destination);
          for (const [ratio, gainPeak] of [[1, n.peak * vol], [2, n.peak * n.overtone * vol]]) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(n.hz * ratio, start);
            if (n.endHz) osc.frequency.exponentialRampToValueAtTime(n.endHz * ratio, start + 0.065);
            gain.gain.setValueAtTime(0.0001, start);
            gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak), start + 0.004);
            gain.gain.exponentialRampToValueAtTime(0.0001, start + n.length * (ratio === 2 ? 0.65 : 1));
            osc.connect(gain).connect(filter);
            osc.start(start);
            osc.stop(start + n.length + 0.01);
            osc.onended = () => {
              try { osc.disconnect(); gain.disconnect(); if (ratio === 1) filter.disconnect(); } catch {}
            };
          }
        }
      } catch {}
    }

    function destroy() {
      if (ctx) {
        try { void ctx.close(); } catch {}
        ctx = null;
      }
    }

    return { play, unlock, destroy };
  }

  window.__AGY_PET_MODS__.createSfxPlayer = createSfxPlayer;
})();
