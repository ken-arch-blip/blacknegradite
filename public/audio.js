/* ===========================================================================
   Sound. Everything is synthesised with WebAudio at runtime — no asset files,
   no extra requests, nothing to 404. Browsers block audio until the first
   gesture, so the context is created lazily on the first click or keypress.
   ======================================================================== */
'use strict';

const Sfx = (() => {
  let ctx = null;
  let master = null;
  let muted = false;
  let voices = 0;                 // crude polyphony cap
  const last = {};                // per-name throttle

  try { muted = localStorage.getItem('bm_mute') === '1'; } catch (e) {}

  let audioBroken = false;
  function ensure() {
    if (ctx) return ctx;
    if (audioBroken) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { audioBroken = true; return null; }
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);
    } catch (e) {
      // no audio device, or the browser refused — the game plays on silently
      audioBroken = true;
      ctx = null;
      return null;
    }
    return ctx;
  }

  // one shared noise buffer, reused by every noise-based sound
  let noiseBuf = null;
  function noise() {
    if (noiseBuf) return noiseBuf;
    const len = ctx.sampleRate * 0.5;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  function ok(name, minGap) {
    if (muted || !ensure() || ctx.state === 'suspended') return false;
    if (voices > 24) return false;
    if (minGap) {
      const t = performance.now();
      if (last[name] && t - last[name] < minGap) return false;
      last[name] = t;
    }
    return true;
  }

  function env(node, t0, attack, decay, peak) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    node.connect(g);
    g.connect(master);
    voices++;
    setTimeout(() => { voices = Math.max(0, voices - 1); }, (attack + decay) * 1000 + 60);
    return g;
  }

  function tone(type, f0, f1, t0, attack, decay, peak, detune) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + attack + decay);
    if (detune) o.detune.value = detune;
    env(o, t0, attack, decay, peak);
    o.start(t0);
    o.stop(t0 + attack + decay + 0.05);
    return o;
  }

  function burst(t0, decay, peak, freq, q, type) {
    const src = ctx.createBufferSource();
    src.buffer = noise();
    src.playbackRate.value = 0.8 + Math.random() * 0.5;
    const f = ctx.createBiquadFilter();
    f.type = type || 'bandpass';
    f.frequency.setValueAtTime(freq, t0);
    f.Q.value = q || 1;
    src.connect(f);
    env(f, t0, 0.004, decay, peak);
    src.start(t0);
    src.stop(t0 + decay + 0.06);
  }

  const API = {
    get muted() { return muted; },
    unlock() {
      try {
        const c = ensure();
        if (c && c.state === 'suspended') c.resume();
      } catch (e) { /* ignore */ }
    },
    toggle() {
      muted = !muted;
      try { localStorage.setItem('bm_mute', muted ? '1' : '0'); } catch (e) {}
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },

    // ---------------------------------------------------------- weapons
    shot(kind) {
      if (!ok('shot', 28)) return;
      const t = ctx.currentTime;
      if (kind === 3) {            // Bladestorm: a thin metallic zip
        tone('sawtooth', 1500, 380, t, 0.004, 0.10, 0.11);
        burst(t, 0.05, 0.06, 3200, 3);
      } else {
        burst(t, 0.055, 0.16, 900, 0.9, 'lowpass');
        tone('square', 260, 70, t, 0.003, 0.07, 0.09);
      }
    },
    reload() {
      if (!ok('reload', 60)) return;
      const t = ctx.currentTime;
      burst(t, 0.03, 0.09, 2400, 4);
      burst(t + 0.14, 0.04, 0.10, 1500, 4);
    },
    reloaded() {
      if (!ok('reloaded', 60)) return;
      const t = ctx.currentTime;
      burst(t, 0.03, 0.12, 3000, 5);
      tone('square', 720, 900, t, 0.004, 0.05, 0.05);
    },
    dry() {
      if (!ok('dry', 120)) return;
      burst(ctx.currentTime, 0.02, 0.07, 2600, 6);
    },

    // ------------------------------------------------------------ hits
    hit(crit) {
      if (!ok('hit', 24)) return;
      const t = ctx.currentTime;
      burst(t, 0.035, crit ? 0.14 : 0.08, crit ? 2600 : 1700, 2);
      if (crit) tone('triangle', 900, 1400, t, 0.004, 0.08, 0.07);
    },
    kill() {
      if (!ok('kill', 40)) return;
      const t = ctx.currentTime;
      tone('triangle', 300, 90, t, 0.005, 0.16, 0.14);
      burst(t, 0.10, 0.10, 700, 1, 'lowpass');
    },
    hurt() {
      if (!ok('hurt', 90)) return;
      const t = ctx.currentTime;
      tone('sine', 180, 55, t, 0.006, 0.24, 0.24);
      burst(t, 0.10, 0.14, 500, 0.8, 'lowpass');
    },
    down() {
      if (!ok('down', 200)) return;
      const t = ctx.currentTime;
      tone('sawtooth', 260, 60, t, 0.02, 0.7, 0.20);
    },

    // ------------------------------------------------------- abilities
    ability(agent) {
      if (!ok('ability', 60)) return;
      const t = ctx.currentTime;
      const base = { jett: 620, sage: 440, sova: 760, phoenix: 340 }[agent] || 520;
      tone('triangle', base, base * 2.2, t, 0.02, 0.26, 0.13);
      tone('sine', base / 2, base, t, 0.03, 0.3, 0.09);
    },
    ult() {
      if (!ok('ult', 200)) return;
      const t = ctx.currentTime;
      tone('sawtooth', 160, 620, t, 0.18, 0.7, 0.16);
      tone('sine', 80, 240, t, 0.2, 0.8, 0.14);
      burst(t + 0.1, 0.5, 0.09, 1800, 0.6);
    },

    // ------------------------------------------------------------ boss
    bossIn() {
      if (!ok('bossIn', 400)) return;
      const t = ctx.currentTime;
      tone('sawtooth', 90, 55, t, 0.3, 1.4, 0.26);
      tone('square', 45, 30, t, 0.35, 1.6, 0.16);
    },
    bossPhase() {
      if (!ok('bossPhase', 300)) return;
      const t = ctx.currentTime;
      tone('sawtooth', 220, 70, t, 0.05, 0.9, 0.26);
      burst(t, 0.6, 0.16, 900, 0.5, 'lowpass');
    },
    slam() {
      if (!ok('slam', 90)) return;
      const t = ctx.currentTime;
      tone('sine', 130, 38, t, 0.008, 0.4, 0.30);
      burst(t, 0.22, 0.16, 320, 0.7, 'lowpass');
    },
    charge() {
      if (!ok('charge', 200)) return;
      const t = ctx.currentTime;
      tone('sawtooth', 140, 420, t, 0.5, 0.16, 0.12);
    },

    // ------------------------------------------------------------- run
    pickup() {
      if (!ok('pickup', 60)) return;
      const t = ctx.currentTime;
      tone('triangle', 700, 1250, t, 0.006, 0.14, 0.11);
    },
    coin() {
      if (!ok('coin', 60)) return;
      const t = ctx.currentTime;
      tone('square', 990, 1320, t, 0.004, 0.10, 0.07);
    },
    door() {
      if (!ok('door', 200)) return;
      const t = ctx.currentTime;
      tone('sine', 300, 620, t, 0.05, 0.35, 0.12);
      burst(t, 0.3, 0.06, 1200, 0.8);
    },
    clear() {
      if (!ok('clear', 300)) return;
      const t = ctx.currentTime;
      [523, 659, 784].forEach((f, i) => tone('triangle', f, f, t + i * 0.07, 0.01, 0.24, 0.09));
    },
    fail() {
      if (!ok('fail', 300)) return;
      const t = ctx.currentTime;
      [392, 311, 233].forEach((f, i) => tone('sawtooth', f, f * 0.98, t + i * 0.14, 0.02, 0.4, 0.12));
    },
    win() {
      if (!ok('win', 300)) return;
      const t = ctx.currentTime;
      [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, t + i * 0.11, 0.02, 0.45, 0.11));
    },

    // -------------------------------------------------------------- ui
    ui() {
      if (!ok('ui', 40)) return;
      const t = ctx.currentTime;
      tone('square', 620, 780, t, 0.003, 0.05, 0.05);
    },
    uiBig() {
      if (!ok('uiBig', 80)) return;
      const t = ctx.currentTime;
      tone('triangle', 420, 640, t, 0.006, 0.14, 0.10);
    },
  };

  // browsers need a gesture before audio will start
  const unlock = () => { API.unlock(); };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  return API;
})();

window.Sfx = Sfx;
