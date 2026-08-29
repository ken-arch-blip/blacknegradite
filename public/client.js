/* ===========================================================================
   BLACKMARK - client. Renders the world, sends intent, never decides truth.
   ======================================================================== */
'use strict';

// ------------------------------------------------------------------ helpers
const $ = (id) => document.getElementById(id);
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (dt, rate) => 1 - Math.exp(-rate * dt);

function show(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $('screen-' + name).classList.add('active');
}

// ------------------------------------------------------------------- state
const S = {
  ws: null, id: null, code: null, isHost: false,
  players: new Map(),      // id -> roster info {name, pfp, img}
  ents: new Map(),         // id -> render entity
  loot: new Map(),
  world: null, cfg: null,
  snap: null, me: null,
  wanted: null, bounty: 0,
  zoneIndex: -1, zoneT: 0, cycleT: 0, timeLeft: 0,
  shake: 0, particles: [], floaters: [],
  camX: 0, camY: 0, camInit: false,
  ringColor: '#e6b450',
  pfpData: null,
  lastInputSent: 0,
  keys: {}, mouse: { x: 0, y: 0 },
  t: 0,
};

const RING_COLORS = ['#e6b450', '#3fd6a8', '#8b7bf0', '#5aa9ff', '#ff8a5c', '#f472b6', '#a3e635', '#e8ecf4'];

// =========================================================== AVATAR UPLOAD
const pfpCanvas = $('pfpPreview');
const pctx = pfpCanvas.getContext('2d');

function loadAvatarFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      // centre-crop to a square, downscale to 128 so it fits comfortably on the wire
      const size = 128;
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const x = c.getContext('2d');
      const s = Math.min(img.width, img.height);
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      S.pfpData = c.toDataURL('image/jpeg', 0.78);

      pctx.clearRect(0, 0, 120, 120);
      pctx.save();
      pctx.beginPath(); pctx.arc(60, 60, 60, 0, TAU); pctx.clip();
      pctx.drawImage(c, 0, 0, 120, 120);
      pctx.restore();
      $('pfpDrop').classList.add('has');
      if (S.ws && S.ws.readyState === 1) sendMsg({ t: 'pfp', data: S.pfpData });
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

$('pfpDrop').addEventListener('click', () => $('pfpInput').click());
$('pfpDrop').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') $('pfpInput').click(); });
$('pfpInput').addEventListener('change', e => loadAvatarFile(e.target.files[0]));
['dragenter', 'dragover'].forEach(ev => $('pfpDrop').addEventListener(ev, e => {
  e.preventDefault(); $('pfpDrop').classList.add('drag');
}));
['dragleave', 'drop'].forEach(ev => $('pfpDrop').addEventListener(ev, e => {
  e.preventDefault(); $('pfpDrop').classList.remove('drag');
}));
$('pfpDrop').addEventListener('drop', e => loadAvatarFile(e.dataTransfer.files[0]));
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => e.preventDefault());

// ring colour picker
RING_COLORS.forEach((c, i) => {
  const b = document.createElement('button');
  b.className = 'sw' + (i === 0 ? ' on' : '');
  b.style.background = c;
  b.type = 'button';
  b.onclick = () => {
    S.ringColor = c;
    document.querySelectorAll('.sw').forEach(s => s.classList.remove('on'));
    b.classList.add('on');
    try { localStorage.setItem('bm_ring', c); } catch (e) {}
  };
  $('swatches').appendChild(b);
});

// remember name / colour between sessions
try {
  const n = localStorage.getItem('bm_name'); if (n) $('nameInput').value = n;
  const c = localStorage.getItem('bm_ring');
  if (c && RING_COLORS.includes(c)) {
    S.ringColor = c;
    document.querySelectorAll('.sw').forEach((s, i) => s.classList.toggle('on', RING_COLORS[i] === c));
  }
} catch (e) {}

// prefill code from ?c=XXXX
const urlCode = new URLSearchParams(location.search).get('c');
if (urlCode) $('codeInput').value = urlCode.toUpperCase().slice(0, 4);

// ============================================================== NETWORKING
function connect(then) {
  if (S.ws && S.ws.readyState === 1) { then(); return; }
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  S.ws = new WebSocket(`${proto}://${location.host}`);
  S.ws.onopen = () => then();
  S.ws.onmessage = e => handle(JSON.parse(e.data));
  S.ws.onclose = () => {
    if ($('screen-game').classList.contains('active') || $('screen-lobby').classList.contains('active')) {
      addFeed('Connection lost.', 'kill');
    }
  };
  S.ws.onerror = () => { $('menuErr').textContent = 'Could not reach the server.'; };
}
function sendMsg(o) { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(o)); }

function myName() {
  const n = $('nameInput').value.trim() || 'Runner';
  try { localStorage.setItem('bm_name', n); } catch (e) {}
  return n;
}

$('btnCreate').onclick = () => {
  $('menuErr').textContent = '';
  connect(() => {
    sendMsg({ t: 'create', name: myName() });
    if (S.pfpData) sendMsg({ t: 'pfp', data: S.pfpData });
  });
};
$('joinForm').onsubmit = (e) => {
  e.preventDefault();
  const code = $('codeInput').value.trim().toUpperCase();
  if (code.length !== 4) { $('menuErr').textContent = 'Codes are 4 characters.'; return; }
  $('menuErr').textContent = '';
  connect(() => {
    sendMsg({ t: 'join', code, name: myName() });
    if (S.pfpData) sendMsg({ t: 'pfp', data: S.pfpData });
  });
};
$('btnStart').onclick = () => sendMsg({ t: 'start' });
$('btnAgain').onclick = () => sendMsg({ t: 'again' });
$('btnCopy').onclick = () => {
  const link = `${location.origin}${location.pathname}?c=${S.code}`;
  navigator.clipboard?.writeText(link);
  $('btnCopy').textContent = 'copied!';
  setTimeout(() => ($('btnCopy').textContent = 'copy link'), 1400);
};

function handle(m) {
  switch (m.t) {
    case 'joined':
      S.id = m.id; S.code = m.code; S.isHost = m.host;
      $('lobbyCode').textContent = m.code;
      show('lobby');
      break;

    case 'roster': {
      S.isHost = (m.host === S.id);
      S.players.clear();
      for (const p of m.players) {
        const prev = S.players.get(p.id);
        const rec = { name: p.name, pfp: p.pfp, img: prev && prev.pfp === p.pfp ? prev.img : null };
        if (p.pfp && !rec.img) {
          const im = new Image();
          im.onload = () => { rec.ready = true; };
          im.src = p.pfp;
          rec.img = im;
        }
        S.players.set(p.id, rec);
      }
      renderRoster(m);
      break;
    }

    case 'start':
      S.world = m.world; S.cfg = m.cfg;
      S.ents.clear(); S.loot.clear(); S.particles.length = 0; S.floaters.length = 0;
      S.camInit = false;
      buildGroundTexture();
      $('feed').innerHTML = '';
      $('deadOverlay').classList.add('hidden');
      $('extractedOverlay').classList.add('hidden');
      $('markBanner').classList.add('hidden');
      show('game');
      resize();
      break;

    case 's': applySnapshot(m); break;
    case 'ev': onEvent(m); break;
    case 'results': renderResults(m.ranking); show('results'); break;
    case 'tolobby': show('lobby'); break;
    case 'err': $('menuErr').textContent = m.m; break;
  }
}

// ---------------------------------------------------------------- lobby UI
function renderRoster(m) {
  const wrap = $('roster');
  wrap.innerHTML = '';
  for (const p of m.players) {
    const d = document.createElement('div');
    d.className = 'rcard' + (p.id === m.host ? ' host' : '');
    const ball = document.createElement('div');
    ball.className = 'ball';
    if (p.pfp) ball.style.backgroundImage = `url(${p.pfp})`;
    else ball.style.background = RING_COLORS[p.id % RING_COLORS.length];
    d.appendChild(ball);
    const n = document.createElement('div');
    n.className = 'rn'; n.textContent = p.name + (p.id === S.id ? ' (you)' : '');
    d.appendChild(n);
    const t = document.createElement('div');
    t.className = 'rt'; t.textContent = p.id === m.host ? 'host' : 'runner';
    d.appendChild(t);
    wrap.appendChild(d);
  }
  $('lobbyCount').textContent = `${m.players.length} runner${m.players.length === 1 ? '' : 's'}`;
  $('btnStart').style.display = S.isHost ? '' : 'none';
  $('hostNote').style.display = S.isHost ? 'none' : '';
  $('btnAgain').style.display = S.isHost ? '' : 'none';
  $('againNote').style.display = S.isHost ? 'none' : '';
}

function renderResults(ranking) {
  const list = $('resList');
  list.innerHTML = '';
  ranking.forEach((r, i) => {
    const li = document.createElement('li');
    li.className = 'res-row' + (i === 0 ? ' first' : '');
    li.style.animationDelay = (i * 70) + 'ms';
    li.innerHTML = `
      <span class="res-rank">${i + 1}</span>
      <span class="res-ball" style="${r.pfp ? `background-image:url(${r.pfp})` : `background:${RING_COLORS[r.id % RING_COLORS.length]}`}"></span>
      <span class="res-name">${escapeHTML(r.name)}
        <span class="res-sub">${r.kills} kill${r.kills === 1 ? '' : 's'} · ${r.deaths} death${r.deaths === 1 ? '' : 's'}${r.extracted ? ' · extracted' : ''}</span>
      </span>
      <span class="res-val">${r.banked}</span>`;
    list.appendChild(li);
  });
}
function escapeHTML(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ============================================================== SNAPSHOTS
function applySnapshot(m) {
  S.snap = m; S.me = m.me;
  S.timeLeft = m.tl; S.cycleT = m.cy; S.zoneIndex = m.zi; S.zoneT = m.zt;
  S.wanted = m.wt; S.bounty = m.bt;

  const seen = new Set();
  for (const a of m.ps) {
    const [id, x, y, ang, hp, carry, dead, swing, bush, marked, immune] = a;
    seen.add(id);
    let e = S.ents.get(id);
    if (!e) { e = { x, y, rx: x, ry: y, ang, rang: ang }; S.ents.set(id, e); }
    e.x = x; e.y = y; e.ang = ang; e.hp = hp; e.carry = carry;
    e.dead = dead; e.swing = swing; e.bush = bush; e.marked = marked; e.immune = immune;
    e.lastSeen = S.t;
  }
  for (const [id, e] of S.ents) if (!seen.has(id)) S.ents.delete(id);

  S.loot.clear();
  for (const l of m.lt) S.loot.set(l[0], { x: l[1], y: l[2], val: l[3] });

  // HUD
  $('hudTime').textContent = `${Math.floor(m.tl / 60)}:${String(m.tl % 60).padStart(2, '0')}`;
  $('hudCycleT').textContent = m.cy;
  $('hudCycle').classList.toggle('pulse', m.cy <= 10);
  $('hudZoneT').textContent = m.zi < 0 ? `${m.zt}s` : `${m.zt}s`;
  $('hudZone').querySelector('.lbl').textContent = m.zi < 0 ? 'first pad in' : 'pad closes';
  const hpEl = $('hpFill');
  hpEl.style.width = clamp(m.me.hp, 0, 100) + '%';
  hpEl.style.background = m.me.hp > 60 ? 'linear-gradient(90deg,#3fd6a8,#7ff0c8)'
    : m.me.hp > 30 ? 'linear-gradient(90deg,#e6b450,#ffd484)'
      : 'linear-gradient(90deg,#e2483f,#ff8a5c)';
  $('dashPip').classList.toggle('cool', m.me.dc > 0);

  const carryEl = $('hudCarry');
  if (carryEl.textContent !== String(m.me.carry)) {
    carryEl.textContent = m.me.carry;
    const w = document.querySelector('.w-carry');
    w.classList.remove('bump'); void w.offsetWidth; w.classList.add('bump');
  }
  $('hudBank').textContent = m.me.banked;

  // channel ring
  const ch = $('channel');
  const p = m.me.ex > 0 ? m.me.ex : m.me.pk;
  if (p > 0 && p < 1.02 && m.me.alive) {
    ch.classList.remove('hidden');
    ch.classList.toggle('ext', m.me.ex > 0);
    $('chLabel').textContent = m.me.ex > 0 ? 'EXTRACTING' : 'LOOTING';
    $('chArc').style.strokeDashoffset = String(276.5 * (1 - clamp(p, 0, 1)));
  } else ch.classList.add('hidden');

  // overlays
  $('deadOverlay').classList.toggle('hidden', !!m.me.alive || !!m.me.ext);
  $('respawnT').textContent = m.me.rs;
  $('extractedOverlay').classList.toggle('hidden', !m.me.ext);

  const marked = m.wt === S.id;
  $('markBanner').classList.toggle('hidden', !marked);
  if (marked) $('markBounty').textContent = m.bt;
}

// ---------------------------------------------------------------- events
function onEvent(m) {
  switch (m.kind) {
    case 'kill': {
      const who = m.byName ? `<b>${escapeHTML(m.byName)}</b>` : 'The map';
      const verb = m.back ? 'backstabbed' : 'cut down';
      addFeed(`${who} ${verb} <b>${escapeHTML(m.name)}</b>${m.loot ? ` · took ${m.loot}` : ''}${m.bounty ? ` · <b>bounty ${m.bounty}</b>` : ''}`,
        m.back ? 'back' : 'kill');
      burst(m.x, m.y, m.back ? '#ff6b60' : '#e2483f', m.back ? 34 : 20);
      if (m.id === S.id || m.by === S.id) S.shake = Math.max(S.shake, m.back ? 16 : 10);
      break;
    }
    case 'hit':
      burst(m.x, m.y, m.back ? '#ff6b60' : '#ffb4ae', m.back ? 20 : 9);
      if (m.id === S.id) S.shake = Math.max(S.shake, m.back ? 14 : 7);
      break;
    case 'wanted':
      addFeed(`<b>${escapeHTML(m.name)}</b> is marked — bounty <b>${m.bounty}</b>`, 'kill');
      toast(m.id === S.id ? 'YOU ARE MARKED' : `${m.name.toUpperCase()} IS MARKED`,
        m.id === S.id ? 'the whole map sees you now' : `bounty ${m.bounty}`, '#ff6b60');
      break;
    case 'survived':
      addFeed(`<b>${escapeHTML(m.name)}</b> outlived the mark · +${m.val}`, 'gold');
      if (m.id === S.id) toast('YOU SURVIVED THE MARK', `+${m.val} carried`, '#e6b450');
      break;
    case 'extract':
      addFeed(`<b>${escapeHTML(m.name)}</b> extracted with <b>${m.val + m.bonus}</b>${m.bonus ? ' (marked!)' : ''}`, 'jade');
      if (m.id === S.id) $('extLine').textContent = `You banked ${m.val + m.bonus}${m.bonus ? ` including a ${m.bonus} bounty.` : '.'}`;
      break;
    case 'zone':
      addFeed('A new extraction pad is open', 'jade');
      toast('PAD OPEN', 'get there before it moves', '#3fd6a8');
      break;
    case 'loot':
      floater(`+${m.val}`, '#e6b450');
      break;
  }
}

function addFeed(html, cls) {
  const d = document.createElement('div');
  d.className = 'fitem ' + (cls || '');
  d.innerHTML = html;
  $('feed').prepend(d);
  while ($('feed').children.length > 6) $('feed').lastChild.remove();
  setTimeout(() => { d.style.transition = 'opacity .5s'; d.style.opacity = '0'; setTimeout(() => d.remove(), 520); }, 7000);
}
function toast(main, sub, color) {
  const d = document.createElement('div');
  d.className = 'toast-msg';
  d.style.color = color || '#fff';
  d.innerHTML = `${escapeHTML(main)}<small>${escapeHTML(sub || '')}</small>`;
  $('toast').innerHTML = '';
  $('toast').appendChild(d);
  setTimeout(() => d.remove(), 2500);
}
function floater(text, color) {
  const me = S.ents.get(S.id);
  if (!me) return;
  S.floaters.push({ x: me.rx, y: me.ry - 26, text, color, life: 1.1, vy: -34 });
}
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, sp = 40 + Math.random() * 190;
    S.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: 0.35 + Math.random() * 0.45, max: 0.8, color, r: 1.5 + Math.random() * 2.6,
    });
  }
}

// ================================================================== INPUT
const canvas = $('game');
const ctx = canvas.getContext('2d');
let DPR = 1, VW = 0, VH = 0;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  VW = canvas.clientWidth; VH = canvas.clientHeight;
  canvas.width = Math.round(VW * DPR);
  canvas.height = Math.round(VH * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize);

window.addEventListener('keydown', e => {
  if (!$('screen-game').classList.contains('active')) return;
  S.keys[e.code] = 1;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'Space') { sendMsg({ t: 'dash' }); e.preventDefault(); }
});
window.addEventListener('keyup', e => { S.keys[e.code] = 0; });
window.addEventListener('blur', () => { S.keys = {}; });

canvas.addEventListener('mousemove', e => {
  const r = canvas.getBoundingClientRect();
  S.mouse.x = e.clientX - r.left; S.mouse.y = e.clientY - r.top;
});
canvas.addEventListener('mousedown', e => {
  if (e.button !== 0) return;
  sendMsg({ t: 'atk', a: aimAngle() });
  S.swingFlash = 0.12;
});

function aimAngle() {
  // aim from where the ball actually is on screen, not the screen centre —
  // the camera leads toward the cursor, so those are not the same point
  const me = S.ents.get(S.id);
  const Z = zoom();
  const px = me ? (me.rx - S.camX) * Z + VW / 2 : VW / 2;
  const py = me ? (me.ry - S.camY) * Z + VH / 2 : VH / 2;
  return Math.atan2(S.mouse.y - py, S.mouse.x - px);
}

function pumpInput() {
  const now = performance.now();
  if (now - S.lastInputSent < 33) return;
  S.lastInputSent = now;
  const k = (S.keys.KeyW || S.keys.ArrowUp ? 1 : 0)
    | (S.keys.KeyS || S.keys.ArrowDown ? 2 : 0)
    | (S.keys.KeyA || S.keys.ArrowLeft ? 4 : 0)
    | (S.keys.KeyD || S.keys.ArrowRight ? 8 : 0)
    | (S.keys.KeyE ? 16 : 0);
  sendMsg({ t: 'i', k, a: aimAngle() });
}

// ============================================================== GROUND ART
// The floor never changes, so bake concrete + decals + light pools once into
// a half-resolution layer and blit it each frame.
let staticLayer = null;

function buildGroundTexture() {
  const W = S.world;
  const SC = 0.5;
  const c = document.createElement('canvas');
  c.width = Math.ceil(W.w * SC);
  c.height = Math.ceil(W.h * SC);
  const g = c.getContext('2d');
  g.scale(SC, SC);

  // --- concrete tile
  const t = document.createElement('canvas');
  t.width = t.height = 256;
  const tg = t.getContext('2d');
  tg.fillStyle = '#0f1218';
  tg.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2200; i++) {
    const v = 14 + Math.random() * 20;
    tg.fillStyle = `rgba(${v + 10},${v + 12},${v + 20},${0.2 + Math.random() * 0.45})`;
    tg.fillRect(Math.random() * 256, Math.random() * 256, 1, 1);
  }
  tg.strokeStyle = 'rgba(255,255,255,.026)';
  tg.lineWidth = 1;
  for (let i = 0; i <= 256; i += 64) {
    tg.beginPath(); tg.moveTo(i, 0); tg.lineTo(i, 256); tg.stroke();
    tg.beginPath(); tg.moveTo(0, i); tg.lineTo(256, i); tg.stroke();
  }
  g.fillStyle = g.createPattern(t, 'repeat');
  g.fillRect(0, 0, W.w, W.h);

  // --- decals: stains, cracks, painted arcs
  for (const d of (W.decals || [])) {
    g.save();
    g.translate(d.x, d.y);
    g.rotate(d.a);
    if (d.k === 0) {                       // oil stain
      const rg = g.createRadialGradient(0, 0, 1, 0, 0, d.r);
      rg.addColorStop(0, 'rgba(0,0,0,.42)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg;
      g.beginPath(); g.ellipse(0, 0, d.r, d.r * 0.7, 0, 0, TAU); g.fill();
    } else if (d.k === 1) {                // crack
      g.strokeStyle = 'rgba(0,0,0,.42)';
      g.lineWidth = 1.6;
      g.beginPath();
      let x = -d.r, y = 0;
      g.moveTo(x, y);
      for (let i = 0; i < 6; i++) {
        x += d.r / 3; y += (Math.random() - 0.5) * d.r * 0.4;
        g.lineTo(x, y);
      }
      g.stroke();
    } else {                               // faded paint marking
      g.strokeStyle = 'rgba(230,180,80,.055)';
      g.lineWidth = 5;
      g.beginPath(); g.arc(0, 0, d.r * 0.8, 0.4, 2.6); g.stroke();
    }
    g.restore();
  }

  // --- light pools (additive so they lift the floor rather than wash it)
  g.globalCompositeOperation = 'lighter';
  for (const L of (W.lights || [])) {
    const rg = g.createRadialGradient(L.x, L.y, 1, L.x, L.y, L.r);
    if (L.h) {  // rare cold blue lamp for contrast
      rg.addColorStop(0, 'rgba(80,125,190,.22)');
      rg.addColorStop(0.5, 'rgba(55,90,145,.08)');
    } else {
      rg.addColorStop(0, 'rgba(205,162,96,.23)');
      rg.addColorStop(0.5, 'rgba(160,118,64,.085)');
    }
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(L.x, L.y, L.r, 0, TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';

  staticLayer = c;
}

// ================================================================= RENDER
let lastFrame = performance.now();

function frame() {
  const now = performance.now();
  let dt = (now - lastFrame) / 1000;
  lastFrame = now;
  if (dt > 0.1) dt = 0.1;
  S.t += dt;

  if ($('screen-game').classList.contains('active') && S.world) {
    pumpInput();
    step(dt);
    draw(dt);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function step(dt) {
  const k = smooth(dt, 16);
  for (const e of S.ents.values()) {
    e.rx = lerp(e.rx, e.x, k);
    e.ry = lerp(e.ry, e.y, k);
    let d = e.ang - e.rang;
    while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
    e.rang += d * smooth(dt, 22);
  }
  const me = S.ents.get(S.id);
  if (me) {
    if (!S.camInit) { S.camX = me.rx; S.camY = me.ry; S.camInit = true; }
    // camera leads slightly toward the cursor - feels more deliberate
    const leadX = clamp((S.mouse.x - VW / 2) * 0.16, -150, 150);
    const leadY = clamp((S.mouse.y - VH / 2) * 0.16, -150, 150);
    S.camX = lerp(S.camX, me.rx + leadX, smooth(dt, 7));
    S.camY = lerp(S.camY, me.ry + leadY, smooth(dt, 7));
  }
  S.shake = Math.max(0, S.shake - dt * 42);
  if (S.swingFlash) S.swingFlash = Math.max(0, S.swingFlash - dt);

  for (let i = S.particles.length - 1; i >= 0; i--) {
    const p = S.particles[i];
    p.life -= dt;
    if (p.life <= 0) { S.particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= Math.pow(0.02, dt); p.vy *= Math.pow(0.02, dt);
  }
  for (let i = S.floaters.length - 1; i >= 0; i--) {
    const f = S.floaters[i];
    f.life -= dt; f.y += f.vy * dt; f.vy *= Math.pow(0.4, dt);
    if (f.life <= 0) S.floaters.splice(i, 1);
  }
}

function draw(dt) {
  const W = S.world;
  ctx.clearRect(0, 0, VW, VH);

  const sh = S.shake;
  const ox = sh ? (Math.random() - 0.5) * sh : 0;
  const oy = sh ? (Math.random() - 0.5) * sh : 0;
  const camX = S.camX + ox, camY = S.camY + oy;
  const Z = zoom();

  ctx.save();
  ctx.translate(VW / 2, VH / 2);
  ctx.scale(Z, Z);
  ctx.translate(-camX, -camY);

  // ---- ground (baked layer: concrete + decals + light pools)
  if (staticLayer) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(staticLayer, 0, 0, W.w, W.h);
  } else {
    ctx.fillStyle = '#0f1218';
    ctx.fillRect(0, 0, W.w, W.h);
  }

  // ---- extraction pads (draw all, dim the closed ones)
  W.zones.forEach((z, i) => {
    const active = i === S.zoneIndex;
    const pulse = 0.5 + 0.5 * Math.sin(S.t * 2.4);
    ctx.save();
    if (active) {
      const g = ctx.createRadialGradient(z.x, z.y, 8, z.x, z.y, z.r);
      g.addColorStop(0, 'rgba(63,214,168,.30)');
      g.addColorStop(0.65, 'rgba(63,214,168,.10)');
      g.addColorStop(1, 'rgba(63,214,168,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(63,214,168,${0.55 + pulse * 0.4})`;
      ctx.lineWidth = 3; ctx.setLineDash([16, 12]);
      ctx.lineDashOffset = -S.t * 26;
      ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      // inner rotating chevrons
      ctx.strokeStyle = `rgba(63,214,168,${0.3 + pulse * 0.25})`;
      ctx.lineWidth = 2;
      for (let a = 0; a < 4; a++) {
        const ang = S.t * 0.7 + (a * TAU) / 4;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.r * 0.55, ang, ang + 0.7);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = 'rgba(63,214,168,.13)';
      ctx.lineWidth = 2; ctx.setLineDash([8, 14]);
      ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  });

  // ---- bushes (under players)
  for (const b of W.bushes) {
    ctx.save();
    // soft outer falloff so the cover blends into the floor
    const og = ctx.createRadialGradient(b.x, b.y, b.r * 0.55, b.x, b.y, b.r * 1.12);
    og.addColorStop(0, 'rgba(14,30,22,.72)');
    og.addColorStop(1, 'rgba(14,30,22,0)');
    ctx.fillStyle = og;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 1.12, 0, TAU); ctx.fill();

    ctx.fillStyle = 'rgba(17,36,26,.8)';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.92, 0, TAU); ctx.fill();

    // clumps of leaves, lit from the top-left
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + b.x * 0.013;
      const cxp = b.x + Math.cos(a) * b.r * 0.42;
      const cyp = b.y + Math.sin(a) * b.r * 0.42;
      const lit = (Math.cos(a + 2.4) + 1) / 2;
      ctx.fillStyle = `rgba(${26 + lit * 20},${52 + lit * 30},${36 + lit * 20},.55)`;
      ctx.beginPath(); ctx.arc(cxp, cyp, b.r * 0.44, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // ---- loot
  for (const [, l] of S.loot) {
    const bob = Math.sin(S.t * 2.4 + l.x * 0.02) * 3;
    const size = l.val > 400 ? 13 : l.val > 210 ? 10.5 : 8.5;
    const col = l.val > 400 ? '#ffd484' : l.val > 210 ? '#e6b450' : '#c9964a';
    ctx.save();
    ctx.translate(l.x, l.y + bob);
    const g = ctx.createRadialGradient(0, 0, 1, 0, 0, size * 3.4);
    g.addColorStop(0, 'rgba(230,180,80,.35)');
    g.addColorStop(1, 'rgba(230,180,80,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, size * 3.4, 0, TAU); ctx.fill();
    ctx.rotate(S.t * 0.5);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, -size); ctx.lineTo(size, 0); ctx.lineTo(0, size); ctx.lineTo(-size, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,200,.55)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  }

  // ---- walls (extruded look: shadow, body, lit top edge)
  for (const w of W.walls) {
    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.fillRect(w.x + 7, w.y + 9, w.w, w.h);
  }
  for (const w of W.walls) {
    const g = ctx.createLinearGradient(w.x, w.y, w.x, w.y + w.h);
    g.addColorStop(0, '#2b3242');
    g.addColorStop(1, '#1a1f2b');
    ctx.fillStyle = g;
    ctx.fillRect(w.x, w.y, w.w, w.h);
    ctx.fillStyle = 'rgba(255,255,255,.07)';
    ctx.fillRect(w.x, w.y, w.w, 3);
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 1;
    ctx.strokeRect(w.x + .5, w.y + .5, w.w - 1, w.h - 1);
  }

  // ---- particles
  for (const p of S.particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // ---- players
  for (const [id, e] of S.ents) {
    if (e.dead) continue;
    drawRunner(id, e);
  }

  // ---- damage floaters
  ctx.textAlign = 'center';
  for (const f of S.floaters) {
    ctx.globalAlpha = clamp(f.life, 0, 1);
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  // ---- fog of war + vignette (screen space)
  drawFog();

  // ---- off-screen marker for the marked runner
  drawWantedArrow(camX, camY, Z);

  // ---- minimap
  drawMinimap();
}

function drawRunner(id, e) {
  const info = S.players.get(id) || { name: '?' };
  const R = 18;
  const isMe = id === S.id;
  const ring = isMe ? S.ringColor : RING_COLORS[id % RING_COLORS.length];

  ctx.save();
  ctx.translate(e.rx, e.ry);

  // stealth: someone hiding in a bush renders translucent
  if (e.bush && !isMe) ctx.globalAlpha = 0.62;

  // ground shadow
  ctx.fillStyle = 'rgba(0,0,0,.45)';
  ctx.beginPath(); ctx.ellipse(2, 6, R * 0.95, R * 0.55, 0, 0, TAU); ctx.fill();

  // marked: pulsing red halo, visible through everything
  if (e.marked) {
    const pulse = 0.5 + 0.5 * Math.sin(S.t * 5);
    const g = ctx.createRadialGradient(0, 0, R, 0, 0, R + 34 + pulse * 10);
    g.addColorStop(0, 'rgba(226,72,63,.5)');
    g.addColorStop(1, 'rgba(226,72,63,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, R + 44, 0, TAU); ctx.fill();
  }

  // melee swing arc
  if (e.swing > 0) {
    const prog = clamp(1 - e.swing / 0.55, 0, 1);
    const sweep = 1.9;
    const a0 = e.rang - sweep / 2 + sweep * prog * 1.15;
    ctx.save();
    ctx.globalAlpha = (1 - prog) * 0.85;
    const g = ctx.createRadialGradient(0, 0, R, 0, 0, R + 74);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.6, 'rgba(226,240,255,.30)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R + 74, a0 - 0.45, a0 + 0.45);
    ctx.closePath(); ctx.fill();
    // blade line
    ctx.strokeStyle = `rgba(255,255,255,${0.9 - prog * 0.8})`;
    ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(Math.cos(a0) * R, Math.sin(a0) * R);
    ctx.lineTo(Math.cos(a0) * (R + 62), Math.sin(a0) * (R + 62));
    ctx.stroke();
    ctx.restore();
  }

  // the ball itself
  ctx.save();
  ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.clip();
  if (info.img && info.img.complete && info.img.naturalWidth) {
    ctx.drawImage(info.img, -R, -R, R * 2, R * 2);
  } else {
    const g = ctx.createLinearGradient(-R, -R, R, R);
    g.addColorStop(0, ring); g.addColorStop(1, '#0d0f14');
    ctx.fillStyle = g; ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.font = '700 16px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((info.name || '?')[0].toUpperCase(), 0, 1);
  }
  // top-light so the ball reads as a sphere
  const sg = ctx.createRadialGradient(-R * 0.4, -R * 0.5, 1, 0, 0, R * 1.5);
  sg.addColorStop(0, 'rgba(255,255,255,.22)');
  sg.addColorStop(0.5, 'rgba(255,255,255,0)');
  sg.addColorStop(1, 'rgba(0,0,0,.45)');
  ctx.fillStyle = sg; ctx.fillRect(-R, -R, R * 2, R * 2);
  ctx.restore();

  // identity ring
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = e.marked ? '#ff6b60' : ring;
  ctx.beginPath(); ctx.arc(0, 0, R + 1, 0, TAU); ctx.stroke();

  // spawn immunity shimmer
  if (e.immune) {
    ctx.strokeStyle = `rgba(255,255,255,${0.25 + 0.2 * Math.sin(S.t * 9)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, R + 6, 0, TAU); ctx.stroke();
  }

  // facing nub — the blade hand
  ctx.save();
  ctx.rotate(e.rang);
  ctx.fillStyle = '#e8ecf4';
  ctx.beginPath();
  ctx.moveTo(R - 2, -3.5); ctx.lineTo(R + 11, 0); ctx.lineTo(R - 2, 3.5);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  // health arc (only when hurt)
  if (e.hp < 100) {
    ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.beginPath(); ctx.arc(0, 0, R + 7, -Math.PI * 0.75, -Math.PI * 0.25); ctx.stroke();
    ctx.strokeStyle = e.hp > 50 ? '#3fd6a8' : e.hp > 25 ? '#e6b450' : '#e2483f';
    ctx.beginPath();
    ctx.arc(0, 0, R + 7, -Math.PI * 0.75, -Math.PI * 0.75 + (Math.PI * 0.5) * (e.hp / 100));
    ctx.stroke();
  }

  // name + carried value
  ctx.textAlign = 'center';
  ctx.font = '500 11px "Space Grotesk", sans-serif';
  ctx.fillStyle = 'rgba(0,0,0,.7)';
  ctx.fillText(info.name, 0, R + 21);
  ctx.fillStyle = e.marked ? '#ff6b60' : isMe ? '#fff' : 'rgba(232,236,244,.82)';
  ctx.fillText(info.name, 0, R + 20);
  if (e.carry > 0) {
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#e6b450';
    ctx.fillText(String(e.carry), 0, R + 32);
  }

  ctx.restore();
}

// Keep roughly the same slice of the arena on screen whatever the window size.
function zoom() { return clamp(Math.min(VW / 1050, VH / 620), 0.95, 1.75); }

function drawFog() {
  const view = ((S.cfg && S.cfg.view) || 900) * zoom();
  const g = ctx.createRadialGradient(VW / 2, VH / 2, view * 0.44, VW / 2, VH / 2, view * 1.0);
  g.addColorStop(0, 'rgba(3,4,7,0)');
  g.addColorStop(0.66, 'rgba(3,4,7,.5)');
  g.addColorStop(1, 'rgba(3,4,7,.93)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VW, VH);

  // corner vignette
  const v = ctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.3, VW / 2, VH / 2, Math.max(VW, VH) * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,.6)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, VW, VH);

  // low-health blood pulse
  if (S.me && S.me.alive && S.me.hp < 40) {
    const a = (1 - S.me.hp / 40) * (0.16 + 0.1 * Math.sin(S.t * 5));
    const r = ctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.25, VW / 2, VH / 2, Math.max(VW, VH) * 0.7);
    r.addColorStop(0, 'rgba(226,72,63,0)');
    r.addColorStop(1, `rgba(226,72,63,${a})`);
    ctx.fillStyle = r; ctx.fillRect(0, 0, VW, VH);
  }
}

function drawWantedArrow(camX, camY, Z) {
  if (S.wanted == null || S.wanted === S.id) return;
  const e = S.ents.get(S.wanted);
  if (!e) return;
  const sx = (e.rx - camX) * Z + VW / 2, sy = (e.ry - camY) * Z + VH / 2;
  const pad = 54;
  if (sx > pad && sx < VW - pad && sy > pad && sy < VH - pad) return;
  const cx = VW / 2, cy = VH / 2;
  const a = Math.atan2(sy - cy, sx - cx);
  const rx = Math.min(VW / 2 - pad, VH / 2 - pad);
  const px = cx + Math.cos(a) * rx, py = cy + Math.sin(a) * rx;
  const d = Math.round(Math.hypot(e.rx - S.camX, e.ry - S.camY) / 10);

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(a);
  ctx.fillStyle = '#e2483f';
  ctx.shadowColor = '#e2483f'; ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.moveTo(15, 0); ctx.lineTo(-9, -9); ctx.lineTo(-4, 0); ctx.lineTo(-9, 9);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(px, py);
  ctx.textAlign = 'center';
  ctx.font = '700 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#ff6b60';
  ctx.fillText(`${d}m`, 0, 24);
  ctx.restore();
}

function drawMinimap() {
  const W = S.world;
  if (!W) return;
  const size = 158, pad = 16;
  const x0 = pad, y0 = pad;
  const s = size / Math.max(W.w, W.h);
  const mw = W.w * s, mh = W.h * s;

  ctx.save();
  ctx.globalAlpha = 0.92;
  ctx.fillStyle = 'rgba(8,10,15,.82)';
  roundRect(x0 - 6, y0 - 6, mw + 12, mh + 12, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.09)'; ctx.lineWidth = 1; ctx.stroke();

  ctx.save();
  ctx.beginPath(); ctx.rect(x0, y0, mw, mh); ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,.05)';
  for (const w of W.walls) ctx.fillRect(x0 + w.x * s, y0 + w.y * s, Math.max(1, w.w * s), Math.max(1, w.h * s));

  W.zones.forEach((z, i) => {
    const active = i === S.zoneIndex;
    ctx.strokeStyle = active ? '#3fd6a8' : 'rgba(63,214,168,.22)';
    ctx.lineWidth = active ? 2 : 1;
    ctx.beginPath(); ctx.arc(x0 + z.x * s, y0 + z.y * s, Math.max(3, z.r * s), 0, TAU); ctx.stroke();
    if (active) {
      ctx.fillStyle = 'rgba(63,214,168,.18)';
      ctx.beginPath(); ctx.arc(x0 + z.x * s, y0 + z.y * s, Math.max(3, z.r * s), 0, TAU); ctx.fill();
    }
  });

  // the mark is on everyone's map - that is the bounty
  if (S.wanted != null) {
    const e = S.ents.get(S.wanted);
    if (e) {
      ctx.fillStyle = '#e2483f';
      ctx.beginPath(); ctx.arc(x0 + e.rx * s, y0 + e.ry * s, 3.6, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(226,72,63,${0.35 + 0.35 * Math.sin(S.t * 5)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x0 + e.rx * s, y0 + e.ry * s, 8, 0, TAU); ctx.stroke();
    }
  }
  const me = S.ents.get(S.id);
  if (me) {
    ctx.fillStyle = S.ringColor;
    ctx.beginPath(); ctx.arc(x0 + me.rx * s, y0 + me.ry * s, 3, 0, TAU); ctx.fill();
  }
  ctx.restore();
  ctx.restore();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

resize();
