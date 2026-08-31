/* ===========================================================================
   Sound. Everything is synthesised with WebAudio at runtime — no asset files,
   no extra requests, nothing to 404. Browsers block audio until the first
   gesture, so the context is created lazily on the first click or keypress.

   Signal path:
       sfx voices  ──┐
                     ├─→ master ─→ compressor ─→ speakers
       music tracks ─┘

   The music is a step sequencer, not a loop file. One shared clock runs every
   track, so a track can be crossfaded into another without the tempo jumping —
   which matters: playtest feedback on abrupt music transitions ("abrupt
   conversion", "too nervous") was the single loudest complaint in the audio
   research this was built from, so nothing here ever hard-cuts.
   ======================================================================== */
'use strict';

const Sfx = (() => {
  let ctx = null;
  let master = null, sfxBus = null, musicBus = null;
  let muted = false;
  let voices = 0;                 // crude polyphony cap for sfx only
  const last = {};                // per-name throttle

  // ------------------------------------------------------------- settings
  // Playtesters in the source research repeatedly said individual sounds were
  // too quiet and that having no volume control was itself the problem, so the
  // three buses are separately adjustable and remembered.
  const DEF = { master: 0.75, sfx: 0.85, music: 0.5 };
  const vol = { master: DEF.master, sfx: DEF.sfx, music: DEF.music };
  function loadPrefs() {
    try {
      muted = localStorage.getItem('bm_mute') === '1';
      for (const k of ['master', 'sfx', 'music']) {
        const v = parseFloat(localStorage.getItem('bm_vol_' + k));
        if (Number.isFinite(v)) vol[k] = Math.min(1, Math.max(0, v));
      }
    } catch (e) { /* private mode: defaults are fine */ }
  }
  loadPrefs();

  function applyVolumes() {
    if (!master) return;
    const t = ctx.currentTime;
    // short ramps, never steps — a jumped gain is an audible click
    master.gain.setTargetAtTime(muted ? 0.0001 : vol.master, t, 0.02);
    sfxBus.gain.setTargetAtTime(vol.sfx, t, 0.02);
    musicBus.gain.setTargetAtTime(vol.music, t, 0.04);
  }

  let audioBroken = false;
  function ensure() {
    if (ctx) return ctx;
    if (audioBroken) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { audioBroken = true; return null; }
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0.0001 : vol.master;
      // one limiter across the whole mix: with music under a bullet-hell's
      // worth of sfx the sum would otherwise clip and turn to mush
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 22;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.18;
      master.connect(comp);
      comp.connect(ctx.destination);

      sfxBus = ctx.createGain(); sfxBus.gain.value = vol.sfx; sfxBus.connect(master);
      musicBus = ctx.createGain(); musicBus.gain.value = vol.music; musicBus.connect(master);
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
    g.connect(sfxBus);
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

  /* =======================================================================
     MUSIC — a four-track step sequencer on one shared clock.
     ==================================================================== */
  const N = {                       // A natural minor, the key everything is in
    A1: 55, C2: 65.41, D2: 73.42, E2: 82.41, F2: 87.31, G2: 98, Ab1: 51.91,
    A2: 110, C3: 130.81, D3: 146.83, Eb3: 155.56, E3: 164.81, F3: 174.61, G3: 196,
    A3: 220, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, C5: 523.25,
  };

  /* Real music, when it is there. Four tracks by Clément Panchout, streamed
     through <audio> elements rather than decoded into AudioBuffers — three
     minutes of stereo is ~30MB decoded and there is no reason to hold that in
     memory to play it once. Each element gets its own gain node, so the
     crossfade below is exactly the crossfade the synth uses.

     If a file 404s or the browser refuses the codec, that track quietly falls
     back to the sequencer. The game never goes silent because of a bad path. */
  const TRACK_FILES = ['menu', 'combat', 'shop', 'boss'];
  const Streams = (() => {
    const el = {}, gain = {}, ready = {}, dead = {};
    let ext = null;

    function pickExt() {
      if (ext) return ext;
      const a = document.createElement('audio');
      ext = (a.canPlayType && a.canPlayType('audio/ogg; codecs=vorbis')) ? 'ogg' : 'mp3';
      return ext;
    }

    function load(name) {
      if (el[name] || dead[name]) return el[name] || null;
      try {
        const a = new Audio();
        a.src = `assets/music/${name}.${pickExt()}`;
        a.loop = true;
        a.preload = 'auto';
        a.crossOrigin = 'anonymous';
        a.volume = 1;
        a.addEventListener('error', () => { dead[name] = 1; ready[name] = 0; });
        a.addEventListener('canplay', () => { ready[name] = 1; });
        const src = ctx.createMediaElementSource(a);
        const g = ctx.createGain();
        g.gain.value = 0.0001;
        src.connect(g);
        g.connect(musicBus);
        el[name] = a; gain[name] = g;
        return a;
      } catch (e) {
        dead[name] = 1;
        return null;
      }
    }

    return {
      has(name) { return TRACK_FILES.includes(name) && !dead[name]; },
      // returns false if the file is not usable, so the caller can fall back
      fade(name, to, secs) {
        const a = load(name);
        if (!a || dead[name]) return false;
        const t = ctx.currentTime;
        const g = gain[name];
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
        g.gain.linearRampToValueAtTime(Math.max(0.0001, to), t + secs);
        if (to > 0) {
          const p = a.play();
          if (p && p.catch) p.catch(() => { /* still waiting on a gesture */ });
        } else {
          // let the fade finish before stopping, or the tail cuts off
          clearTimeout(a._stop);
          a._stop = setTimeout(() => { try { if (g.gain.value < 0.01) a.pause(); } catch (e) {} }, secs * 1000 + 120);
        }
        return true;
      },
      stopAll(secs) { for (const n of TRACK_FILES) if (el[n]) this.fade(n, 0, secs || 0.4); },
      // Muting has to stop the decoder, not just the gain. A paused <audio>
      // costs nothing; one held at zero volume still decodes every frame,
      // which is real CPU taken from the renderer for no sound at all.
      pauseAll() {
        for (const n of TRACK_FILES) {
          if (!el[n]) continue;
          clearTimeout(el[n]._stop);
          try { el[n].pause(); } catch (e) {}
        }
      },
      resume(name) {
        if (!el[name] || dead[name]) return;
        const p = el[name].play();
        if (p && p.catch) p.catch(() => {});
      },
      level(name) { return gain[name] ? +gain[name].gain.value.toFixed(3) : 0; },
      state(name) { return dead[name] ? 'dead' : (ready[name] ? 'ready' : (el[name] ? 'loading' : 'idle')); },
      // live elements and how many of them are actually decoding
      running() { return TRACK_FILES.filter(n => el[n] && !el[n].paused).length; },
      loaded() { return TRACK_FILES.filter(n => !!el[n]).length; },
      get ext() { return pickExt(); },
    };
  })();

  const Music = (() => {
    const BPM = 104;
    const SPB = 60 / BPM / 4;       // one sixteenth
    const LOOKAHEAD = 0.12;         // schedule this far ahead of the clock
    const TICK = 25;                // ms between scheduler wakeups

    const tracks = {};              // name -> { gain, filter, target }
    let order = [];
    let timer = null;
    let step = 0, bar = 0, nextTime = 0;
    let current = null;
    let started = false;

    function mkTrack(name, cutoff) {
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      f.Q.value = 0.6;
      f.connect(g);
      g.connect(musicBus);
      tracks[name] = { gain: g, filter: f, level: 0, target: 0 };
    }

    function build() {
      if (order.length) return;
      mkTrack('menu', 1800);
      mkTrack('shop', 2200);
      mkTrack('combat', 3200);
      mkTrack('boss', 2600);
      order = Object.keys(tracks);
    }

    // --- voices. These bypass the sfx polyphony counter on purpose: music
    // must never be starved by a busy fight, and it must never starve one.
    function note(tr, type, freq, t, dur, peak, detune) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (detune) o.detune.value = detune;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + Math.min(0.02, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(tr.filter);
      o.start(t); o.stop(t + dur + 0.02);
    }

    function hit(tr, t, decay, peak, freq, q, type) {
      const src = ctx.createBufferSource();
      src.buffer = noise();
      src.playbackRate.value = 0.9 + Math.random() * 0.2;
      const f = ctx.createBiquadFilter();
      f.type = type || 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q || 1;
      const g = ctx.createGain();
      g.gain.setValueAtTime(peak, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      src.connect(f); f.connect(g); g.connect(tr.filter);
      src.start(t); src.stop(t + decay + 0.03);
    }

    function kick(tr, t, peak) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.11);
      const g = ctx.createGain();
      g.gain.setValueAtTime(peak, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g); g.connect(tr.filter);
      o.start(t); o.stop(t + 0.25);
    }

    // --- patterns. 16 steps to the bar; `bar` drives the variations so the
    // loops do not read as four seconds on repeat.
    const BASS = [N.A1, N.A1, N.G2, N.A1, N.F2, N.F2, N.E2, N.E2];
    const LEAD = [N.A3, N.C4, N.E4, N.D4, N.C4, N.E4, N.A4, N.G4];

    function schedule(name, s, b, t) {
      const tr = tracks[name];
      // Read the live gain, not the target: a track on its way out has to keep
      // playing notes all the way down, or the crossfade becomes a cut with a
      // long tail. Only stop once it is genuinely inaudible.
      if (tr.target === 0 && tr.gain.gain.value < 0.012) return;

      if (name === 'menu') {
        // slow breathing pad, nothing percussive — the calm state
        if (s === 0) {
          const root = (b % 4 < 2) ? N.A2 : N.F2;
          note(tr, 'triangle', root, t, 3.2, 0.055);
          note(tr, 'triangle', root * 1.5, t, 3.0, 0.032, 6);
          note(tr, 'sine', root * 2, t, 2.6, 0.026);
        }
        if (s === 8 && b % 2 === 1) note(tr, 'sine', N.E4, t, 1.4, 0.030);
        return;
      }

      if (name === 'shop') {
        // warm and safe: soft arp, a heartbeat kick, no tension
        const arp = [N.A3, N.C4, N.E4, N.C4];
        if (s % 4 === 0) note(tr, 'triangle', arp[(s / 4) | 0], t, 0.55, 0.048);
        if (s === 0) { note(tr, 'sine', N.A2, t, 1.9, 0.06); kick(tr, t, 0.10); }
        if (s === 8) { note(tr, 'sine', N.E2, t, 1.6, 0.05); kick(tr, t, 0.07); }
        if (s === 6 || s === 14) hit(tr, t, 0.05, 0.020, 7000, 1.4, 'highpass');
        return;
      }

      if (name === 'combat') {
        // driving eighths, a hat grid and a riff on top: rhythmic and tense,
        // which is what the research found reads as "combat" without being
        // exhausting over a long room
        if (s % 2 === 0) {
          const f = BASS[((b * 8) + s / 2) % BASS.length];
          note(tr, 'sawtooth', f, t, 0.16, 0.075);
          note(tr, 'square', f * 2, t, 0.10, 0.022);
        }
        if (s === 0 || s === 6 || s === 8 || s === 14) kick(tr, t, 0.16);
        if (s === 4 || s === 12) hit(tr, t, 0.13, 0.075, 1900, 1.1);
        if (s % 2 === 1) hit(tr, t, 0.035, 0.026, 8200, 1.2, 'highpass');
        if (b % 2 === 1 && (s === 2 || s === 7 || s === 10)) {
          note(tr, 'square', LEAD[(b + s) % LEAD.length], t, 0.20, 0.036, -4);
        }
        return;
      }

      // boss: same clock, half-time weight underneath, a tritone stab and a
      // sixteenth sub line. Crossfades out of combat without a tempo jump.
      if (s % 2 === 0) {
        const f = [N.A1, N.A1, N.Ab1, N.A1][((s / 2) + b) % 4];
        note(tr, 'sawtooth', f, t, 0.19, 0.085);
        note(tr, 'sine', f / 2 < 24 ? f : f / 2, t, 0.22, 0.05);
      }
      if (s === 0 || s === 8) kick(tr, t, 0.22);
      if (s === 8) hit(tr, t, 0.24, 0.10, 1400, 0.8);
      if (s % 4 === 2) hit(tr, t, 0.04, 0.030, 9000, 1.2, 'highpass');
      if (s === 0 && b % 2 === 0) {
        note(tr, 'sawtooth', N.A3, t, 0.7, 0.045);
        note(tr, 'sawtooth', N.Eb3, t, 0.7, 0.040, 8);   // tritone: unease
      }
      if (s === 12 && b % 4 === 3) note(tr, 'square', N.C5, t, 0.3, 0.030);
    }

    let scheduled = 0, sets = 0;              // for the test harness only

    function scheduler() {
      if (!ctx || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      // A backgrounded tab throttles timers; rather than fire a burst of
      // catch-up notes, resync the clock to now.
      if (nextTime < now - 0.25) { nextTime = now + 0.05; }
      while (nextTime < now + LOOKAHEAD) {
        for (const name of order) schedule(name, step, bar, nextTime);
        scheduled++;
        nextTime += SPB;
        if (++step >= 16) { step = 0; bar++; }
      }
    }

    return {
      // fade to a named state. Never a cut: the default 1.8s is long enough
      // that the change registers as a mood shift rather than an edit.
      set(name, fade) {
        if (muted || !ensure()) { current = name; return; }
        build();
        if (!tracks[name]) return;
        if (current === name && started) return;
        current = name;
        sets++;
        const t = ctx.currentTime;
        const f = fade === undefined ? 1.8 : fade;

        // Recorded track first; the sequencer is what plays when there isn't
        // one. Whichever it is, the crossfade is identical.
        const useFile = Streams.fade(name, 1, f);
        for (const k of order) if (k !== name) Streams.fade(k, 0, f);

        for (const k of order) {
          const tr = tracks[k];
          const to = (k === name && !useFile) ? 1 : 0;
          // A track already heading where it needs to go keeps the ramp it
          // has. Restarting an in-flight fade from its current value every
          // time set() is called is Zeno's paradox with a gain node: the
          // outgoing track halves forever and never actually goes quiet.
          if (tr.target === to) continue;
          tr.target = to;
          tr.level = to;
          tr.gain.gain.cancelScheduledValues(t);
          tr.gain.gain.setValueAtTime(Math.max(0.0001, tr.gain.gain.value), t);
          tr.gain.gain.linearRampToValueAtTime(Math.max(0.0001, to), t + f);
        }
        if (!started) {
          started = true;
          nextTime = ctx.currentTime + 0.08;
          step = 0; bar = 0;
          timer = setInterval(scheduler, TICK);
        }
      },
      // duck the music under a moment that needs the room (a boss dying)
      duck(sec) {
        if (!ctx || !musicBus) return;
        const t = ctx.currentTime;
        musicBus.gain.cancelScheduledValues(t);
        musicBus.gain.setValueAtTime(musicBus.gain.value, t);
        musicBus.gain.linearRampToValueAtTime(vol.music * 0.25, t + 0.08);
        musicBus.gain.linearRampToValueAtTime(vol.music, t + 0.08 + (sec || 1.2));
      },
      stop() {
        if (timer) { clearInterval(timer); timer = null; }
        started = false; current = null;
        if (!ctx) return;
        Streams.stopAll(0.6);
        const t = ctx.currentTime;
        for (const k of order) {
          tracks[k].level = 0;
          tracks[k].target = 0;
          tracks[k].gain.gain.cancelScheduledValues(t);
          tracks[k].gain.gain.setValueAtTime(tracks[k].gain.gain.value, t);
          tracks[k].gain.gain.linearRampToValueAtTime(0.0001, t + 0.6);
        }
      },
      get state() { return current; },
      resync() { if (ctx) nextTime = ctx.currentTime + 0.05; },
      // the test harness needs to prove the sequencer is really running, not
      // just that a state was requested against a suspended context
      get debug() {
        return {
          state: current, running: !!ctx && ctx.state === 'running', steps: scheduled, sets,
          // the level of whichever source is actually carrying each track
          levels: order.map(k => [k, Math.max(
            +tracks[k].gain.gain.value.toFixed(3), Streams.level(k))]),
          files: order.map(k => [k, Streams.state(k)]),
          streams: { loaded: Streams.loaded(), running: Streams.running() },
          ext: Streams.ext,
        };
      },
    };
  })();

  const API = {
    get muted() { return muted; },
    get volumes() { return { master: vol.master, sfx: vol.sfx, music: vol.music }; },
    setVolume(which, v) {
      if (!(which in vol)) return;
      vol[which] = Math.min(1, Math.max(0, v));
      try { localStorage.setItem('bm_vol_' + which, String(vol[which])); } catch (e) {}
      ensure(); applyVolumes();
    },
    music: Music,

    unlock() {
      try {
        const c = ensure();
        if (c && c.state === 'suspended') c.resume().then(() => Music.resync()).catch(() => {});
      } catch (e) { /* ignore */ }
    },
    toggle() {
      muted = !muted;
      try { localStorage.setItem('bm_mute', muted ? '1' : '0'); } catch (e) {}
      ensure(); applyVolumes();
      // stop the decoders too, not just the gain — see Streams.pauseAll
      if (muted) Streams.pauseAll();
      else if (Music.state) Streams.resume(Music.state);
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
    // A crit is not a louder hit, it is a different sound — playtesters could
    // not tell two versions of one sample apart, but they always heard a new one.
    hit(crit) {
      if (!ok('hit', 24)) return;
      const t = ctx.currentTime;
      burst(t, 0.035, crit ? 0.18 : 0.08, crit ? 2600 : 1700, 2);
      if (crit) {
        tone('triangle', 1050, 1650, t, 0.003, 0.09, 0.10);
        tone('square', 420, 190, t, 0.003, 0.06, 0.05);
      }
    },
    /* Steel landing in something. A bullet hit is a click; this has to have
       mass behind it, and it has to change with the weapon — a hammer and a
       dagger connecting should not be the same event. */
    meleeHit(kind, crit) {
      if (!ok('meleeHit', 22)) return;
      const t = ctx.currentTime;
      const heavy = kind === 'warhammer' || kind === 'greataxe';
      const light = kind === 'twinfangs' || kind === 'shortblade';
      if (heavy) {
        tone('sine', 150, 46, t, 0.004, 0.26, 0.30);
        burst(t, 0.16, 0.22, 420, 0.8, 'lowpass');
        burst(t, 0.05, 0.12, 1900, 2.5);
      } else if (light) {
        burst(t, 0.05, 0.15, 2600, 3);
        tone('square', 520, 240, t, 0.002, 0.06, 0.09);
      } else {
        burst(t, 0.08, 0.18, 1500, 1.6);
        tone('sine', 240, 90, t, 0.003, 0.11, 0.16);
        tone('square', 700, 320, t, 0.002, 0.05, 0.06);
      }
      if (crit) {
        tone('triangle', 1320, 1980, t + 0.01, 0.002, 0.16, 0.11);
        burst(t + 0.01, 0.09, 0.12, 4200, 4, 'bandpass');
      }
    },
    kill() {
      if (!ok('kill', 40)) return;
      const t = ctx.currentTime;
      tone('triangle', 300, 90, t, 0.005, 0.16, 0.16);
      burst(t, 0.10, 0.11, 700, 1, 'lowpass');
    },
    hurt() {
      if (!ok('hurt', 90)) return;
      const t = ctx.currentTime;
      tone('sine', 180, 55, t, 0.006, 0.24, 0.26);
      burst(t, 0.10, 0.15, 500, 0.8, 'lowpass');
    },
    down() {
      if (!ok('down', 200)) return;
      const t = ctx.currentTime;
      tone('sawtooth', 260, 60, t, 0.02, 0.7, 0.22);
      tone('sine', 130, 44, t + 0.05, 0.03, 0.8, 0.16);
    },

    // ------------------------------------------------------- abilities
    // Each agent gets its own timbre, not just its own pitch: "did not notice"
    // was the most common complaint about ability audio in the source study.
    ability(agent) {
      if (!ok('ability', 60)) return;
      const t = ctx.currentTime;
      switch (agent) {
        case 'jett':      // DART — a fast rising whip of air
          tone('sawtooth', 380, 1500, t, 0.03, 0.22, 0.11);
          burst(t, 0.24, 0.11, 2600, 0.7, 'bandpass');
          break;
        case 'sage':      // WARDEN — a struck bell settling into a hum
          tone('sine', 660, 660, t, 0.006, 0.5, 0.14);
          tone('triangle', 990, 990, t, 0.006, 0.32, 0.07);
          tone('sine', 330, 330, t + 0.04, 0.02, 0.6, 0.09);
          break;
        case 'sova':      // SIGHT — a scanning sweep
          tone('square', 900, 300, t, 0.02, 0.3, 0.10, 5);
          tone('sine', 1800, 700, t, 0.02, 0.26, 0.05);
          burst(t + 0.05, 0.2, 0.06, 4200, 2);
          break;
        case 'phoenix':   // EMBER — ignition
          burst(t, 0.34, 0.16, 900, 0.5, 'lowpass');
          tone('sawtooth', 180, 90, t, 0.02, 0.34, 0.12);
          break;
        default:
          tone('triangle', 520, 1140, t, 0.02, 0.26, 0.13);
      }
    },
    ult() {
      if (!ok('ult', 200)) return;
      const t = ctx.currentTime;
      Music.duck(0.9);
      tone('sawtooth', 160, 620, t, 0.18, 0.7, 0.19);
      tone('sine', 80, 240, t, 0.2, 0.8, 0.16);
      burst(t + 0.1, 0.5, 0.10, 1800, 0.6);
    },

    // ----------------------------------------------------------- melee
    // A swing is air, not impact — the hit sound lands separately, so these
    // two together are what make a miss feel different from a connect.
    swing(kind) {
      if (!ok('swing', 40)) return;
      const t = ctx.currentTime;
      const heavy = kind === 'warhammer' || kind === 'greataxe';
      const long = kind === 'chainwhip' || kind === 'spear';
      if (heavy) {
        burst(t, 0.20, 0.13, 380, 0.7, 'lowpass');
        tone('sine', 220, 70, t, 0.02, 0.20, 0.09);
      } else if (long) {
        burst(t, 0.15, 0.09, 1500, 1.4);
        tone('sawtooth', 900, 260, t, 0.01, 0.14, 0.05);
      } else {
        burst(t, 0.09, 0.10, 2600, 1.1);
        tone('sawtooth', 1700, 700, t, 0.006, 0.08, 0.045);
      }
    },
    block() {
      if (!ok('block', 80)) return;
      const t = ctx.currentTime;
      tone('square', 1200, 900, t, 0.004, 0.09, 0.10);
      burst(t, 0.10, 0.10, 3400, 3);
    },
    forge() {
      if (!ok('forge', 200)) return;
      const t = ctx.currentTime;
      // two hammer strikes and a ring
      [0, 0.16].forEach(o => { burst(t + o, 0.09, 0.18, 1800, 3); tone('square', 320, 180, t + o, 0.004, 0.09, 0.08); });
      tone('triangle', 1320, 1320, t + 0.3, 0.01, 0.7, 0.09);
    },
    curse() {
      if (!ok('curse', 300)) return;
      const t = ctx.currentTime;
      Music.duck(1.4);
      tone('sawtooth', 220, 55, t, 0.06, 1.1, 0.20);
      tone('sine', 110, 40, t, 0.08, 1.3, 0.16);
      tone('sawtooth', 311, 155, t + 0.05, 0.06, 1.0, 0.10, 12);   // tritone
    },

    /* ----------------------------------------------------------- parry
       Three sounds, and they have to be instantly distinguishable, because
       they are the feedback on the only timing-critical input in the game.
       A perfect parry rings — bright, metallic, pitched, with a rising tail.
       A late one thuds. A whiff is a dull, short scrape you feel bad about. */
    parryStart() {
      if (!ok('parryStart', 40)) return;
      const t = ctx.currentTime;
      burst(t, 0.05, 0.05, 2200, 2.5, 'highpass');
      tone('sine', 520, 700, t, 0.004, 0.05, 0.035);
    },
    parry(perfect) {
      if (!ok('parry', 30)) return;
      const t = ctx.currentTime;
      if (perfect) {
        // a struck bell plus a bright metallic scrape, then a rising tail
        [1568, 2093, 3136].forEach((f, i) => {
          tone('triangle', f, f, t + i * 0.008, 0.002, 0.42 - i * 0.08, 0.16 - i * 0.035);
        });
        tone('square', 880, 1760, t, 0.003, 0.09, 0.07);
        burst(t, 0.06, 0.22, 5200, 5, 'bandpass');
        burst(t + 0.04, 0.30, 0.08, 3000, 1.2);
        tone('sine', 300, 1400, t + 0.05, 0.05, 0.28, 0.05);
      } else {
        tone('square', 420, 260, t, 0.003, 0.10, 0.11);
        burst(t, 0.10, 0.14, 1400, 2, 'lowpass');
      }
    },
    slice() {
      if (!ok('slice', 45)) return;
      const t = ctx.currentTime;
      burst(t, 0.05, 0.09, 4200, 4, 'bandpass');
      tone('sawtooth', 2200, 900, t, 0.002, 0.05, 0.035);
    },
    // an enemy planting to shoot: a short rising tick you learn to fear
    aim() {
      if (!ok('aim', 90)) return;
      const t = ctx.currentTime;
      tone('square', 300, 520, t, 0.004, 0.07, 0.035);
    },
    chest() {
      if (!ok('chest', 200)) return;
      const t = ctx.currentTime;
      burst(t, 0.10, 0.16, 900, 1.5);
      [784, 1046, 1318].forEach((f, i) => tone('triangle', f, f, t + 0.08 + i * 0.07, 0.01, 0.3, 0.11));
    },

    // ------------------------------------------------------------ boss
    bossIn() {
      if (!ok('bossIn', 400)) return;
      const t = ctx.currentTime;
      tone('sawtooth', 90, 55, t, 0.3, 1.4, 0.28);
      tone('square', 45, 30, t, 0.35, 1.6, 0.18);
    },
    bossPhase() {
      if (!ok('bossPhase', 300)) return;
      const t = ctx.currentTime;
      tone('sawtooth', 220, 70, t, 0.05, 0.9, 0.28);
      burst(t, 0.6, 0.17, 900, 0.5, 'lowpass');
    },
    // The victory sting was the one sound testers said they missed entirely,
    // so it gets the room to itself: the music ducks and a full fanfare lands.
    bossDown() {
      if (!ok('bossDown', 500)) return;
      const t = ctx.currentTime;
      Music.duck(2.4);
      tone('sawtooth', 300, 40, t, 0.03, 1.1, 0.30);
      burst(t, 0.9, 0.20, 500, 0.5, 'lowpass');
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        tone('triangle', f, f, t + 0.34 + i * 0.10, 0.02, 0.55, 0.15);
        tone('sine', f * 2, f * 2, t + 0.34 + i * 0.10, 0.02, 0.3, 0.06);
      });
    },
    slam() {
      if (!ok('slam', 90)) return;
      const t = ctx.currentTime;
      tone('sine', 130, 38, t, 0.008, 0.4, 0.32);
      burst(t, 0.22, 0.17, 320, 0.7, 'lowpass');
    },
    charge() {
      if (!ok('charge', 200)) return;
      const t = ctx.currentTime;
      tone('sawtooth', 140, 420, t, 0.5, 0.16, 0.13);
    },

    // ------------------------------------------------------------- run
    pickup() {
      if (!ok('pickup', 60)) return;
      const t = ctx.currentTime;
      tone('triangle', 700, 1250, t, 0.006, 0.14, 0.12);
    },
    // clawing health back mid-swing: a short bright upward figure, so it reads
    // as a reward the moment it happens rather than as another hit landing
    rally() {
      if (!ok('rally', 90)) return;
      const t = ctx.currentTime;
      tone('triangle', 660, 990, t, 0.004, 0.13, 0.07);
      tone('sine', 330, 495, t, 0.004, 0.16, 0.05);
    },
    // sitting down at a fire: warm, slow, and unmistakably not a fight
    heal() {
      if (!ok('heal', 400)) return;
      const t = ctx.currentTime;
      [392, 523.25, 659.25].forEach((f, i) => tone('sine', f, f, t + i * 0.11, 0.04, 0.6, 0.10));
      tone('triangle', 196, 392, t, 0.08, 0.7, 0.05);
    },
    coin() {
      if (!ok('coin', 60)) return;
      const t = ctx.currentTime;
      tone('square', 990, 1320, t, 0.004, 0.10, 0.08);
    },
    door() {
      if (!ok('door', 200)) return;
      const t = ctx.currentTime;
      tone('sine', 300, 620, t, 0.05, 0.35, 0.13);
      burst(t, 0.3, 0.07, 1200, 0.8);
    },
    clear() {
      if (!ok('clear', 300)) return;
      const t = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((f, i) => {
        tone('triangle', f, f, t + i * 0.07, 0.01, 0.26, 0.12);
      });
      tone('sine', 261.63, 261.63, t + 0.14, 0.02, 0.5, 0.07);
    },
    fail() {
      if (!ok('fail', 300)) return;
      const t = ctx.currentTime;
      [392, 311, 233].forEach((f, i) => tone('sawtooth', f, f * 0.98, t + i * 0.14, 0.02, 0.4, 0.13));
    },
    win() {
      if (!ok('win', 300)) return;
      const t = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone('triangle', f, f, t + i * 0.11, 0.02, 0.45, 0.13));
    },

    // -------------------------------------------------------------- ui
    ui() {
      if (!ok('ui', 40)) return;
      const t = ctx.currentTime;
      tone('square', 620, 780, t, 0.003, 0.05, 0.06);
    },
    uiBig() {
      if (!ok('uiBig', 80)) return;
      const t = ctx.currentTime;
      tone('triangle', 420, 640, t, 0.006, 0.14, 0.11);
    },
  };

  // browsers need a gesture before audio will start
  const unlock = () => { API.unlock(); };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  // a backgrounded tab starves the sequencer's timer; resync on the way back
  document.addEventListener('visibilitychange', () => { if (!document.hidden) Music.resync(); });

  return API;
})();

window.Sfx = Sfx;
