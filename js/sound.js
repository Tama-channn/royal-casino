window.CasinoApp = window.CasinoApp || {};

(function (App) {
  let ctx = null;
  let muted = localStorage.getItem('casino_muted') === '1';

  function ensureCtx() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, duration, type, volume, endFreq) {
    const ac = ensureCtx();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    gain.gain.setValueAtTime(volume || 0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  App.Sound = {
    isMuted: () => muted,
    toggle() {
      muted = !muted;
      localStorage.setItem('casino_muted', muted ? '1' : '0');
      return muted;
    },
    playCard() {
      tone(520, 0.06, 'triangle', 0.06, 220);
    },
    playChip() {
      tone(1300, 0.055, 'sine', 0.05, 920);
      setTimeout(() => tone(1750, 0.04, 'sine', 0.035, 1180), 25);
    },
    playWin() {
      [523, 659, 784, 1046].forEach((f, i) => {
        setTimeout(() => tone(f, 0.16, 'triangle', 0.07), i * 80);
      });
    },
    playLose() {
      [340, 290, 220].forEach((f, i) => {
        setTimeout(() => tone(f, 0.16, 'sawtooth', 0.04), i * 95);
      });
    },
    playClick() {
      tone(660, 0.035, 'sine', 0.04, 520);
    },
  };
})(window.CasinoApp);
