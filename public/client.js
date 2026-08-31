/* ===========================================================================
   BLACKMARK — client. Whole-room camera, server-authoritative everything.
   ======================================================================== */
'use strict';

const $ = id => document.getElementById(id);
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (dt, rate) => 1 - Math.exp(-rate * dt);
/* How far back the camera sits. Wide enough that a whole room fits when you
   stand in the middle of one — the readability the fitted camera gave us —
   without being so wide that a corridor feels like a hallway seen from orbit. */
const CAM_Z = 0.92;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function show(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $('screen-' + name).classList.add('active');
}

// The music never cuts between states — the one consistent complaint in the
// audio study this was built from was that a hard switch between the calm and
// combat tracks jolted players out of the game. Every track shares a clock and
// a key, so a crossfade lands in time and in tune.
// room kinds where nothing is trying to kill you
const QUIET_ROOMS = { shop: 1, treasure: 1, forge: 1, rest: 1, curse: 1, vault: 1 };

let musicWant = 'menu';
function musicState(name, fade) {
  musicWant = name;
  try { Sfx.music.set(name, fade); } catch (e) { /* audio is optional */ }
}

// ------------------------------------------------------------------ state
const S = {
  ws: null, id: null, code: null, isHost: false, catalog: null,
  // the character: class, stat sheet, perks, look. Lives in a file the player
  // keeps, so this is the only copy the client is authoritative about — and
  // even then the server re-validates it on every push.
  build: null, pfpImg: null, starter: null,
  profile: { marks: 0, unlocks: {}, runs: 0, wins: 0, bestRoom: 0 },
  players: new Map(),       // roster: name, pfp, img, agent
  ents: new Map(),          // smoothed player render entities
  enemies: new Map(),
  arena: null, snap: null, me: null, boss: null, bossR: null,
  bullets: new Map(),
  phase: 'fight', floorIdx: 0, floors: 3,
  particles: [], floaters: [], rings: [],
  shake: 0, t: 0, pfpData: null,
  keys: {}, mouse: { x: 0, y: 0 }, mouseDown: false,
  lastInput: 0, view: { z: 1, ox: 0, oy: 0 },
  nearShop: null, choicesOpen: false,
  // --- juice. hitstop freezes what the eye tracks (not the sim, which is the
  // server's) for a few frames so a kill lands with weight.
  hitstop: 0, lastStop: -9,
  // --- camera. The base framing is still the whole room; these ride on top:
  // a small punch-in for big moments and a lean toward where you are aiming.
  cam: { x: 0, y: 0, tx: 0, ty: 0 },
  zoom: 1, zoomT: 1, zoomHold: 0,
};

// Hit stop, in seconds. 40–80ms is the window where an impact reads as heavy
// without the game feeling like it dropped frames; the boss gets more because
// it happens once. The cooldown stops a busy room from chaining freezes into
// permanent slow motion.
function hitstop(sec, cooldown) {
  if (S.t - S.lastStop < (cooldown === undefined ? 0.12 : cooldown)) return;
  S.lastStop = S.t;
  S.hitstop = Math.min(0.26, Math.max(S.hitstop, sec));
}

// Punch the camera in by `amount` for `hold` seconds, then let it drift back.
function camPunch(amount, hold) {
  S.zoomT = Math.max(S.zoomT, clamp(amount, 1, 1.22));
  S.zoomHold = Math.max(S.zoomHold, hold || 0.4);
}


// A profile id, not an account. The server stores what carries over against it.
function profileId() {
  try {
    let id = localStorage.getItem('bm_pid');
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
      id = 'p' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem('bm_pid', id);
    }
    return id;
  } catch (e) {
    return 'p' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}
const PID = profileId();
const skillWasReady = { ab: false, ult: false, parry: false };

// ============================================================ AVATAR UPLOAD
const pctx = $('pfpPreview').getContext('2d');
function loadAvatarFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const size = 128;
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const x = c.getContext('2d');
      const s = Math.min(img.width, img.height);
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      S.pfpData = c.toDataURL('image/jpeg', 0.78);
      const shown = new Image();
      shown.onload = () => { S.pfpImg = shown; drawLookPreview(); };
      shown.src = S.pfpData;
      drawPfpPreview(c);
      sendMsg({ t: 'pfp', data: S.pfpData });
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}
function drawPfpPreview(src) {
  pctx.clearRect(0, 0, 120, 120);
  pctx.save(); pctx.beginPath(); pctx.arc(60, 60, 60, 0, TAU); pctx.clip();
  pctx.drawImage(src, 0, 0, 120, 120); pctx.restore();
  $('pfpDrop').classList.add('has');
}
$('pfpDrop').addEventListener('click', () => $('pfpInput').click());
$('pfpDrop').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') $('pfpInput').click(); });
$('pfpInput').addEventListener('change', e => loadAvatarFile(e.target.files[0]));
['dragenter', 'dragover'].forEach(ev => $('pfpDrop').addEventListener(ev, e => { e.preventDefault(); $('pfpDrop').classList.add('drag'); }));
['dragleave', 'drop'].forEach(ev => $('pfpDrop').addEventListener(ev, e => { e.preventDefault(); $('pfpDrop').classList.remove('drag'); }));
$('pfpDrop').addEventListener('drop', e => loadAvatarFile(e.dataTransfer.files[0]));
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => e.preventDefault());

try { const n = localStorage.getItem('bm_name'); if (n) $('nameInput').value = n; } catch (e) {}
const urlCode = new URLSearchParams(location.search).get('c');
if (urlCode) $('codeInput').value = urlCode.toUpperCase().slice(0, 4);

// ============================================================== NETWORKING
function connect(then) {
  if (S.ws && S.ws.readyState === 1) return then();
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  S.ws = new WebSocket(`${proto}://${location.host}`);
  S.ws.onopen = () => { sendMsg({ t: 'hello', pid: PID }); then(); };
  S.ws.onmessage = e => { try { handle(JSON.parse(e.data)); } catch (err) { console.error('message error:', err); } };
  S.ws.onclose = () => addFeed('Connection lost.', 'blood');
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
    sendMsg({ t: 'create', name: myName(), pid: PID });
    if (S.pfpData) sendMsg({ t: 'pfp', data: S.pfpData });
    if (S.build) pushBuild();
    if (S.starter) sendMsg({ t: 'weapon', id: S.starter });
  });
};
$('joinForm').onsubmit = e => {
  e.preventDefault();
  const code = $('codeInput').value.trim().toUpperCase();
  if (code.length !== 4) { $('menuErr').textContent = 'Codes are 4 characters.'; return; }
  connect(() => {
    sendMsg({ t: 'join', code, name: myName(), pid: PID });
    if (S.pfpData) sendMsg({ t: 'pfp', data: S.pfpData });
    if (S.build) pushBuild();
    if (S.starter) sendMsg({ t: 'weapon', id: S.starter });
  });
};
const muteBtn = $('muteBtn');
function syncMute() { muteBtn.classList.toggle('muted', Sfx.muted); }
muteBtn.onclick = () => {
  const m = Sfx.toggle();
  syncMute();
  if (!m) { Sfx.ui(); musicState(musicWant, 0.8); }
};
syncMute();

// ------------------------------------------------------------- audio mixer
// Testers in the study behind this could not turn anything down and said so;
// three sliders is a cheap fix and lets the music sit where each player wants.
const mixPanel = $('mixPanel');
const mixBtn = $('mixBtn');
function syncMix() {
  const v = Sfx.volumes;
  for (const k of ['master', 'music', 'sfx']) {
    const el = $('vol_' + k);
    if (!el) continue;
    el.value = String(Math.round(v[k] * 100));
    const out = $('volv_' + k);
    if (out) out.textContent = Math.round(v[k] * 100);
  }
}
if (mixBtn && mixPanel) {
  mixBtn.onclick = () => {
    const open = mixPanel.classList.toggle('open');
    mixBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { syncMix(); Sfx.ui(); }
  };
  // the outside-click close listens on pointerdown, so the panel and its own
  // button have to stop that same event or the panel would shut on every drag
  mixBtn.addEventListener('pointerdown', e => e.stopPropagation());
  mixPanel.addEventListener('pointerdown', e => e.stopPropagation());
  document.addEventListener('pointerdown', () => {
    if (mixPanel.classList.contains('open')) {
      mixPanel.classList.remove('open');
      mixBtn.setAttribute('aria-expanded', 'false');
    }
  });
  for (const k of ['master', 'music', 'sfx']) {
    const el = $('vol_' + k);
    if (!el) continue;
    el.oninput = () => {
      Sfx.setVolume(k, el.value / 100);
      const out = $('volv_' + k);
      if (out) out.textContent = el.value;
    };
    // a preview on release, so you can hear what you just set
    el.onchange = () => { if (k !== 'music') Sfx.uiBig(); };
  }
  syncMix();
}

// The browser will not make a sound before a gesture, so the opening track
// starts on whatever the player touches first.
window.addEventListener('pointerdown', function startMusic() {
  window.removeEventListener('pointerdown', startMusic);
  setTimeout(() => musicState(musicWant, 1.2), 120);
}, { once: false });

// --- builder controls
if ($('btnExport')) $('btnExport').onclick = exportCharacter;
if ($('btnImport')) $('btnImport').onclick = () => $('charInput').click();
if ($('charInput')) $('charInput').onchange = e => {
  S.importPending = true;
  importCharacter(e.target.files[0]);
  e.target.value = '';
};
for (const [id, key] of [['lookBody', 'body'], ['lookTrim', 'trim']]) {
  const el = $(id);
  if (!el) continue;
  el.oninput = () => { S.build.look[key] = el.value; drawLookPreview(); };
  el.onchange = () => pushBuild();
}
if ($('lookEmblem')) $('lookEmblem').onchange = () => {
  S.build.look.emblem = +$('lookEmblem').value;
  drawLookPreview(); pushBuild(); Sfx.ui();
};

$('btnStart').onclick = () => sendMsg({ t: 'start' });
$('btnAgain').onclick = () => sendMsg({ t: 'again' });
$('btnCopy').onclick = () => {
  navigator.clipboard?.writeText(`${location.origin}${location.pathname}?c=${S.code}`);
  $('btnCopy').textContent = 'copied!';
  setTimeout(() => ($('btnCopy').textContent = 'copy link'), 1400);
};

function handle(m) {
  switch (m.t) {
    case 'catalog': S.catalog = m; buildCreator(); renderArmoury(); renderStarters(); break;
    case 'build':
      // the server's word on what the build actually is, after validation
      S.build = m.b;
      buildCreator();
      if (m.warnings && m.warnings.length) {
        notify(m.warnings.map(esc).join(' · '), 'blood');
        Sfx.dry();
      } else if (S.importPending) {
        notify('Character imported', 'jade');
        S.importPending = false;
      }
      break;
    case 'profile':
      S.profile = m.p;
      // a note found mid-run updates the profile; rebuilding the whole lobby
      // and the character creator underneath a live fight is wasted work
      if (!$('screen-game').classList.contains('active')) { renderArmoury(); buildCreator(); }
      else renderLedger();
      if (m.bought) { notify(`<b>${esc(m.bought)}</b> acquired`, 'gold'); Sfx.coin(); }
      if (m.gained) showMarksGain(m.gained);
      break;
    case 'joined':
      S.id = m.id; S.code = m.code; S.isHost = m.host;
      $('lobbyCode').textContent = m.code;
      show('lobby');
      musicState('menu');
      break;
    case 'roster': {
      S.isHost = (m.host === S.id);
      for (const p of m.players) {
        const prev = S.players.get(p.id);
        const rec = { name: p.name, pfp: p.pfp, agent: p.agent, img: prev && prev.pfp === p.pfp ? prev.img : null };
        if (p.pfp && !rec.img) { const im = new Image(); im.src = p.pfp; rec.img = im; }
        S.players.set(p.id, rec);
      }
      for (const id of [...S.players.keys()]) if (!m.players.find(p => p.id === id)) S.players.delete(id);
      renderRoster(m);
      break;
    }
    case 'runstart':
      S.particles.length = 0; S.floaters.length = 0; S.rings.length = 0;
      S.hitstop = 0; S.zoom = S.zoomT = 1; S.zoomHold = 0;
      S.cam.x = S.cam.y = 0;
      $('feed').innerHTML = '';
      show('game'); resize();
      musicState('shop', 2.2);
      break;
    case 'floor':
      S.arena = m.arena; S.floorIdx = m.floor; S.floors = m.floors;
      S.ents.clear(); S.enemies.clear(); S.bullets.clear(); S.bossR = null;
      S.hitstop = 0; S.zoom = S.zoomT = 1; S.zoomHold = 0;
      S.cam.set = 0;
      lastRoomKind = null;
      buildFloor();
      $('hudBiome').textContent = biome().name;
      $('bossBar').classList.add('hidden');
      break;
    case 'roomkind': {
      // a test hook renamed a room mid-floor; keep the map honest, and drop the
      // baked chunks so the furniture that came with the old kind goes with it
      const RK = S.arena && S.arena.rooms[m.id];
      if (RK) RK.kind = m.kind;
      if (m.dressing && S.arena) { S.arena.dressing = m.dressing; chunks.clear(); }
      break;
    }
    case 's':
      applySnapshot(m);
      // events now ride inside the snapshot instead of arriving as their own frames
      if (m.ev) for (let i = 0; i < m.ev.length; i++) onEvent(m.ev[i]);
      if (m.me && m.me.ev) for (let i = 0; i < m.me.ev.length; i++) onEvent(m.me.ev[i]);
      break;
    case 'ev': onEvent(m); break;
    case 'evb': for (let i = 0; i < m.ev.length; i++) onEvent(m.ev[i]); break;
    case 'runover':
      renderResults(m); show('results');
      if (m.won) Sfx.win(); else Sfx.fail();
      musicState('menu', 2.8);
      break;
    case 'tolobby': show('lobby'); musicState('menu', 1.4); break;
    case 'err': $('menuErr').textContent = m.m; break;
  }
}

/* ====================================================== CHARACTER BUILDER
   Class, stats, perks, look. The rule that makes it a builder rather than a
   menu is scarcity: points are finite and every class caps its stats
   differently, so you cannot make the same character twice by accident.

   The perk list is deliberately shown *before* the points are spent and greys
   out what you cannot afford yet. Picking the perk you want and then working
   backwards to the stats is the loop worth having — it turns allocation into a
   plan instead of five sliders and a shrug. */

function classLocked(key) {
  if (!S.catalog) return false;
  if ((S.catalog.freeClasses || []).includes(key)) return false;
  const entry = (S.catalog.unlocks || []).find(u => u.kind === 'class' && u.cls === key);
  if (!entry) return false;
  return !(S.profile.unlocks && S.profile.unlocks[entry.id]);
}

function pointBudget() {
  const r = S.catalog.rules;
  const trained = (S.profile.unlocks && S.profile.unlocks.training) || 0;
  return r.startPoints + (S.build.level - 1) * r.perLevel + trained * 2;
}
function pointsSpent() {
  const cls = S.catalog.classes[S.build.cls];
  return S.catalog.statKeys.reduce((s, k) => s + (S.build.stats[k] - cls.base[k]), 0);
}
function perkSlots() {
  return S.catalog.rules.perkSlots + ((S.profile.unlocks && S.profile.unlocks.perkslot) || 0);
}
function statCap(k) {
  const cls = S.catalog.classes[S.build.cls];
  return Math.min(S.catalog.rules.statMax, cls.caps[k]);
}

function pushBuild() {
  sendMsg({ t: 'build', b: S.build });
}

function buildCreator() {
  if (!S.catalog || !S.catalog.classes) return;
  if (!S.build) S.build = defaultBuildFor(S.catalog.freeClasses[0]);
  renderClassGrid();
  renderStats();
  renderPerks();
  renderLook();
}

function defaultBuildFor(clsId) {
  const cls = S.catalog.classes[clsId];
  return {
    cls: clsId, stats: Object.assign({}, cls.base), perks: [],
    look: { body: cls.color, trim: '#e6b450', emblem: 0 }, level: 1,
  };
}

function renderClassGrid() {
  const g = $('classGrid');
  if (!g) return;
  g.innerHTML = '';
  for (const key of Object.keys(S.catalog.classes)) {
    const a = S.catalog.classes[key];
    const locked = classLocked(key);
    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'acard' + (key === S.build.cls ? ' on' : '') + (locked ? ' locked' : '');
    d.style.setProperty('--ac', a.color);
    // the caps are the pitch, so they are on the card rather than buried
    const caps = S.catalog.statKeys
      .map(k => `<span>${S.catalog.stats[k].short} <b>${a.caps[k]}</b></span>`).join('');
    d.innerHTML = `
      <div class="an">${esc(a.name)}</div>
      <div class="ab">${esc(a.blurb)}</div>
      <div class="arow caps">${caps}</div>
      <div class="skill-line"><kbd>Q</kbd><span><em>${esc(a.ability.name)}</em> — ${esc(a.ability.blurb)}</span></div>
      <div class="skill-line"><kbd>F</kbd><span><em>${esc(a.ult.name)}</em> — ${esc(a.ult.blurb)}</span></div>
      <div class="aff">prefers ${a.affinity === 'melee' ? 'blades' : a.affinity === 'gun' ? 'guns' : 'anything'}</div>`;
    d.onclick = () => {
      if (locked) {
        const entry = (S.catalog.unlocks || []).find(u => u.kind === 'class' && u.cls === key);
        notify(`${esc(a.name)} is locked — recruit in the armoury for <b>${entry ? entry.costs[0] : '?'}</b> marks`, 'blood');
        Sfx.dry();
        return;
      }
      // switching class resets the sheet: the caps are different, so carrying
      // the old numbers over would silently produce an illegal build
      S.build = defaultBuildFor(key);
      buildCreator();
      pushBuild();
    };
    g.appendChild(d);
  }
}

function renderStats() {
  const wrap = $('statList');
  if (!wrap) return;
  const cls = S.catalog.classes[S.build.cls];
  const left = pointBudget() - pointsSpent();
  $('ptsLeft').textContent = left;
  $('ptsLeft').classList.toggle('none', left <= 0);
  $('buildLevel').textContent = S.build.level;

  wrap.innerHTML = '';
  for (const k of S.catalog.statKeys) {
    const st = S.catalog.stats[k];
    const v = S.build.stats[k], base = cls.base[k], cap = statCap(k);
    const row = document.createElement('div');
    row.className = 'srow';
    row.style.setProperty('--sc', st.color);
    row.innerHTML = `
      <span class="sname">${st.name}</span>
      <div class="sbar"><i style="width:${(v / S.catalog.rules.statMax) * 100}%"></i>
        <u style="left:${(cap / S.catalog.rules.statMax) * 100}%"></u></div>
      <button class="sbtn" data-d="-1" ${v <= base ? 'disabled' : ''}>−</button>
      <b class="sval mono">${v}</b>
      <button class="sbtn" data-d="1" ${(v >= cap || left <= 0) ? 'disabled' : ''}>+</button>
      <span class="scap mono">/${cap}</span>`;
    row.querySelectorAll('.sbtn').forEach(b => {
      b.onclick = () => {
        const d = +b.dataset.d;
        const nv = S.build.stats[k] + d;
        if (nv < base || nv > cap) return;
        if (d > 0 && pointBudget() - pointsSpent() <= 0) return;
        S.build.stats[k] = nv;
        // a stat drop can invalidate a perk you already slotted; say so rather
        // than letting the server silently strip it later
        const dropped = S.build.perks.filter(id => !perkMet(id));
        if (dropped.length) {
          S.build.perks = S.build.perks.filter(id => perkMet(id));
          const names = dropped.map(id => S.catalog.perks.find(p => p.id === id).name);
          notify(`${names.join(', ')} no longer met — unslotted`, 'blood');
        }
        renderStats(); renderPerks(); pushBuild();
        Sfx.ui();
      };
    });
    const t = document.createElement('span');
    t.className = 'sblurb';
    t.textContent = st.blurb;
    row.appendChild(t);
    wrap.appendChild(row);
  }
}

function perkMet(id) {
  const perk = S.catalog.perks.find(p => p.id === id);
  if (!perk) return false;
  return Object.entries(perk.req).every(([k, v]) => S.build.stats[k] >= v);
}

function renderPerks() {
  const wrap = $('perkGrid');
  if (!wrap) return;
  const slots = perkSlots();
  $('perkCount').textContent = `${S.build.perks.length}/${slots}`;
  wrap.innerHTML = '';
  for (const perk of S.catalog.perks) {
    const met = perkMet(perk.id);
    const on = S.build.perks.includes(perk.id);
    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'pkcard t' + perk.tier + (on ? ' on' : '') + (met ? '' : ' unmet');
    const req = Object.entries(perk.req)
      .map(([k, v]) => `<span class="${S.build.stats[k] >= v ? 'ok' : ''}">${S.catalog.stats[k].short} ${v}</span>`)
      .join('');
    d.innerHTML = `
      <div class="pkn">${esc(perk.name)}</div>
      <div class="pkb">${esc(perk.blurb)}</div>
      <div class="pkr">${req}</div>`;
    d.onclick = () => {
      if (on) { S.build.perks = S.build.perks.filter(x => x !== perk.id); }
      else if (!met) {
        const need = Object.entries(perk.req).map(([k, v]) => `${v} ${S.catalog.stats[k].name}`).join(' and ');
        notify(`${esc(perk.name)} needs <b>${esc(need)}</b>`, 'blood');
        Sfx.dry(); return;
      } else if (S.build.perks.length >= slots) {
        notify(`Only <b>${slots}</b> perk slots — drop one first`, 'blood');
        Sfx.dry(); return;
      } else S.build.perks.push(perk.id);
      renderPerks(); pushBuild(); Sfx.ui();
    };
    wrap.appendChild(d);
  }
}

const EMBLEMS = ['none', 'bar', 'chevron', 'ring', 'cross', 'dot', 'split', 'crown'];

function renderLook() {
  const b = $('lookBody'), t = $('lookTrim'), e = $('lookEmblem');
  if (!b) return;
  b.value = S.build.look.body;
  t.value = S.build.look.trim;
  e.innerHTML = EMBLEMS.map((n, i) => `<option value="${i}">${n}</option>`).join('');
  e.value = String(S.build.look.emblem);
  drawLookPreview();
}

function drawLookPreview() {
  const c = $('lookPreview');
  if (!c) return;
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  const R = 42, cx = c.width / 2, cy = c.height / 2;
  drawBall(g, cx, cy, R, S.build.look, S.pfpImg || null);
}

// One place that paints a character ball, used by the preview, the roster and
// the arena, so the thing you built is the thing you see in the fight.
function drawBall(g, cx, cy, R, look, img) {
  g.save();
  g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.closePath();
  g.clip();
  if (img && img.complete && img.naturalWidth) {
    g.drawImage(img, cx - R, cy - R, R * 2, R * 2);
  } else {
    const grd = g.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    grd.addColorStop(0, look.body);
    grd.addColorStop(1, shade(look.body, -0.45));
    g.fillStyle = grd;
    g.fillRect(cx - R, cy - R, R * 2, R * 2);
  }
  // emblem, painted inside the clip so it always sits on the ball
  g.globalAlpha = 0.9;
  g.fillStyle = look.trim;
  const k = look.emblem | 0;
  if (k === 1) g.fillRect(cx - R, cy - R * 0.16, R * 2, R * 0.32);
  else if (k === 2) { g.beginPath(); g.moveTo(cx - R * .6, cy + R * .3); g.lineTo(cx, cy - R * .3); g.lineTo(cx + R * .6, cy + R * .3); g.lineTo(cx + R * .6, cy + R * .62); g.lineTo(cx, cy); g.lineTo(cx - R * .6, cy + R * .62); g.closePath(); g.fill(); }
  else if (k === 3) { g.lineWidth = R * 0.16; g.strokeStyle = look.trim; g.beginPath(); g.arc(cx, cy, R * 0.55, 0, TAU); g.stroke(); }
  else if (k === 4) { g.fillRect(cx - R * .12, cy - R * .7, R * .24, R * 1.4); g.fillRect(cx - R * .7, cy - R * .12, R * 1.4, R * .24); }
  else if (k === 5) { g.beginPath(); g.arc(cx, cy, R * 0.3, 0, TAU); g.fill(); }
  else if (k === 6) g.fillRect(cx - R, cy, R * 2, R);
  else if (k === 7) { g.beginPath(); g.moveTo(cx - R * .55, cy + R * .25); g.lineTo(cx - R * .3, cy - R * .35); g.lineTo(cx, cy + R * .05); g.lineTo(cx + R * .3, cy - R * .35); g.lineTo(cx + R * .55, cy + R * .25); g.closePath(); g.fill(); }
  g.globalAlpha = 1;
  g.restore();
  g.lineWidth = Math.max(2, R * 0.09);
  g.strokeStyle = look.trim;
  g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke();
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = v => clamp(Math.round(v + 255 * amt), 0, 255);
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/* ------------------------------------------------- character file I/O
   No account, no database: the character is a file the player keeps. That
   also means it is a file the player can edit, so the server re-validates
   everything on import and tells you what it had to change. */
function exportCharacter() {
  const data = {
    format: 'blackmark-character',
    version: 1,
    name: myName(),
    saved: new Date().toISOString(),
    build: S.build,
    pfp: S.pfpData || null,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(myName() || 'runner').replace(/[^\w-]/g, '')}.blackmark.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  notify('Character saved to your downloads', 'gold');
  Sfx.uiBig();
}

/* Which family you walk in with. It is a real fork rather than a cosmetic one:
   a blade has no ammo, closes ground with a lunge, and gets a health bonus for
   having to be in the room; a gun keeps you out of it. */
function renderStarters() {
  const wrap = $('starterRow');
  if (!wrap || !S.catalog) return;
  const starters = Object.values(S.catalog.weapons).filter(w => w.tier === 0);
  if (!S.starter) {
    const cls = S.catalog.classes[S.build ? S.build.cls : 'grunt'];
    S.starter = (cls && cls.affinity === 'melee') ? 'shortblade' : 'classic';
  }
  wrap.innerHTML = '';
  for (const w of starters) {
    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'wcard' + (w.id === S.starter ? ' on' : '');
    const detail = w.kind === 'melee'
      ? `${w.dmg} dmg · ${w.reach}px reach · ${w.steps.length}-hit combo · no ammo`
      : `${w.dmg} dmg · ${w.rpm} rpm · ${w.mag} rounds`;
    d.innerHTML = `
      <div class="wk">${w.kind === 'melee' ? 'BLADE' : 'GUN'}</div>
      <div class="wn">${esc(w.name)}</div>
      <div class="wd">${esc(detail)}</div>
      <div class="wb">${esc(w.blurb)}</div>`;
    d.onclick = () => {
      S.starter = w.id;
      renderStarters();
      sendMsg({ t: 'weapon', id: w.id });
      Sfx.ui();
    };
    wrap.appendChild(d);
  }
}

function importCharacter(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    let data;
    try { data = JSON.parse(r.result); } catch (e) {
      notify('That file is not a character', 'blood'); Sfx.dry(); return;
    }
    if (!data || data.format !== 'blackmark-character' || !data.build) {
      notify('That file is not a character', 'blood'); Sfx.dry(); return;
    }
    S.build = data.build;
    if (data.name) $('nameInput').value = String(data.name).slice(0, 14);
    if (data.pfp && typeof data.pfp === 'string' && data.pfp.startsWith('data:image/')) {
      S.pfpData = data.pfp;
      const im = new Image();
      im.onload = () => { S.pfpImg = im; drawPfpPreview(im); drawLookPreview(); };
      im.src = data.pfp;
      if (S.ws && S.ws.readyState === 1) sendMsg({ t: 'pfp', data: data.pfp });
    }
    // the server has the final say on whether this build is legal
    pushBuild();
    Sfx.uiBig();
  };
  r.readAsText(file);
}

/* The ledger: every page in the archive, with the ones you have found
   readable and the rest showing as gaps. Seeing how much is missing is the
   reason to open another chest. */
function renderLedger() {
  const wrap = $('ledger');
  if (!wrap || !S.catalog || !S.catalog.lore) return;
  const notes = S.catalog.lore.notes || [];
  const found = new Set((S.profile && S.profile.notes) || []);
  $('ledgerCount').textContent = found.size;
  $('ledgerTotal').textContent = 'of ' + notes.length;
  const floors = S.catalog.lore.floors || [];
  wrap.innerHTML = notes.map((n, i) => {
    const has = found.has(n.id);
    const where = floors[n.floor] ? floors[n.floor].name : '';
    return `<button type="button" class="lgcard${has ? '' : ' locked'}" data-note="${esc(n.id)}">
      <b>${has ? esc(n.title) : 'Page ' + (i + 1)}</b>
      <span>${has ? esc(where) : 'not found'}</span></button>`;
  }).join('');
  wrap.querySelectorAll('.lgcard:not(.locked)').forEach(el => {
    el.addEventListener('click', () => {
      const n = notes.find(x => x.id === el.dataset.note);
      if (n) showNote(n);
    });
  });
}

function renderArmoury() {
  if (!S.catalog || !S.catalog.unlocks) return;
  renderLedger();
  $('marksCount').textContent = S.profile.marks;
  const p = S.profile;
  $('profileLine').textContent = p.runs
    ? `${p.runs} run${p.runs === 1 ? '' : 's'} · best ${p.bestRoom} rooms · ${p.wins} complete. Marks are paid for every room you clear, win or lose.`
    : 'Marks are paid for every room you clear, win or lose.';

  const wrap = $('armoury');
  wrap.innerHTML = '';
  for (const u of S.catalog.unlocks) {
    const have = (p.unlocks && p.unlocks[u.id]) || 0;
    const maxed = have >= u.costs.length;
    const cost = maxed ? null : u.costs[have];
    const poor = !maxed && p.marks < cost;
    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'ucard' + (maxed ? ' owned' : poor ? ' poor' : '');
    const pips = u.costs.length > 1
      ? `<div class="pips">${u.costs.map((_, i) => `<i class="${i < have ? 'on' : ''}"></i>`).join('')}</div>`
      : '';
    d.innerHTML = `
      <div class="un"><span>${esc(u.name)}</span>
        <span class="uc">${maxed ? (u.costs.length > 1 ? 'MAX' : 'OWNED') : cost + ' mk'}</span></div>
      <div class="ub">${esc(u.blurb)}</div>${pips}`;
    if (!maxed) {
      d.onclick = () => {
        if (S.profile.marks < cost) { notify(`Need <b>${cost}</b> marks for ${esc(u.name)}`, 'blood'); Sfx.dry(); return; }
        sendMsg({ t: 'unlock', id: u.id });
      };
    }
    wrap.appendChild(d);
  }
}

// the kill feed lives inside the game HUD, so lobby messages need their own home
/* An NPC line, shown as a plate at the bottom of the screen. It fades on its
   own — a dialogue box you have to dismiss is a dialogue box that gets in the
   way of the thing chasing you. */
let talkTimer = null;
function showTalk(m) {
  const el = $('talkBox');
  if (!el) return;
  const who = m.who || 'SOMEONE';
  el.className = '';
  el.innerHTML = `<b>${esc(who)}</b><span>${esc(m.line)}</span>`;
  clearTimeout(talkTimer);
  talkTimer = setTimeout(() => el.classList.add('hidden'), m.gave ? 5200 : 4600);
  Sfx.ui();
}

/* VERITY in the same box, in its own colour. It talks while it is fighting
   you, so the line has to be readable at a glance and gone before it matters. */
function showVerity(m) {
  const el = $('talkBox');
  if (!el) return;
  el.className = 'verity ph' + (m.ph || 1);
  el.innerHTML = `<b>VERITY</b><span>${esc(m.line)}</span>`;
  clearTimeout(talkTimer);
  talkTimer = setTimeout(() => el.classList.add('hidden'), 4600);
}

/* A page of the archive. This one does stop you — it is the only reading in
   the game and it is always found somewhere already safe, in a chest you had
   to walk to and open. It closes on any key or click. */
function showNote(m) {
  const el = $('noteBox');
  if (!el) return;
  el.innerHTML = `<h4>${esc(m.title)}</h4><p>${esc(m.text)}</p><em>press anything</em>`;
  el.classList.remove('hidden');
  Sfx.uiBig();
  const close = () => {
    el.classList.add('hidden');
    window.removeEventListener('keydown', close, true);
    window.removeEventListener('mousedown', close, true);
  };
  setTimeout(() => {
    window.addEventListener('keydown', close, true);
    window.addEventListener('mousedown', close, true);
  }, 240);
  setTimeout(close, 14000);
}

let notifyTimer = null;
function notify(html, tone) {
  if ($('screen-game').classList.contains('active')) { addFeed(html, tone); return; }
  const el = $('profileLine');
  if (!el) return;
  el.innerHTML = html;
  el.style.color = tone === 'blood' ? 'var(--blood-hot)' : tone === 'gold' ? 'var(--gold)' : '';
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => { el.style.color = ''; renderArmoury(); }, 2600);
}

function showMarksGain(n) {
  const el = $('marksCount');
  el.textContent = S.profile.marks;
  el.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }],
    { duration: 520, easing: 'cubic-bezier(.2,1.4,.4,1)' }
  );
  notify(`<b>+${n}</b> marks banked`, 'gold');
}

function renderRoster(m) {
  const wrap = $('roster');
  wrap.innerHTML = '';
  for (const p of m.players) {
    const a = S.catalog ? S.catalog.classes[p.cls] : null;
    const look = p.look || { body: a ? a.color : '#e6b450', trim: '#e6b450', emblem: 0 };
    const d = document.createElement('div');
    d.className = 'rcard' + (p.id === m.host ? ' host' : '');
    const ball = document.createElement('div');
    ball.className = 'ball';
    if (p.pfp) ball.style.backgroundImage = `url(${p.pfp})`;
    else ball.style.background = look.body;
    ball.style.borderColor = look.trim;
    d.appendChild(ball);
    const n = document.createElement('div');
    n.className = 'rn'; n.textContent = p.name + (p.id === S.id ? ' (you)' : '');
    d.appendChild(n);
    const t = document.createElement('div');
    t.className = 'rt';
    const W = S.catalog && S.catalog.weapons[p.weapon];
    t.textContent = (a ? a.name : 'runner') + (W ? ` · ${W.name}` : '');
    if (a) t.style.color = a.color;
    d.appendChild(t);
    wrap.appendChild(d);
  }
  $('lobbyCount').textContent = `${m.players.length} runner${m.players.length === 1 ? '' : 's'}`;
  $('btnStart').style.display = S.isHost ? '' : 'none';
  $('hostNote').style.display = S.isHost ? 'none' : '';
  $('btnAgain').style.display = S.isHost ? '' : 'none';
  $('againNote').style.display = S.isHost ? 'none' : '';
}

function renderResults(m) {
  $('resTitle').textContent = m.won ? 'RUN COMPLETE' : 'RUN OVER';
  $('resTitle').className = 'res-title ' + (m.won ? 'win' : 'lose');
  const mins = Math.floor(m.time / 60), secs = m.time % 60;
  $('resSub').textContent = `${m.rooms} rooms cleared · ${m.kills} kills · ${mins}:${String(secs).padStart(2, '0')}`;
  const list = $('resList');
  list.innerHTML = '';
  m.players.sort((a, b) => b.kills - a.kills).forEach((r, i) => {
    const a = S.catalog ? S.catalog.classes[r.cls] : null;
    const look = r.look || { body: a ? a.color : '#e6b450', trim: '#e6b450' };
    const bits = [];
    const W = S.catalog && S.catalog.weapons[r.weapon];
    if (W) bits.push(W.name);
    for (const p of r.protocols) {
      const info = S.catalog.protocols.find(x => x.id === p.id);
      bits.push((info ? info.name : p.id) + (p.n > 1 ? ` ×${p.n}` : ''));
    }
    for (const c of (r.curses || [])) {
      const info = (S.catalog.curses || []).find(x => x.id === c);
      if (info) bits.push('✦ ' + info.name);
    }
    const li = document.createElement('li');
    li.className = 'res-row';
    li.style.animationDelay = (i * 70) + 'ms';
    li.innerHTML = `
      <span class="res-ball" style="${r.pfp ? `background-image:url(${r.pfp})` : `background:${look.body}`};border-color:${look.trim}"></span>
      <span class="res-name"><b>${esc(r.name)} · ${a ? esc(a.name) : ''} L${r.level || 1}</b><span>${esc(bits.join(' · ') || 'nothing to show for it')}</span></span>
      <span class="res-val">${r.kills}</span>`;
    list.appendChild(li);
  });
}

// =============================================================== SNAPSHOTS
function applySnapshot(m) {
  /* Doors, room flags and interactables only ride along when they change, so
     carry the last known copy forward. Everything downstream can keep reading
     them off the snapshot as though they arrived every frame. */
  if (m.rm) S.wRm = m.rm; else m.rm = S.wRm || [];
  const doorsChanged = !!m.dr;
  if (m.dr) S.wDr = m.dr; else m.dr = S.wDr || [];
  if (m.sp) S.wSp = m.sp; else m.sp = S.wSp || [];
  S.snap = m; S.me = m.me; S.phase = m.ph;
  if (doorsChanged) rebuildCollision();

  // players
  const seen = new Set();
  for (const p of m.ps) {
    seen.add(p.id);
    let e = S.ents.get(p.id);
    if (!e) { e = { rx: p.x, ry: p.y, rang: p.a }; S.ents.set(p.id, e); }
    Object.assign(e, p);
    if (e.rx === undefined) { e.rx = p.x; e.ry = p.y; }
  }
  for (const id of [...S.ents.keys()]) if (!seen.has(id)) S.ents.delete(id);

  // enemies
  const eseen = new Set();
  for (const a of m.es) {
    const [eid, type, x, y, ang, hp, mhp, flash, mark, spawn, elite, aim, tell, stun] = a;
    eseen.add(eid);
    let e = S.enemies.get(eid);
    if (!e) { e = { rx: x, ry: y, rang: ang, lx: x, ly: y, flip: false, moving: false }; S.enemies.set(eid, e); }
    // walk/idle animation and facing come from how the server moved it
    const dx = x - e.lx, dy = y - e.ly;
    e.moving = Math.hypot(dx, dy) > 1.1;
    if (dx < -0.6) e.flip = true; else if (dx > 0.6) e.flip = false;
    e.lx = x; e.ly = y;
    Object.assign(e, { eid, type, x, y, ang, hp, mhp, flash, mark, spawn, elite, aim, tell, stun });
    S.enemies.set(eid, e);
  }
  for (const id of [...S.enemies.keys()]) if (!eseen.has(id)) S.enemies.delete(id);

  // bullets: the server only tells us about births and deaths, we run the
  // flight ourselves so they move at frame rate rather than snapshot rate
  if (m.bn) {
    for (let i = 0; i < m.bn.length; i++) {
      const b = m.bn[i];
      S.bullets.set(b[0], {
        x: b[1], y: b[2], vx: b[3], vy: b[4],
        team: b[5], r: b[6], kind: b[7], life: b[8],
        ang: Math.atan2(b[4], b[3]), age: 0,
      });
    }
  }
  if (m.bd) for (let i = 0; i < m.bd.length; i++) S.bullets.delete(m.bd[i]);

  // boss
  S.boss = m.boss;
  if (m.boss) {
    if (!S.bossR) S.bossR = { rx: m.boss.x, ry: m.boss.y, rang: m.boss.a, eyeX: 0, eyeY: 0 };
  } else S.bossR = null;

  updateHUD(m);
}

// The music follows the room you are standing in rather than a screen change,
// because there are no screen changes any more.
let lastRoomKind = null;
function syncRoomMusic(m) {
  const A = S.arena;
  if (!A || !A.rooms) return;
  const R = A.rooms[m.me && m.me.rid !== undefined ? m.me.rid : 0];
  const kind = m.boss ? 'boss' : (R ? R.kind : 'fight');
  if (kind === lastRoomKind) return;
  lastRoomKind = kind;
  if (m.boss) musicState('boss', 2.4);
  else musicState(QUIET_ROOMS[kind] || kind === 'start' ? 'shop' : 'combat', 2.0);
}

function updateHUD(m) {
  const me = m.me;
  syncRoomMusic(m);
  const my = m.ps.find(p => p.id === S.id);
  const agent = S.catalog && my ? S.catalog.classes[my.cl] : null;
  if (agent) document.documentElement.style.setProperty('--ac', agent.color);

  const cleared = (m.rm || []).filter(x => x & 1).length;
  const total = (m.rm || []).length || 1;
  $('hudRoom').textContent = `${cleared}/${total}`;
  $('runProgress').style.width = ((cleared / total) * 100) + '%';
  $('hudWave').classList.toggle('hidden', !(m.wv && m.wv[1] && m.ph === 'fight' && !m.boss));
  if (m.wv) $('hudWaveN').textContent = `${m.wv[0]}/${m.wv[1]}`;

  // what kind of room you are standing in, named on the HUD
  const A = S.arena;
  const here = A && A.rooms && m.me ? A.rooms[m.me.rid] : null;
  const rk = S.catalog && here && S.catalog.rooms[here.kind];
  const rl = $('hudRoomKind');
  if (rl) {
    rl.textContent = rk ? rk.name : (here && here.kind === 'start' ? 'Landing' : '');
    rl.style.color = rk ? rk.color : 'var(--fg-faint)';
  }
  // the boss bar only while VERITY is actually up
  $('bossBar').classList.toggle('hidden', !m.boss);

  // run inventory: keys, forge tokens and any curses taken
  const inv = $('hudInv');
  if (inv) {
    const bits = [];
    if (me.ky) bits.push(`<span class="ivk">🗝 ${me.ky}</span>`);
    if (me.tk) bits.push(`<span class="ivt">⚒ ${me.tk}</span>`);
    for (const c of (me.cz || [])) {
      const info = (S.catalog.curses || []).find(x => x.id === c);
      if (info) bits.push(`<span class="ivc" title="${esc(info.cost)} / ${esc(info.gain)}">✦ ${esc(info.name)}</span>`);
    }
    inv.innerHTML = bits.join('');
    inv.classList.toggle('hidden', !bits.length);
  }

  // the challenge rule and its clock
  const ch = $('hudChal');
  if (ch) {
    if (m.ch) {
      ch.classList.remove('hidden');
      ch.classList.toggle('failed', !!m.ch[3]);
      $('chalName').textContent = m.ch[1];
      $('chalTime').textContent = m.ch[2] ? m.ch[2].toFixed(1) + 's' : '';
    } else ch.classList.add('hidden');
  }

  if (my) {
    $('hpFill').style.width = clamp((my.hp / my.mhp) * 100, 0, 100) + '%';
    $('hpTxt').textContent = my.hp;
    // the rally pool sits on the bar just past your current health
    const ral = (me && me.ral) || 0;
    $('hpRally').style.width = clamp(((my.hp + ral) / my.mhp) * 100, 0, 100) + '%';
    $('shFill').style.width = clamp((my.sh / Math.max(1, my.msh)) * 100, 0, 100) + '%';
    $('shTxt').textContent = my.sh;
    const ball = $('agentBall');
    const rec = S.players.get(S.id);
    if (rec && rec.pfp) ball.style.backgroundImage = `url(${rec.pfp})`;
    else if (agent) ball.style.background = agent.color;
  }

  // skills
  if (agent) {
    $('abName').textContent = agent.ability.name;
    $('ultName').textContent = agent.ult.name;
  }
  // cooldowns read as a radial sweep rather than a rectangle filling up
  const abPct = me.abm > 0 ? clamp(me.ab / me.abm, 0, 1) : 0;
  $('skillAb').querySelector('.sweep').style.setProperty('--p', (abPct * 100) + '%');
  const abReady = me.ab <= 0;
  if (abReady && !skillWasReady.ab) Sfx.ui();
  skillWasReady.ab = abReady;
  $('skillAb').classList.toggle('ready', abReady);

  const ultPct = 1 - clamp(me.uc / me.um, 0, 1);
  $('skillUlt').querySelector('.sweep').style.setProperty('--p', (ultPct * 100) + '%');
  $('ultTxt').textContent = `${Math.floor(me.uc)}/${me.um}`;
  const ultReady = me.uc >= me.um;
  if (ultReady && !skillWasReady.ult) Sfx.uiBig();
  skillWasReady.ult = ultReady;
  $('skillUlt').classList.toggle('ready', ultReady);

  // weapon. A blade has no magazine, so that whole readout is replaced with
  // the thing a blade user actually needs to see: where they are in the combo.
  const w = S.catalog && my ? S.catalog.weapons[my.w] : null;
  const melee = !!(w && w.kind === 'melee');
  $('wepName').textContent = w ? w.name : '—';
  $('wepPlate').classList.toggle('melee', melee);
  if (melee) {
    const steps = w.steps ? w.steps.length : 1;
    $('ammoNow').textContent = Math.min(steps, (my.ss || 0) + 1);
    $('ammoMag').textContent = '/' + steps;
    $('ammoNow').parentElement.classList.remove('low');
    $('magFill').style.width = (((my.ss || 0) + 1) / steps * 100) + '%';
    $('reloadWrap').classList.add('hidden');
  } else {
    $('ammoNow').textContent = me.ammo;
    $('ammoMag').textContent = '/' + me.mag;
    $('ammoNow').parentElement.classList.toggle('low', me.ammo <= Math.max(1, me.mag * 0.25));
    $('magFill').style.width = clamp((me.ammo / Math.max(1, me.mag)) * 100, 0, 100) + '%';
    const rl = me.rl > 0;
    $('reloadWrap').classList.toggle('hidden', !rl);
    if (rl && w) $('reloadFill').style.width = (100 * (1 - me.rl / (w.reload))) + '%';
  }
  $('hudCredits').textContent = me.cr;

  // parry readiness: a ring that fills back up, because a parry you cannot
  // throw is the single most important thing to know while being shot at
  const pr = $('skillParry');
  if (pr) {
    const pct = me.pcm > 0 ? clamp(me.pcd / me.pcm, 0, 1) : 0;
    pr.querySelector('.sweep').style.setProperty('--p', (pct * 100) + '%');
    const ready = me.pcd <= 0;
    if (ready && !skillWasReady.parry) Sfx.ui();
    skillWasReady.parry = ready;
    pr.classList.toggle('ready', ready);
    const pc = $('parryCount');
    if (pc) pc.textContent = me.prs || 0;
  }

  // boss bar
  if (m.boss) {
    $('bossBar').classList.remove('hidden');
    $('bossName').textContent = m.boss.name;
    $('bossPhase').textContent = 'PHASE ' + m.boss.ph;
    const pct = clamp((m.boss.hp / m.boss.mhp) * 100, 0, 100);
    $('bossFill').style.width = pct + '%';
    $('bossChip').style.width = pct + '%';
  } else $('bossBar').classList.add('hidden');

  // downed
  $('downOverlay').classList.toggle('hidden', !(my && my.dn));
  if (my && my.dn) $('downT').textContent = my.dt;

  // portal countdown
  $('portalHint').classList.toggle('hidden', !m.cd);
  if (m.cd) $('portalCd').textContent = Math.ceil(m.cd);

  // Stall proximity. There is no shop *phase* any more — a floor can hold two
  // shops and a forge at once — so standing next to the thing is the whole test.
  S.nearShop = null;
  if (my) {
    for (const s of m.sh) {
      const [i, x, y, kind, name, cost, sold, blurb] = s;
      if (sold) continue;
      if ((my.x - x) ** 2 + (my.y - y) ** 2 < 74 * 74) {
        S.nearShop = { name, cost, blurb, free: kind === 'temper' || kind === 'affix' };
        break;
      }
    }
  }
  $('shopHint').classList.toggle('hidden', !S.nearShop);
  if (S.nearShop) $('shopTxt').textContent =
    `${S.nearShop.name} — ${S.nearShop.free ? '1 token' : S.nearShop.cost + ' cr'} · ${S.nearShop.blurb}`;

  // protocol picker
  if (me.ch && !S.choicesOpen) openChoices(me.ch);
  if (!me.ch && S.choicesOpen) { S.choicesOpen = false; $('protoPick').classList.add('hidden'); }
}

function openChoices(list) {
  S.choicesOpen = true;
  const wrap = $('ppCards');
  wrap.innerHTML = '';
  list.forEach((c, i) => {
    const d = document.createElement('button');
    d.type = 'button';
    d.className = `pcard r${c.rarity}`;
    d.style.animationDelay = (i * 60) + 'ms';
    d.innerHTML = `<div class="prar">${c.rarity === 3 ? 'rare' : c.rarity === 2 ? 'uncommon' : 'common'}</div>
      <div class="pn">${esc(c.name)}</div><div class="pb">${esc(c.blurb)}</div>`;
    d.onclick = () => { sendMsg({ t: 'choose', id: c.id }); S.choicesOpen = false; $('protoPick').classList.add('hidden'); };
    wrap.appendChild(d);
  });
  $('protoPick').classList.remove('hidden');
}

// ------------------------------------------------------------------ events
function onEvent(m) {
  switch (m.kind) {
    case 'banner': showBanner(m.text, m.sub, m.tone); break;
    case 'shot': muzzle(m.x, m.y, m.a, m.k); Sfx.shot(m.k); break;
    case 'dmg':
      Sfx.hit(m.c);
      if (m.c) hitstop(0.055);          // crits get the longer freeze
      if (S.floaters.length < MAX_FLOATERS) {
        S.floaters.push({ x: m.x, y: m.y, text: String(m.v), color: m.c ? '#ffd484' : '#ffffff', life: 0.75, vy: -50, big: !!m.c });
      }
      break;
    case 'die': burst(m.x, m.y, m.c || '#e6b450', 16); Sfx.kill(); hitstop(0.042); break;
    case 'spark': burst(m.x, m.y, m.k ? '#ffb0a8' : '#ffe6a8', 4, 90); break;

    case 'phit':
      if (m.id === S.id) {
        S.shake = Math.max(S.shake, 7);
        Sfx.hurt();
        hitstop(0.06, 0.25);
        camPunch(1.03, 0.18);
      }
      burst(m.x, m.y, '#ff6b60', 8);
      break;
    case 'down': addFeed(`<b>${esc(m.name)}</b> is down`, 'blood'); Sfx.down(); break;
    case 'revived': addFeed(`<b>${esc(m.name)}</b> back up`, 'jade'); break;
    case 'out': addFeed(`<b>${esc(m.name)}</b> bled out`, 'blood'); break;
    case 'wave': addFeed(`Wave <b>${m.n}</b> of ${m.of}`, 'gold'); break;
    case 'clear': Sfx.clear(); break;
    case 'portal': addFeed(`<b>${esc(m.by)}</b> picked the ${m.kind === 'none' ? 'exit' : m.kind} door`, 'jade'); Sfx.door(); break;
    case 'protocol': addFeed(`<b>${esc(m.name)}</b> online`, 'gold'); Sfx.uiBig(); break;
    case 'bought': addFeed(`bought <b>${esc(m.name)}</b>`, 'gold'); Sfx.coin(); break;
    case 'nope': addFeed(m.m, 'blood'); Sfx.dry(); break;
    case 'note': addFeed(m.m, 'jade'); break;
    // health won back by staying in the fight
    case 'rally':
      if (S.floaters.length < MAX_FLOATERS) {
        S.floaters.push({ x: m.x, y: m.y - 26, text: '+' + m.v, color: '#3fd6a8', life: 0.7, vy: -60 });
      }
      if (m.id === S.id) { burst(m.x, m.y, '#3fd6a8', 8, 70); Sfx.rally(); }
      break;
    // sitting down by the fire: green motes and a soft chime, once per room
    case 'rest':
      if (m.id === S.id) { addFeed('The fire takes the edge off', 'jade'); Sfx.heal(); }
      burst(m.x, m.y - 10, '#3fd6a8', 22, 90);
      break;
    case 'pick':
      if (m.type === 'weapon') addFeed(`picked up the <b>${esc(S.catalog.weapons[m.w].name)}</b>`, 'gold');
      Sfx.pickup();
      break;
    case 'reload': if (m.id === S.id) Sfx.reload(); break;
    case 'reloaded': if (m.id === S.id) Sfx.reloaded(); break;
    case 'ability': abilityFx(m); Sfx.ability(m.cls); break;

    // --- melee. The swing itself is drawn from the snapshot, so these are
    // only the moments of contact.
    case 'swing': Sfx.swing(m.w); break;
    case 'parrystart': if (m.id === S.id) Sfx.parryStart(); break;
    case 'parry':
      addRing(m.x, m.y, m.perfect ? 10 : 8, m.perfect ? 130 : 70, m.perfect ? 0.45 : 0.28,
        m.perfect ? '#ffffff' : '#8ec5ff');
      burst(m.x, m.y, m.perfect ? '#ffffff' : '#8ec5ff', m.perfect ? 22 : 10, m.perfect ? 260 : 150);
      Sfx.parry(!!m.perfect);
      if (m.perfect) {
        // the whole point of a perfect read is that you feel it land
        hitstop(0.085, 0.06);
        S.shake = Math.max(S.shake, 9);
        camPunch(1.045, 0.3);
        if (m.id === S.id) addFeed('<b>PARRY</b>', 'gold');
      } else hitstop(0.03, 0.06);
      break;
    case 'slice': burst(m.x, m.y, '#cfe4ff', 6, 120); Sfx.slice(); break;
    case 'chest': burst(m.x, m.y, '#e6b450', 26, 180); Sfx.chest(); break;
    case 'chestrap': S.shake = Math.max(S.shake, 14); Sfx.dry(); addFeed('the chest was <b>bait</b>', 'blood'); break;
    case 'npcgave': burst(m.x, m.y, '#8ec5ff', 18, 150); Sfx.pickup(); break;
    case 'talk': showTalk(m); break;
    case 'verity': showVerity(m); break;
    case 'note-found': showNote(m); break;
    case 'notefx': burst(m.x, m.y, '#e6b450', 18, 120); break;
    case 'floorline': addFeed(esc(m.text), 'gold'); break;
    case 'sealed': Sfx.door(); addFeed('the doors <b>lock</b>', 'blood'); break;
    case 'doors': if (!m.shut) Sfx.door(); break;
    case 'roomstate': break;
    case 'aim': Sfx.aim(); break;
    case 'tell': break;
    case 'lunge': break;
    case 'melee':
      burst(m.x, m.y, m.c ? '#ffd484' : '#e8f0ff', m.c ? 14 : 8, m.c ? 200 : 140);
      Sfx.meleeHit(m.w, m.c);
      hitstop(m.c ? 0.06 : 0.038);
      break;
    case 'shock':
      S.shake = Math.max(S.shake, 12);
      addRing(m.x, m.y, 20, Math.max(24, m.r), 0.42, '#ffd484');
      Sfx.slam();
      hitstop(0.07, 0.25);
      break;

    // --- the new room types
    case 'forged':
      addFeed(`<b>${esc(m.name)}</b>`, 'gold');
      Sfx.forge();
      break;
    case 'cursed':
      addFeed(`<b>${esc(m.name)}</b> — ${esc(m.cost)} / ${esc(m.gain)}`, 'violet');
      Sfx.curse();
      camPunch(1.05, 0.5);
      break;
    case 'chalfail': addFeed('challenge <b>failed</b>', 'blood'); Sfx.dry(); break;
    case 'block':
      if (m.id === S.id) { burst(m.x, m.y, '#5aa9ff', 10, 130); Sfx.block(); }
      break;
    case 'refuse':
      S.shake = Math.max(S.shake, 18);
      burst(m.x, m.y, '#ffd93b', 40, 240);
      addRing(m.x, m.y, 14, 200, 0.6, '#ffd93b');
      addFeed(`<b>${esc(m.name)}</b> refused to die`, 'gold');
      Sfx.bossPhase();
      hitstop(0.14, 0);
      break;
    case 'ult':
      addFeed(`<b>${esc(m.name)}</b>`, 'violet');
      Sfx.ult();
      camPunch(1.05, 0.55);
      break;
    case 'bossin':
      addFeed(`<b>${esc(m.name)}</b> is in the room`, 'blood');
      Sfx.bossIn();
      camPunch(1.09, 1.5);              // the entrance gets a slow push in
      musicState('boss', 2.6);
      break;
    case 'bossphase':
      S.shake = Math.max(S.shake, 16);
      addFeed(`VERITY — <b>phase ${m.phase}</b>`, 'blood');
      Sfx.bossPhase();
      hitstop(0.11, 0.4);
      camPunch(1.07, 0.7);
      break;
    case 'bosscharge': S.shake = Math.max(S.shake, 5); Sfx.charge(); break;
    case 'bossslam':
      S.shake = Math.max(S.shake, 14);
      addRing(m.x, m.y, 20, 300, 0.5, '#ffd93b');
      Sfx.slam();
      hitstop(0.07, 0.3);
      camPunch(1.04, 0.25);
      break;
    case 'bossdead':
      S.shake = Math.max(S.shake, 22);
      burst(m.x, m.y, '#ffd93b', 90, 340);
      addRing(m.x, m.y, 20, 460, 0.9, '#ffd93b');
      Sfx.bossDown();
      hitstop(0.24, 0);
      camPunch(1.13, 1.3);
      break;
    case 'boom':
      S.shake = Math.max(S.shake, 8);
      addRing(m.x, m.y, 10, Math.max(12, m.r), 0.35, '#ff8a5c');
      Sfx.slam();
      burst(m.x, m.y, '#ff8a5c', 18);
      hitstop(0.04);
      break;
    case 'rebirth': burst(m.x, m.y, '#ff8a5c', 40, 260); addFeed('<b>Run It Back</b>', 'violet'); break;
  }
}

const MAX_RINGS = 24;
function addRing(x, y, r, max, dur, color) {
  if (S.rings.length > MAX_RINGS) S.rings.shift();
  S.rings.push({ x, y, r, max, dur, life: dur, color });
}

function abilityFx(m) {
  const cls = S.catalog && S.catalog.classes[m.cls];
  const c = cls ? cls.color : '#fff';
  burst(m.x, m.y, c, 22, 200);
  addRing(m.x, m.y, 12, m.cls === 'scout' ? 520 : m.cls === 'heavy' ? 190 : 200, 0.55, c);
}

function addFeed(html, cls) {
  const d = document.createElement('div');
  d.className = 'fitem ' + (cls || '');
  d.innerHTML = html;
  $('feed').prepend(d);
  while ($('feed').children.length > 6) $('feed').lastChild.remove();
  setTimeout(() => { d.style.transition = 'opacity .5s'; d.style.opacity = '0'; setTimeout(() => d.remove(), 520); }, 6000);
}
function showBanner(text, sub, tone) {
  const colors = { gold: '#e6b450', jade: '#3fd6a8', blood: '#ff6b60', violet: '#8b7bf0' };
  const d = document.createElement('div');
  d.className = 'banner-msg';
  d.style.color = colors[tone] || '#fff';
  d.innerHTML = `${esc(text)}<small>${esc(sub || '')}</small>`;
  $('banner').innerHTML = '';
  $('banner').appendChild(d);
  setTimeout(() => d.remove(), 2700);
}
const MAX_PARTICLES = 550, MAX_FLOATERS = 60;
function burst(x, y, color, n, sp) {
  sp = sp || 190;
  n = Math.min(n, Math.max(0, MAX_PARTICLES - S.particles.length));
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, s = 40 + Math.random() * sp;
    S.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.3 + Math.random() * 0.4, max: 0.7, color, r: 1.4 + Math.random() * 2.6 });
  }
}
function muzzle(x, y, a, kind) {
  if (S.particles.length > MAX_PARTICLES - 10) return;
  for (let i = 0; i < 5; i++) {
    const ang = a + (Math.random() - 0.5) * 0.5;
    const s = 120 + Math.random() * 220;
    S.particles.push({
      x: x + Math.cos(a) * 22, y: y + Math.sin(a) * 22,
      vx: Math.cos(ang) * s, vy: Math.sin(ang) * s,
      life: 0.1 + Math.random() * 0.1, max: 0.2,
      color: kind === 3 ? '#a7d4ff' : '#ffe6a8', r: 1.6 + Math.random() * 2,
    });
  }
}

// =================================================================== INPUT
const canvas = $('game');
const ctx = canvas.getContext('2d');
let DPR = 1, VW = 0, VH = 0;

// The canvas must never take its size from its own layout box — the box comes
// from the width/height attributes when CSS has not sized it, so reading it
// back feeds the canvas into itself and it doubles (or collapses) every call.
// Size from the viewport instead and pin the layout size inline, which makes
// the renderer immune to a stylesheet that failed to load.
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  const host = canvas.parentElement;
  let w = host ? host.clientWidth : 0;
  let h = host ? host.clientHeight : 0;
  if (w < 40 || h < 40) { w = window.innerWidth; h = window.innerHeight; }
  VW = clamp(Math.round(w), 320, 4096);
  VH = clamp(Math.round(h), 240, 2160);
  canvas.style.width = VW + 'px';
  canvas.style.height = VH + 'px';
  canvas.width = Math.round(VW * DPR);
  canvas.height = Math.round(VH * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  chunks.clear();
}
window.addEventListener('resize', resize);
if (window.ResizeObserver) {
  try { new ResizeObserver(() => resize()).observe(document.getElementById('screen-game')); } catch (e) {}
}

window.addEventListener('keydown', e => {
  if (!$('screen-game').classList.contains('active')) return;
  // a focused volume slider owns its arrow keys, but must not swallow WASD —
  // getting stuck unable to move because you nudged a slider would be worse
  // than the problem it fixes
  const ae = document.activeElement;
  if (ae && ae.tagName === 'INPUT' && /^(Arrow|Home|End|Page)/.test(e.code)) return;
  if (e.repeat) { S.keys[e.code] = 1; return; }
  S.keys[e.code] = 1;
  if (e.code === 'KeyR') sendMsg({ t: 'rl' });
  if (e.code === 'KeyQ') sendMsg({ t: 'ab' });
  if (e.code === 'KeyF') sendMsg({ t: 'ult' });
  if (e.code === 'KeyE') sendMsg({ t: 'buy' });
  if (e.code === 'Space') sendMsg({ t: 'pa' });
  if (e.code === 'KeyM') { const m = Sfx.toggle(); syncMute(); if (!m) musicState(musicWant, 0.8); }
  if (['KeyQ', 'KeyF', 'KeyR', 'KeyE', 'Space'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', e => { S.keys[e.code] = 0; });
window.addEventListener('blur', () => { S.keys = {}; S.mouseDown = false; });
canvas.addEventListener('mousemove', e => {
  const r = canvas.getBoundingClientRect();
  S.mouse.x = e.clientX - r.left; S.mouse.y = e.clientY - r.top;
});
canvas.addEventListener('mousedown', e => {
  if (e.button === 0) S.mouseDown = true;
  // right-click parries, for anyone who would rather not use the thumb
  if (e.button === 2) { e.preventDefault(); sendMsg({ t: 'pa' }); }
});
window.addEventListener('mouseup', e => { if (e.button === 0) S.mouseDown = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());

function screenToWorld(sx, sy) {
  const v = S.view;
  return { x: (sx - v.ox) / v.z, y: (sy - v.oy) / v.z };
}
function aimAngle() {
  const me = S.ents.get(S.id);
  const w = screenToWorld(S.mouse.x, S.mouse.y);
  if (!me) return 0;
  return Math.atan2(w.y - me.ry, w.x - me.rx);
}
function pumpInput() {
  const now = performance.now();
  if (now - S.lastInput < 22) return;
  S.lastInput = now;
  const k = (S.keys.KeyW || S.keys.ArrowUp ? 1 : 0)
    | (S.keys.KeyS || S.keys.ArrowDown ? 2 : 0)
    | (S.keys.KeyA || S.keys.ArrowLeft ? 4 : 0)
    | (S.keys.KeyD || S.keys.ArrowRight ? 8 : 0)
    | (S.mouseDown ? 16 : 0)
    | (S.keys.Space ? 64 : 0);
  sendMsg({ t: 'i', k, a: aimAngle() });
}

// ============================================================== BIOMES/ART
const BIOME = {
  vault: {
    name: 'THE VAULT',
    floor: '#141922', speck: [30, 36, 48], seam: 'rgba(160,200,255,.045)',
    top: '#39435a', top2: '#242c3c', side: '#141a26', edgeTop: '#3f4a63',
    crateTop: '#4a4132', crateSide: '#2a2418', crateLine: 'rgba(255,210,120,.25)',
    lamp: [150, 195, 255], warm: [110, 150, 210], accent: '#5aa9ff',
    tint: 'rgba(30,60,110,.07)', mote: 'rgba(170,205,255,.5)',
  },
  overgrowth: {
    name: 'OVERGROWTH',
    floor: '#141c16', speck: [34, 46, 36], seam: 'rgba(190,255,190,.04)',
    top: '#3a4a36', top2: '#232e22', side: '#141c15', edgeTop: '#42553c',
    crateTop: '#4a4132', crateSide: '#2a2418', crateLine: 'rgba(255,210,120,.22)',
    lamp: [160, 230, 160], warm: [120, 180, 110], accent: '#7fd48a',
    tint: 'rgba(30,80,45,.07)', mote: 'rgba(190,255,190,.45)',
  },
  furnace: {
    name: 'THE FURNACE',
    floor: '#1b1310', speck: [46, 32, 28], seam: 'rgba(255,170,110,.05)',
    top: '#4a352c', top2: '#2c1f1a', side: '#1a1210', edgeTop: '#553c31',
    crateTop: '#4a3a28', crateSide: '#2a1f14', crateLine: 'rgba(255,180,90,.28)',
    lamp: [255, 150, 80], warm: [220, 120, 60], accent: '#ff8a5c',
    tint: 'rgba(120,45,15,.09)', mote: 'rgba(255,180,110,.5)',
  },
};
const biome = () => BIOME[(S.arena && S.arena.biome) || 'vault'] || BIOME.vault;

/* ================================================== THE WORLD LAYER
   The world is far larger than the screen now, so it cannot be baked into one
   bitmap the way a single room could — a 3600x2000 floor is thirty megabytes
   before the wall layer, and there were two of those.

   Instead the floor is baked in 1024px chunks, lazily, the first time a chunk
   comes into view, and only the visible ones are drawn. A viewport holds about
   six of them; the cache keeps a few more for the ones you just walked away
   from and evicts the rest. Baking stays where it belongs — once per region,
   not once per frame — without the memory bill of a whole-world bitmap. */
let motes = [];
const useAtlas = () => window.Atlas && Atlas.ready;

/* 512 rather than 1024: baking is the one thing in this renderer that can miss
   a frame, and a quarter of the area is a quarter of the spike. At most one
   chunk is baked per frame — a region that is not ready yet draws as flat
   ground for a frame instead of stalling the whole game while it renders. */
const CHUNK = 512;
const CHUNK_CAP = 64;                 // canvases kept alive at once
const BAKE_BUDGET = 1;                // chunks baked per frame, hard cap
let bakesThisFrame = 0;

/* Most of a floor is solid rock, and a floor tile under a wall is a tile
   nobody ever sees. Rasterising the wall rects into a tile grid once per floor
   lets the chunk baker skip them — about two thirds of the tile draws in a
   chunk, which is most of the frame-time spike when a new region comes into
   view. */
/* The tile grid, unpacked from the floor message. It is the truth about what
   is solid — the merged rectangles are only a convenience for collision — and
   both the wall renderer and the "don't bother drawing floor nobody can see"
   skip read it. */
function unpackGrid(str, tw, th) {
  const out = new Uint8Array(tw * th);
  if (!str) return out;
  let v = str.charCodeAt(0) === 49 ? 1 : 0, i = 0;
  const parts = str.slice(1).split(',');
  for (let k = 0; k < parts.length; k++) {
    const n = parseInt(parts[k], 36);
    for (let j = 0; j < n && i < out.length; j++) out[i++] = v;
    v ^= 1;
  }
  return out;
}
function buildWallMask() {
  const A = S.arena;
  if (!A) { S.grid = null; S.depth = null; return; }
  S.gw = A.tw; S.gh = A.th;
  S.grid = unpackGrid(A.grid, A.tw, A.th);
  // no door state for this floor yet; blockedAt falls back to bare rock until
  // the first snapshot arrives, which is the same tick
  S.cgrid = null;
  buildDepth();
}

/* How deep into the rock each solid tile sits, capped at 3. Computed once per
   floor with a four-step flood out from the open ground, rather than by
   probing three rings of neighbours per tile every time a chunk is baked. */
function buildDepth() {
  const n = S.gw * S.gh;
  const d = new Uint8Array(n).fill(4);
  let frontier = [];
  for (let i = 0; i < n; i++) if (!S.grid[i]) { d[i] = 0; frontier.push(i); }
  for (let step = 1; step <= 4 && frontier.length; step++) {
    const next = [];
    for (const i of frontier) {
      const x = i % S.gw, y = (i / S.gw) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= S.gw || ny >= S.gh) continue;
          const j = ny * S.gw + nx;
          if (d[j] <= step) continue;
          d[j] = step; next.push(j);
        }
      }
    }
    frontier = next;
  }
  S.depth = d;
}
// a floor tile buried under rock is a tile nobody will ever see
function tileSeen(tx, ty) {
  if (!S.grid) return true;
  if (tx < 0 || ty < 0 || tx >= S.gw || ty >= S.gh) return false;
  return S.grid[ty * S.gw + tx] === 0;
}
const chunks = new Map();             // "cx,cy" -> { floor, wall, used }
let chunkClock = 0;

// tint the dungeon tiles toward the biome so all three floors don't look alike
const BIOME_TILE_TINT = {
  vault: 'rgba(70,110,170,.16)',
  overgrowth: 'rgba(70,150,80,.17)',
  furnace: 'rgba(180,70,30,.18)',
};

function buildFloor() {
  chunks.clear();
  buildWallMask();
  seedMotes();
}

/* A deterministic hash, so a given tile always draws the same floor variant.
   Math.random() here would reshuffle the floor every time a chunk was re-baked
   — walk away, come back, and the room you remember is a different room. */
function tileHash(x, y) {
  let n = (x * 73856093) ^ (y * 19349663);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function makeChunk(cx, cy) {
  const A = S.arena;
  const B = biome();
  const ox = cx * CHUNK, oy = cy * CHUNK;
  const G = 32;

  const fc = document.createElement('canvas');
  fc.width = CHUNK; fc.height = CHUNK;
  const g = fc.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#07080c';
  g.fillRect(0, 0, CHUNK, CHUNK);
  g.translate(-ox, -oy);

  if (useAtlas()) {
    for (let y = oy; y < oy + CHUNK; y += G) {
      for (let x = ox; x < ox + CHUNK; x += G) {
        if (!tileSeen(x / G, y / G)) continue;
        const r = tileHash(x / G, y / G);
        const name = r < 0.62 ? 'floor_1'
          : r < 0.74 ? 'floor_2' : r < 0.82 ? 'floor_3'
            : r < 0.88 ? 'floor_4' : r < 0.92 ? 'floor_5'
              : r < 0.95 ? 'floor_6' : r < 0.98 ? 'floor_7' : 'floor_8';
        Atlas.draw(g, name, x, y, 2);
      }
    }
  } else {
    for (let y = oy; y < oy + CHUNK; y += G) {
      for (let x = ox; x < ox + CHUNK; x += G) {
        if (!tileSeen(x / G, y / G)) continue;
        const r = tileHash(x / G, y / G);
        g.fillStyle = r < 0.5 ? B.floor : r < 0.8 ? B.floor2 : B.floor3;
        g.fillRect(x, y, G, G);
      }
    }
  }

  g.globalAlpha = 0.5;
  for (const d of (A.decals || [])) {
    if (d.x < ox - 120 || d.x > ox + CHUNK + 120 || d.y < oy - 120 || d.y > oy + CHUNK + 120) continue;
    g.save(); g.translate(d.x, d.y); g.rotate(d.a);
    g.fillStyle = d.k === 0 ? 'rgba(0,0,0,.30)' : d.k === 1 ? 'rgba(255,255,255,.035)'
      : d.k === 2 ? 'rgba(0,0,0,.18)' : 'rgba(255,220,160,.03)';
    g.beginPath(); g.ellipse(0, 0, d.r, d.r * 0.55, 0, 0, TAU); g.fill();
    g.restore();
  }
  g.globalAlpha = 1;

  g.globalCompositeOperation = 'overlay';
  g.fillStyle = BIOME_TILE_TINT[A.biome] || BIOME_TILE_TINT.vault;
  g.fillRect(ox, oy, CHUNK, CHUNK);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = 'rgba(138,138,158,1)';
  g.fillRect(ox, oy, CHUNK, CHUNK);
  paintLampCones(g, A, B, ox, oy);
  g.globalCompositeOperation = 'lighter';
  for (const L of (A.lights || [])) {
    if (L.x + L.r < ox || L.x - L.r > ox + CHUNK || L.y + L.r < oy || L.y - L.r > oy + CHUNK) continue;
    const rg = g.createRadialGradient(L.x, L.y, 1, L.x, L.y, L.r);
    const c1 = L.h ? B.lamp : B.warm;
    rg.addColorStop(0, `rgba(${c1[0]},${c1[1]},${c1[2]},.15)`);
    rg.addColorStop(.5, `rgba(${c1[0]},${c1[1]},${c1[2]},.055)`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(L.x, L.y, L.r, 0, TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';

  // The lip a wall hangs over the floor, and the shadow it throws, belong down
  // here with the ground — they land on tiles people walk on, and a shadow
  // painted over a player's feet is the layering bug this renderer had.
  drawWallSkirt(g, A, ox, oy, CHUNK);

  // the rock itself gets its own canvas, drawn after the ground and before
  // anything that moves
  const wc = document.createElement('canvas');
  wc.width = CHUNK; wc.height = CHUNK;
  const w = wc.getContext('2d');
  w.imageSmoothingEnabled = false;
  w.translate(-ox, -oy);
  if (useAtlas()) drawWallsTiled(w, A, ox, oy, CHUNK);
  else drawWallsProcedural(w, A, ox, oy, CHUNK);

  return { floor: fc, wall: wc, used: chunkClock };
}

function getChunk(cx, cy, budgeted) {
  const key = cx + ',' + cy;
  let c = chunks.get(key);
  if (c) { c.used = ++chunkClock; return c; }
  if (budgeted && bakesThisFrame >= BAKE_BUDGET) return null;
  c = makeChunk(cx, cy);
  bakesThisFrame++;
  window.__bakes = (window.__bakes || 0) + 1;
  c.used = ++chunkClock;
  chunks.set(key, c);
  if (chunks.size > CHUNK_CAP) {
    let oldest = null, oldestKey = null;
    for (const [k, v] of chunks) if (!oldest || v.used < oldest.used) { oldest = v; oldestKey = k; }
    if (oldestKey) chunks.delete(oldestKey);
  }
  return c;
}

/* Draw every chunk touching the view. `pass` is 'floor' or 'wall', so the
   entities can be sandwiched between the two.

   Only the slice of each chunk that is actually on screen gets blitted. Six
   whole 1024² canvases twice a frame is six megapixels of copying, most of it
   off-screen; clipping to the view cuts it to roughly the viewport, which on a
   software rasteriser is the difference between 43fps and 60. */
function drawChunks(pass, x0, y0, x1, y1) {
  const A = S.arena;
  const c0 = Math.max(0, Math.floor(x0 / CHUNK)), c1 = Math.floor(x1 / CHUNK);
  const r0 = Math.max(0, Math.floor(y0 / CHUNK)), r1 = Math.floor(y1 / CHUNK);
  const maxC = Math.floor((A.w - 1) / CHUNK), maxR = Math.floor((A.h - 1) / CHUNK);
  const wall = pass === 'wall';
  const H = CHUNK;
  const vx0 = Math.floor(x0), vy0 = Math.floor(y0);
  const vx1 = Math.ceil(x1), vy1 = Math.ceil(y1);
  for (let cy = r0; cy <= Math.min(r1, maxR); cy++) {
    for (let cx = c0; cx <= Math.min(c1, maxC); cx++) {
      const ox = cx * CHUNK, oy = cy * CHUNK;
      const sx = Math.max(0, vx0 - ox), sy = Math.max(0, vy0 - oy);
      const ex = Math.min(CHUNK, vx1 - ox), ey = Math.min(H, vy1 - oy);
      if (ex <= sx || ey <= sy) continue;
      const ch = getChunk(cx, cy, true);
      if (!ch) {                       // not baked yet: flat ground, no stall
        if (!wall) {
          ctx.fillStyle = biome().floor;
          ctx.fillRect(ox + sx, oy + sy, ex - sx, ey - sy);
        }
        continue;
      }
      ctx.drawImage(wall ? ch.wall : ch.floor,
        sx, sy, ex - sx, ey - sy,
        ox + sx, oy + sy, ex - sx, ey - sy);
    }
  }
  // Bake one chunk in the ring just outside the view, but only on a frame that
  // did not already bake something. Walking is continuous, so a one-chunk
  // margin means the tile you are about to see is ready before you see it.
  if (!wall && bakesThisFrame < BAKE_BUDGET) prebake(c0, r0, c1, r1, maxC, maxR);
}

function prebake(c0, r0, c1, r1, maxC, maxR) {
  for (let cy = Math.max(0, r0 - 1); cy <= Math.min(r1 + 1, maxR); cy++) {
    for (let cx = Math.max(0, c0 - 1); cx <= Math.min(c1 + 1, maxC); cx++) {
      if (chunks.has(cx + ',' + cy)) continue;
      getChunk(cx, cy);
      return;
    }
  }
}

/* Dust drifting in the light. The motes live in a window that follows the
   camera rather than covering the world — a floor-wide cloud at this density
   would be tens of thousands of particles, almost none of them on screen. */
const MOTE_N = 90, MOTE_SPAN = 1400;
function seedMotes() {
  motes.length = 0;
  for (let i = 0; i < MOTE_N; i++) {
    motes.push({
      x: Math.random() * MOTE_SPAN, y: Math.random() * MOTE_SPAN,
      r: 0.6 + Math.random() * 1.8, sp: 4 + Math.random() * 14,
      a: Math.random() * TAU, ph: Math.random() * TAU,
    });
  }
}

function drawProp(g, p, B) {
  g.save();
  g.translate(p.x, p.y);
  g.rotate(p.a);
  g.scale(p.s, p.s);

  switch (p.k) {
    case 'grate': {                       // floor grating
      g.fillStyle = 'rgba(0,0,0,.45)';
      g.fillRect(-26, -18, 52, 36);
      g.strokeStyle = 'rgba(255,255,255,.10)'; g.lineWidth = 2;
      for (let i = -22; i <= 22; i += 7) { g.beginPath(); g.moveTo(i, -16); g.lineTo(i, 16); g.stroke(); }
      g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 1.5;
      g.strokeRect(-26, -18, 52, 36);
      break;
    }
    case 'pipe': {                        // pipe running along the floor
      g.fillStyle = '#2b3240';
      g.fillRect(-56, -8, 112, 16);
      g.fillStyle = 'rgba(255,255,255,.13)';
      g.fillRect(-56, -7, 112, 3);
      g.fillStyle = 'rgba(0,0,0,.4)';
      g.fillRect(-56, 4, 112, 4);
      g.fillStyle = '#39425a';
      g.fillRect(-20, -11, 10, 22); g.fillRect(24, -11, 10, 22);
      break;
    }
    case 'hazard': {                      // painted caution stripes
      g.globalAlpha = .5;
      g.beginPath(); g.rect(-40, -11, 80, 22); g.clip();
      for (let i = -60; i < 60; i += 16) {
        g.fillStyle = (i / 16) % 2 ? 'rgba(230,180,80,.55)' : 'rgba(20,20,20,.5)';
        g.beginPath();
        g.moveTo(i, -12); g.lineTo(i + 10, -12); g.lineTo(i + 22, 12); g.lineTo(i + 12, 12);
        g.closePath(); g.fill();
      }
      break;
    }
    case 'cable': {
      g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 3.5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-46, 0);
      g.bezierCurveTo(-16, -22, 16, 22, 46, -4); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(-46, -1.5);
      g.bezierCurveTo(-16, -23, 16, 20, 46, -5.5); g.stroke();
      break;
    }
    case 'bolt': {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU, r = 13;
        g.fillStyle = 'rgba(255,255,255,.09)';
        g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, 2.8, 0, TAU); g.fill();
        g.fillStyle = 'rgba(0,0,0,.4)';
        g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r + 1.4, 2.2, 0, TAU); g.fill();
      }
      break;
    }
    case 'puddle': {
      const rg = g.createRadialGradient(0, 0, 2, 0, 0, 34);
      rg.addColorStop(0, 'rgba(20,32,44,.75)');
      rg.addColorStop(.75, 'rgba(16,26,36,.5)');
      rg.addColorStop(1, 'rgba(16,26,36,0)');
      g.fillStyle = rg;
      g.beginPath(); g.ellipse(0, 0, 34, 21, 0, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(150,200,255,.14)'; g.lineWidth = 1.4;
      g.beginPath(); g.ellipse(0, 0, 30, 18, 0, 0, TAU); g.stroke();
      g.fillStyle = 'rgba(180,220,255,.10)';
      g.beginPath(); g.ellipse(-8, -5, 11, 4, -.3, 0, TAU); g.fill();
      break;
    }
    case 'moss': {
      for (let i = 0; i < 7; i++) {
        const a = Math.random() * TAU, d = Math.random() * 22;
        g.fillStyle = `rgba(${58 + Math.random() * 40},${96 + Math.random() * 50},${52 + Math.random() * 30},${.3 + Math.random() * .3})`;
        g.beginPath();
        g.ellipse(Math.cos(a) * d, Math.sin(a) * d, 10 + Math.random() * 14, 7 + Math.random() * 9, Math.random() * 3, 0, TAU);
        g.fill();
      }
      break;
    }
    case 'root': {
      g.strokeStyle = 'rgba(56,74,44,.75)'; g.lineWidth = 7; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-44, 6);
      g.bezierCurveTo(-14, -18, 12, 20, 46, -8); g.stroke();
      g.strokeStyle = 'rgba(96,132,78,.5)'; g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(-44, 4);
      g.bezierCurveTo(-14, -20, 12, 18, 46, -10); g.stroke();
      g.strokeStyle = 'rgba(56,74,44,.6)'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(0, 3); g.lineTo(-14, 26); g.stroke();
      break;
    }
    case 'rubble': {
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * TAU, d = 6 + Math.random() * 20, s = 4 + Math.random() * 9;
        const x = Math.cos(a) * d, y = Math.sin(a) * d;
        g.fillStyle = 'rgba(0,0,0,.4)';
        g.beginPath(); g.ellipse(x + 2, y + 3, s, s * .6, 0, 0, TAU); g.fill();
        g.fillStyle = `rgba(${70 + Math.random() * 30},${72 + Math.random() * 28},${82 + Math.random() * 26},.8)`;
        g.beginPath();
        g.moveTo(x - s, y); g.lineTo(x - s * .3, y - s * .8); g.lineTo(x + s, y - s * .2); g.lineTo(x + s * .4, y + s * .7);
        g.closePath(); g.fill();
      }
      break;
    }
    case 'bones': {
      g.fillStyle = 'rgba(206,206,190,.35)';
      for (let i = 0; i < 3; i++) {
        g.save(); g.rotate(i * 1.1);
        g.beginPath(); g.ellipse(0, 0, 17, 3.2, 0, 0, TAU); g.fill();
        g.beginPath(); g.arc(-17, 0, 4, 0, TAU); g.fill();
        g.beginPath(); g.arc(17, 0, 4, 0, TAU); g.fill();
        g.restore();
      }
      break;
    }
    case 'seam': {                        // glowing crack in the floor
      g.globalCompositeOperation = 'lighter';
      const rg = g.createRadialGradient(0, 0, 1, 0, 0, 46);
      rg.addColorStop(0, 'rgba(255,120,40,.38)');
      rg.addColorStop(1, 'rgba(255,90,20,0)');
      g.fillStyle = rg;
      g.beginPath(); g.ellipse(0, 0, 46, 20, 0, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(255,190,110,.85)'; g.lineWidth = 2.6; g.lineCap = 'round';
      g.beginPath(); let x = -34, y = 0; g.moveTo(x, y);
      for (let i = 0; i < 6; i++) { x += 11; y += (Math.random() - .5) * 11; g.lineTo(x, y); }
      g.stroke();
      g.globalCompositeOperation = 'source-over';
      break;
    }
    case 'ash': {
      for (let i = 0; i < 16; i++) {
        g.fillStyle = `rgba(20,16,14,${.25 + Math.random() * .35})`;
        g.beginPath();
        g.arc((Math.random() - .5) * 54, (Math.random() - .5) * 40, 1.4 + Math.random() * 3, 0, TAU);
        g.fill();
      }
      break;
    }
  }
  g.restore();
}

// ================================================================== RENDER
let lastFrame = performance.now();
let frameErrors = 0;
function frame() {
  // Always re-schedule first. If draw() throws, the loop must survive — losing
  // the rAF chain freezes the whole game with no way back.
  requestAnimationFrame(frame);
  const now = performance.now();
  let dt = (now - lastFrame) / 1000; lastFrame = now;
  if (dt > 0.1) dt = 0.1;
  S.t += dt;
  // Hit stop freezes the picture, not the loop. Everything keeps drawing and
  // the server keeps simulating; interpolation simply stops advancing, then
  // catches up on its own when the freeze lifts.
  let vdt = dt;
  if (S.hitstop > 0) { S.hitstop -= dt; vdt = 0; }
  try {
    if ($('screen-game').classList.contains('active') && S.arena) { pumpInput(); step(vdt); draw(dt); }
  } catch (err) {
    if (frameErrors++ < 5) console.error('frame error:', err);
    if (frameErrors === 5) console.error('further frame errors suppressed');
  }
}
requestAnimationFrame(frame);

function step(dt) {
  const k = smooth(dt, 26);
  for (const e of S.ents.values()) {
    e.rx = lerp(e.rx, e.x, k); e.ry = lerp(e.ry, e.y, k);
    let d = e.a - e.rang; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
    e.rang += d * smooth(dt, 30);
  }
  for (const e of S.enemies.values()) {
    e.rx = lerp(e.rx, e.x, k); e.ry = lerp(e.ry, e.y, k);
    let d = e.ang - e.rang; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
    e.rang += d * smooth(dt, 24);
  }
  if (S.boss && S.bossR) {
    const b = S.bossR;
    b.rx = lerp(b.rx, S.boss.x, smooth(dt, 28));
    b.ry = lerp(b.ry, S.boss.y, smooth(dt, 28));
    let d = S.boss.a - b.rang; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
    b.rang += d * smooth(dt, 9);
  }
  // fly the bullets locally; straight lines, so this matches the server exactly
  if (S.arena && S.bullets.size) {
    for (const [id, b] of S.bullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      b.age += dt;
      if (b.life <= 0) { S.bullets.delete(id); continue; }
      /* Cull on impact locally so rounds never appear to pass through a wall
         while we wait for the server to confirm it. One tile lookup, against
         the same grid the server collides with — walking the wall list per
         bullet per frame was thousands of rectangle tests a frame once a floor
         had fifty of them. */
      if (blockedAt(b.x, b.y)) { S.bullets.delete(id); continue; }
    }
  }

  S.shake = Math.max(0, S.shake - dt * 40);

  // ---------------------------------------------------------------- camera
  // Base framing stays "the whole room fits", which is what makes this read
  // like Soul Knight. On top of that the camera leans a little toward where
  // you are aiming and punches in for big beats; both are clamped so the room
  // can never slide off the edge of the frame.
  if (S.zoomHold > 0) S.zoomHold -= dt;
  else S.zoomT = lerp(S.zoomT, 1, smooth(dt, 3.2));
  // in fast, out slower — a punch that snaps back reads as a glitch, one that
  // takes all day leaves the room framed wrong long after the moment passed
  S.zoom = lerp(S.zoom, S.zoomT, smooth(dt, S.zoom < S.zoomT ? 9 : 5.5));
  if (Math.abs(S.zoom - 1) < 0.004 && S.zoomHold <= 0) { S.zoom = 1; S.zoomT = 1; }

  const self = S.ents.get(S.id);
  if (self && S.arena) {
    // Lead the camera toward where you are aiming, then clamp so the view
    // never leaves the world. The clamp is what stops a corridor at the edge
    // of the map from showing half a screen of nothing.
    const reach = 120;
    S.cam.tx = self.rx + Math.cos(self.rang) * reach;
    S.cam.ty = self.ry + Math.sin(self.rang) * reach;
    const z = CAM_Z * S.zoom;
    const halfW = VW / (2 * z), halfH = VH / (2 * z);
    const A = S.arena;
    S.cam.tx = A.w > halfW * 2 ? clamp(S.cam.tx, halfW, A.w - halfW) : A.w / 2;
    S.cam.ty = A.h > halfH * 2 ? clamp(S.cam.ty, halfH, A.h - halfH) : A.h / 2;
    if (!S.cam.set) { S.cam.x = S.cam.tx; S.cam.y = S.cam.ty; S.cam.set = 1; }
    S.cam.x = lerp(S.cam.x, S.cam.tx, smooth(dt, 6));
    S.cam.y = lerp(S.cam.y, S.cam.ty, smooth(dt, 6));
    // Clamp where the camera *is*, not only where it is heading. Coming out of
    // a zoom punch the safe box grows back faster than the lerp can follow it,
    // and one frame of that is a strip of black along the edge of the map.
    S.cam.x = A.w > halfW * 2 ? clamp(S.cam.x, halfW, A.w - halfW) : A.w / 2;
    S.cam.y = A.h > halfH * 2 ? clamp(S.cam.y, halfH, A.h - halfH) : A.h / 2;
  }

  // The dust drifts inside a window that wraps and is drawn relative to the
  // camera, so it follows you instead of existing across the whole floor.
  for (const m of motes) {
    m.x += Math.cos(m.a) * m.sp * dt;
    m.y += Math.sin(m.a) * m.sp * dt - 4 * dt;
    m.a += (Math.random() - .5) * dt * 1.2;
    if (m.x < 0) m.x += MOTE_SPAN; else if (m.x > MOTE_SPAN) m.x -= MOTE_SPAN;
    if (m.y < 0) m.y += MOTE_SPAN; else if (m.y > MOTE_SPAN) m.y -= MOTE_SPAN;
  }

  for (let i = S.particles.length - 1; i >= 0; i--) {
    const p = S.particles[i];
    p.life -= dt;
    if (p.life <= 0) { S.particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= Math.pow(0.04, dt); p.vy *= Math.pow(0.04, dt);
  }
  for (let i = S.floaters.length - 1; i >= 0; i--) {
    const f = S.floaters[i];
    f.life -= dt; f.y += f.vy * dt; f.vy *= Math.pow(0.35, dt);
    if (f.life <= 0) S.floaters.splice(i, 1);
  }
  for (let i = S.rings.length - 1; i >= 0; i--) {
    const r = S.rings[i];
    r.life -= dt;
    if (r.life <= 0) S.rings.splice(i, 1);
  }
}

// Debug switches so a profiling harness can bisect the frame cost. All off by
// default; nothing reads them in normal play.
const DBG = (window.__DBG = { skip: {} });

function draw() {
  const A = S.arena;

  // a missed resize must never leave a stretched or stale-sized canvas
  if (Math.abs(window.innerWidth - VW) > 2 || Math.abs(window.innerHeight - VH) > 2) resize();
  if (VW < 40 || VH < 40) return;

  // clear the whole backing store, not a transform-dependent slice of it
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  /* The camera follows you now. A floor is far bigger than the screen, so
     "fit the room" is not a thing that can be done any more — but the reason
     that framing worked is worth keeping, which is that you could always see
     the whole fight. So the zoom sits just wide enough to hold a room, the
     camera leads slightly toward your aim, and it clamps hard at the world's
     edges so you never pan into black. */
  const z = CAM_Z * S.zoom;
  const ox = VW / 2 - S.cam.x * z;
  const oy = VH / 2 - S.cam.y * z;
  S.view = { z, ox, oy };

  const sh = S.shake;
  const shx = sh ? (Math.random() - .5) * sh : 0;
  const shy = sh ? (Math.random() - .5) * sh : 0;

  // the world rectangle currently on screen, used to pick chunks
  const vx0 = -(ox + shx) / z, vy0 = -(oy + shy) / z;
  const vx1 = vx0 + VW / z, vy1 = vy0 + VH / z;

  bakesThisFrame = 0;
  ctx.save();
  ctx.translate(ox + shx, oy + shy);
  ctx.scale(z, z);
  if (!DBG.skip.floor) drawChunks('floor', vx0, vy0, vx1, vy1);
  /* The rock goes down before anything that moves. Players and enemies only
     ever stand on floor, so there is no case where one should be hidden behind
     stone — and drawing the rock last meant every wall lip and shadow was
     painted over whoever was standing next to it. */
  if (!DBG.skip.walls) drawChunks('wall', vx0, vy0, vx1, vy1);
  drawLampFixtures(ctx, A, biome(), vx0, vy0, vx1, vy1);
  drawWorldDoors(A, vx0, vy0, vx1, vy1);
  if (!DBG.skip.motes) drawMotes(S.cam.x, S.cam.y);

  // zones under everything
  if (S.snap && !DBG.skip.zones) for (let i = 0; i < S.snap.zn.length; i++) drawZone(S.snap.zn[i]);

  // pickups
  for (const [pid, type, x, y, wep] of (S.snap ? S.snap.pk : [])) drawPickup(type, x, y, wep);

  // the way down, the stalls, the sigils and everything you can walk up to
  if (S.snap) {
    for (const [x, y, kind] of S.snap.po) drawPortal(x, y, kind);
    for (const st of S.snap.sh) drawShopItem(st);
    drawCurseSigils();
    drawSpots();
  }

  // rings (shockwaves)
  for (const ring of S.rings) {
    const p = clamp(1 - ring.life / ring.dur, 0, 1);
    const rad = Math.max(0.5, ring.r + (ring.max - ring.r) * p);
    ctx.strokeStyle = ring.color;
    ctx.globalAlpha = (1 - p) * 0.8;
    ctx.lineWidth = 5 * (1 - p) + 1;
    ctx.beginPath(); ctx.arc(ring.x, ring.y, rad, 0, TAU); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // room dressing — the pixel-art furniture that says what room this is
  if (!DBG.skip.dressing) drawDressing(A, vx0, vy0, vx1, vy1);

  // enemies
  if (!DBG.skip.enemies) for (const e of S.enemies.values()) drawEnemy(e);

  // boss
  if (S.boss && S.bossR && !DBG.skip.boss) drawVerity(S.boss, S.bossR);

  // players
  if (!DBG.skip.players) for (const e of S.ents.values()) if (!e.out) drawAgent(e);

  // bullets
  if (!DBG.skip.bullets) for (const b of S.bullets.values()) drawBullet(b);

  // particles + numbers
  if (!DBG.skip.particles) for (const p of S.particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  if (!DBG.skip.floaters) for (const f of S.floaters) {
    ctx.globalAlpha = clamp(f.life / 0.75, 0, 1);
    ctx.font = `700 ${f.big ? 20 : 15}px "JetBrains Mono", monospace`;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)';
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;

  ctx.restore();
  if (!DBG.skip.vignette) vignette();
  if (!DBG.skip.minimap) drawMinimap();
  drawGuideArrow(ox + shx, oy + shy, z);
}

// Tiled walls: brick face across the block, a capped lip along the top, and a
// 32px skirt below so blocks read as solid volumes you stand behind.
/* ------------------------------------------------------------- the rock

   Walls used to be drawn from the merged rectangles the server sends for
   collision. Those rectangles are an arbitrary slice of one continuous field
   of rock, so drawing each as a free-standing block gave every slice its own
   lit top edge and its own drop shadow — bright seams and dark bands running
   through the middle of solid stone, which is what "the layers are broken"
   looks like from the outside.

   These two draw from the tile grid instead and ask the only question that
   matters per tile: is the neighbour floor? Rock deep inside the mass is
   plain and dark; only the faces that a room can actually see get lit. */

const solidAt = (tx, ty) =>
  (!S.grid || tx < 0 || ty < 0 || tx >= S.gw || ty >= S.gh) ? 1 : S.grid[ty * S.gw + tx];

/* The grid the *simulation* sees: rock plus whatever doors are shut. Rebuilt
   only when the door state actually changes, which is a few times a floor. */
function rebuildCollision() {
  if (!S.grid) { S.cgrid = null; return; }
  if (!S.cgrid || S.cgrid.length !== S.grid.length) S.cgrid = new Uint8Array(S.grid.length);
  S.cgrid.set(S.grid);
  const A = S.arena, shut = (S.snap && S.snap.dr) || [];
  if (!A || !A.doors) return;
  for (let i = 0; i < A.doors.length; i++) {
    if (!shut[i]) continue;
    const d = A.doors[i];
    const span = Math.max(1, d.span || 1);
    const tx0 = Math.round(d.x / 32), ty0 = Math.round(d.y / 32);
    const start = -(span >> 1);
    for (let k = 0; k < span; k++) {
      const tx = d.vert ? tx0 : tx0 + start + k;
      const ty = d.vert ? ty0 + start + k : ty0;
      if (tx >= 0 && ty >= 0 && tx < S.gw && ty < S.gh) S.cgrid[ty * S.gw + tx] = 1;
    }
  }
}
function blockedAt(x, y) {
  const g = S.cgrid || S.grid;
  if (!g) return false;
  const tx = (x / 32) | 0, ty = (y / 32) | 0;
  if (tx < 0 || ty < 0 || tx >= S.gw || ty >= S.gh) return true;
  return g[ty * S.gw + tx] !== 0;
}

// how far from open ground this tile is, capped — the deeper, the darker
function rockDepth(tx, ty) {
  if (!S.depth || tx < 0 || ty < 0 || tx >= S.gw || ty >= S.gh) return 3;
  const v = S.depth[ty * S.gw + tx];
  return v > 3 ? 3 : v > 0 ? v - 1 : 0;
}

function wallTileRange(ox, oy, size) {
  const G = 32;
  return {
    x0: Math.floor(ox / G) - 1, y0: Math.floor(oy / G) - 2,
    x1: Math.ceil((ox + size) / G) + 1, y1: Math.ceil((oy + size) / G) + 2,
  };
}

function drawWallsTiled(ctx, A, ox, oy, size) {
  const G = 32;
  ctx.imageSmoothingEnabled = false;
  const R = wallTileRange(ox, oy, size);

  for (let ty = R.y0; ty < R.y1; ty++) {
    for (let tx = R.x0; tx < R.x1; tx++) {
      if (!solidAt(tx, ty)) continue;
      const x = tx * G, y = ty * G;
      const openAbove = !solidAt(tx, ty - 1);
      const openBelow = !solidAt(tx, ty + 1);
      const openLeft = !solidAt(tx - 1, ty);
      const openRight = !solidAt(tx + 1, ty);

      // The cap: rock with open ground above it is the far side of a room, and
      // what you see of it is its top surface.
      if (openAbove) {
        const name = openLeft ? 'wall_top_left' : openRight ? 'wall_top_right' : 'wall_top_mid';
        Atlas.draw(ctx, name, x, y, 2);
      } else {
        Atlas.draw(ctx, 'wall_mid', x, y, 2);
      }

      // dressing only on a face you can see from a room, and only sometimes
      if (openBelow && !openAbove) {
        const key = (tx * 31 + ty * 17) % 100;
        if (key < 14) {
          Atlas.draw(ctx, ['wall_banner_red', 'wall_banner_blue', 'wall_banner_green', 'wall_banner_yellow'][key % 4], x, y, 2);
        } else if (key < 24) {
          Atlas.draw(ctx, key % 2 ? 'wall_hole_1' : 'wall_hole_2', x, y, 2);
        } else if (key < 30 && A.biome === 'overgrowth') {
          Atlas.draw(ctx, 'wall_goo', x, y, 2);
        }
      }

      // deep rock is not scenery, so let it fall away into the dark
      const d = rockDepth(tx, ty);
      if (d > 0) {
        ctx.fillStyle = `rgba(4,5,9,${d === 1 ? 0.28 : d === 2 ? 0.5 : 0.68})`;
        ctx.fillRect(x, y, G, G);
      }
    }
  }
}

function drawWallsProcedural(ctx, A, ox, oy, size) {
  const G = 32;
  const B = biome();
  const R = wallTileRange(ox, oy, size);

  for (let ty = R.y0; ty < R.y1; ty++) {
    for (let tx = R.x0; tx < R.x1; tx++) {
      if (!solidAt(tx, ty)) continue;
      const x = tx * G, y = ty * G;
      const openAbove = !solidAt(tx, ty - 1);

      if (openAbove) {
        const g = ctx.createLinearGradient(x, y, x, y + G);
        g.addColorStop(0, B.top); g.addColorStop(1, B.top2);
        ctx.fillStyle = g;
        ctx.fillRect(x, y, G, G);
        ctx.fillStyle = 'rgba(255,255,255,.10)';
        ctx.fillRect(x, y, G, 2.5);
      } else {
        ctx.fillStyle = B.top2;
        ctx.fillRect(x, y, G, G);
        ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1;
        ctx.strokeRect(x + .5, y + .5, G - 1, G - 1);
      }

      const d = rockDepth(tx, ty);
      if (d > 0) {
        ctx.fillStyle = `rgba(4,5,9,${d === 1 ? 0.28 : d === 2 ? 0.5 : 0.68})`;
        ctx.fillRect(x, y, G, G);
      }
    }
  }
}

/* The bits of a wall that land on the floor: the lip hanging off a face and
   the shadow it throws. These belong in the *floor* layer, under everything
   that walks around, or a player standing against a wall gets a stripe of
   masonry painted across their feet. */
/* The shadow a wall throws onto the floor is the same 32px strip every time,
   so it is painted once and blitted. Building a gradient per tile meant a few
   hundred gradient objects for every chunk baked, which is most of the reason
   a new region used to cost a frame. */
let skirtCv = null;
function skirtStrip() {
  if (skirtCv) return skirtCv;
  const G = 32;
  skirtCv = document.createElement('canvas');
  skirtCv.width = G; skirtCv.height = Math.round(G * 0.9);
  const g = skirtCv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, skirtCv.height);
  gr.addColorStop(0, 'rgba(0,0,0,.55)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, G, skirtCv.height);
  return skirtCv;
}

function drawWallSkirt(ctx, A, ox, oy, size) {
  const G = 32;
  const R = wallTileRange(ox, oy, size);
  const atlas = useAtlas();
  for (let ty = R.y0; ty < R.y1; ty++) {
    for (let tx = R.x0; tx < R.x1; tx++) {
      if (!solidAt(tx, ty)) continue;
      if (solidAt(tx, ty + 1)) continue;        // only the bottom of a face
      const x = tx * G, y = (ty + 1) * G;
      if (atlas) {
        Atlas.draw(ctx, 'edge_down', x, y, 2);
        Atlas.draw(ctx, 'edge_down', x + G / 2, y, 2);
      }
      ctx.drawImage(skirtStrip(), x, y);
    }
  }
}

function drawLampFixtures(ctx, A, B, vx0, vy0, vx1, vy1) {
  for (const L of A.lamps) {
    // a floor has a couple of hundred lamps; only the visible ones matter
    if (vx1 !== undefined && (L.x < vx0 - 60 || L.x > vx1 + 60 || L.y < vy0 - 60 || L.y > vy1 + 60)) continue;
    const flick = .82 + .18 * Math.sin(S.t * 7 + L.x * .3);
    ctx.save();
    ctx.translate(L.x, L.y);
    ctx.fillStyle = '#0f1319';
    ctx.fillRect(-15, L.dir > 0 ? -6 : -6, 30, 12);
    const c = B.lamp;
    ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${.75 * flick})`;
    ctx.fillRect(-12, L.dir > 0 ? 0 : -4, 24, 4);
    ctx.shadowColor = `rgba(${c[0]},${c[1]},${c[2]},.9)`;
    ctx.shadowBlur = 16;
    ctx.fillRect(-12, L.dir > 0 ? 0 : -4, 24, 4);
    ctx.restore();
  }
}

// The cones are static, so they are painted straight into the floor bake.
// A full-surface additive blit every frame cost more than it was worth.
function paintLampCones(g, A, B, ox, oy) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (const L of A.lamps) {
    if (ox !== undefined && (L.x < ox - 420 || L.x > ox + CHUNK + 420 ||
      L.y < oy - 520 || L.y > oy + CHUNK + 520)) continue;
    const len = 300 * L.s, top = 15, bot = 130 * L.s;
    const col = B.lamp;
    const grad = g.createLinearGradient(L.x, L.y, L.x, L.y + len * L.dir);
    grad.addColorStop(0, `rgba(${col[0]},${col[1]},${col[2]},.085)`);
    grad.addColorStop(.45, `rgba(${col[0]},${col[1]},${col[2]},.026)`);
    grad.addColorStop(1, `rgba(${col[0]},${col[1]},${col[2]},0)`);
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(L.x - top, L.y); g.lineTo(L.x + top, L.y);
    g.lineTo(L.x + bot, L.y + len * L.dir); g.lineTo(L.x - bot, L.y + len * L.dir);
    g.closePath(); g.fill();
  }
  g.restore();
}

/* ------------------------------------------------------------- doors
   A door is a real piece of the world now: open, it is a gap you walk through;
   shut, it is a barred slab and the reason you cannot leave until the room is
   empty. The shut state has to read instantly and from a distance, because it
   is the game telling you a fight has started. */
function drawWorldDoors(A, vx0, vy0, vx1, vy1) {
  if (!A.doors || !S.snap) return;
  const shut = S.snap.dr || [];
  const T = A.T || 32;
  for (const d of A.doors) {
    if (d.x < vx0 - 80 || d.x > vx1 + 80 || d.y < vy0 - 80 || d.y > vy1 + 80) continue;
    const isShut = !!shut[d.i];
    const span = Math.max(1, d.span || 1) * T;
    const w = d.vert ? T : span;
    const h = d.vert ? span : T;
    const x = d.x + T / 2 - w / 2;
    const y = d.y + T / 2 - h / 2;

    if (!isShut) {
      // an open doorway: just a threshold marking, so the map reads at a glance
      ctx.strokeStyle = 'rgba(230,180,80,.20)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      if (d.vert) { ctx.moveTo(d.x + T / 2, y); ctx.lineTo(d.x + T / 2, y + h); }
      else { ctx.moveTo(x, d.y + T / 2); ctx.lineTo(x + w, d.y + T / 2); }
      ctx.stroke();
      ctx.setLineDash([]);
      continue;
    }

    const pulse = .55 + .25 * Math.sin(S.t * 4 + d.i);
    ctx.fillStyle = '#1a1410';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#3a2a1c';
    ctx.fillRect(x + 3, y + 3, w - 6, h - 6);
    // bars across the short axis
    ctx.strokeStyle = `rgba(226,72,63,${pulse})`;
    ctx.lineWidth = 4;
    const n = Math.max(2, Math.round((d.vert ? h : w) / 26));
    ctx.beginPath();
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (d.vert) { ctx.moveTo(x + 2, y + h * t); ctx.lineTo(x + w - 2, y + h * t); }
      else { ctx.moveTo(x + w * t, y + 2); ctx.lineTo(x + w * t, y + h - 2); }
    }
    ctx.stroke();
    ctx.strokeStyle = `rgba(255,110,90,${pulse})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  }
}

function drawMotes(camX, camY) {
  if (!motes.length) return;
  const bx = Math.floor(camX / MOTE_SPAN) * MOTE_SPAN;
  const by = Math.floor(camY / MOTE_SPAN) * MOTE_SPAN;
  ctx.save();
  ctx.translate(bx, by);
  ctx.fillStyle = biome().mote;
  for (let b = 0; b < 3; b++) {
    ctx.globalAlpha = .10 + b * .07;
    ctx.beginPath();
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      const lvl = ((Math.sin(S.t * 1.6 + m.ph) + 1) * 1.49) | 0;
      if (lvl !== b) continue;
      ctx.moveTo(m.x + m.r, m.y);
      ctx.arc(m.x, m.y, m.r, 0, TAU);
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawZone(z) {
  const x = z[0], y = z[1], r = z[2], kind = z[3], t = z[4];
  ctx.save();
  if (kind === 'beam') {
    // SIGHT's ultimate: a lance that sweeps outward from where it was cast
    const ang = z[5], len = z[6];
    const a = clamp(t / 0.85, 0, 1);
    ctx.translate(x, y);
    ctx.rotate(ang);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, `rgba(139,123,240,0)`);
    g.addColorStop(.25, `rgba(139,123,240,${.35 * a})`);
    g.addColorStop(1, `rgba(190,180,255,${.65 * a})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, -r, len, r * 2);
    ctx.fillStyle = `rgba(240,238,255,${.85 * a})`;
    ctx.fillRect(0, -3, len, 6);
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath(); ctx.arc(len, 0, r * .55, 0, TAU); ctx.fill();
    ctx.restore();
    return;
  }
  if (kind === 'fire') {
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    const f = 0.5 + 0.5 * Math.sin(S.t * 9 + x * 0.05);
    g.addColorStop(0, `rgba(255,150,60,${.42 + f * .18})`);
    g.addColorStop(1, 'rgba(255,90,30,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  } else if (kind === 'heal') {
    ctx.strokeStyle = `rgba(63,214,168,${clamp(t, 0, 1) * .7})`;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x, y, Math.max(1, r * clamp(1.1 - t, 0.05, 1.1)), 0, TAU); ctx.stroke();
  } else if (kind === 'recon') {
    ctx.strokeStyle = `rgba(139,123,240,${clamp(t, 0, 1) * .8})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, Math.max(1, r * clamp(1.1 - t, 0.05, 1.1)), 0, TAU); ctx.stroke();
  } else if (kind === 'fury') {
    ctx.fillStyle = `rgba(139,123,240,${clamp(t * 1.6, 0, .7)})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  } else if (kind === 'mark') {
    // VERITY telegraph — fills up, then it lands
    const p = clamp(1 - t / 1.15, 0, 1);
    ctx.strokeStyle = 'rgba(255,217,59,.85)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    ctx.fillStyle = `rgba(255,217,59,${.12 + p * .3})`;
    ctx.beginPath(); ctx.arc(x, y, Math.max(0.5, r * p), 0, TAU); ctx.fill();
  }
  ctx.restore();
}

function drawPickup(type, x, y, wep) {
  const bob = Math.sin(S.t * 3 + x * .03) * 3;
  ctx.save(); ctx.translate(x, y + bob);
  if (type === 'heal' && useAtlas()) {
    ctx.imageSmoothingEnabled = false;
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
    g.addColorStop(0, 'rgba(226,72,63,.35)'); g.addColorStop(1, 'rgba(226,72,63,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.fill();
    Atlas.drawSprite(ctx, 'flask_big_red', 0, 0, 34, false, 0.5);
    ctx.restore();
    return;
  }
  // Rarity is carried by the glow colour, so a legendary on the floor is
  // visible from across the room without reading its label.
  const DROP_ART = {
    heal:     { c: '#3fd6a8', prop: 'potion_red',  label: '' },
    shield:   { c: '#5aa9ff', prop: 'potion_blue', label: '' },
    credit:   { c: '#e6b450', prop: 'coin',        label: '' },
    key:      { c: '#5aa9ff', prop: 'key',         label: 'VAULT KEY' },
    token:    { c: '#e6b450', prop: 'ingot',       label: 'FORGE TOKEN' },
    protocol: { c: '#a44fd0', prop: 'chest_shut',  label: 'PROTOCOL' },
    shard:    { c: '#a44fd0', prop: 'goblet',      label: '' },
    weapon:   { c: '#e6b450', prop: 'sword',       label: '' },
  };
  const art = DROP_ART[type];
  if (art) {
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 28);
    g.addColorStop(0, art.c + '66'); g.addColorStop(1, art.c + '00');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 28, 0, TAU); ctx.fill();
    // a weapon on the floor shows the weapon, not a generic box
    let drew = false;
    if (type === 'weapon' && Weapons.has(wep)) {
      drew = Weapons.drawIcon(ctx, wep, 0, 0, 42, -0.5);
    }
    if (!drew) {
      ctx.imageSmoothingEnabled = false;
      drew = Props.draw(ctx, art.prop, 0, 0, 2);
      ctx.imageSmoothingEnabled = true;
    }
    if (!drew) {
      ctx.fillStyle = art.c;
      ctx.beginPath(); ctx.arc(0, 0, 9, 0, TAU); ctx.fill();
    }
    let label = art.label;
    if (type === 'weapon') label = ((S.catalog.weapons[wep] || { name: '' }).name || '').toUpperCase();
    if (type === 'shard') label = ((S.catalog.stats[wep] || { short: 'STAT' }).short) + ' +1';
    if (label) {
      ctx.font = '700 9px "Space Grotesk"'; ctx.textAlign = 'center';
      ctx.fillStyle = '#000'; ctx.fillText(label, 0, 27);
      ctx.fillStyle = art.c; ctx.fillText(label, 0, 26);
    }
  } else {
    ctx.fillStyle = '#e6b450';
    ctx.beginPath(); ctx.arc(0, 0, 7, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/* A door's colour and icon are the whole contract. You should be able to pick
   one without reading a word — the label underneath is a confirmation, not the
   information. Colours come from the server's room table so the two can never
   drift apart. */
const PORTAL_FALLBACK = { c: '#3fd6a8', label: 'EXIT', icon: 'door' };
function portalInfo(kind) {
  const r = S.catalog && S.catalog.rooms && S.catalog.rooms[kind];
  if (!r) return PORTAL_FALLBACK;
  return { c: r.color, label: r.name.toUpperCase(), icon: r.icon, blurb: r.blurb };
}

// Room icons, drawn as paths so they stay crisp at any zoom and never need a
// sprite sheet lookup mid-frame.
function drawRoomIcon(g, icon, s) {
  g.lineWidth = 2 / s;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  switch (icon) {
    case 'swords':
      g.beginPath(); g.moveTo(-7, 7); g.lineTo(6, -7); g.moveTo(7, 7); g.lineTo(-6, -7); g.stroke();
      break;
    case 'skull':
      g.beginPath(); g.arc(0, -2, 6.5, Math.PI, 0); g.lineTo(6.5, 3); g.lineTo(-6.5, 3); g.closePath(); g.stroke();
      g.beginPath(); g.arc(-3, -1, 1.6, 0, TAU); g.arc(3, -1, 1.6, 0, TAU); g.fill();
      g.beginPath(); g.moveTo(-4, 3); g.lineTo(-4, 7); g.moveTo(0, 3); g.lineTo(0, 7); g.moveTo(4, 3); g.lineTo(4, 7); g.stroke();
      break;
    case 'chest':
      g.beginPath(); g.rect(-8, -2, 16, 9); g.stroke();
      g.beginPath(); g.arc(0, -2, 8, Math.PI, 0); g.stroke();
      g.beginPath(); g.rect(-1.6, 0, 3.2, 4); g.fill();
      break;
    case 'coin':
      g.beginPath(); g.arc(0, 0, 7, 0, TAU); g.stroke();
      g.beginPath(); g.moveTo(0, -4); g.lineTo(0, 4); g.moveTo(-2.5, -1.5); g.lineTo(2.5, 1.5); g.stroke();
      break;
    case 'anvil':
      g.beginPath(); g.moveTo(-8, -3); g.lineTo(8, -3); g.lineTo(5, 2); g.lineTo(2, 2); g.lineTo(2, 6); g.lineTo(-3, 6); g.lineTo(-3, 2); g.lineTo(-6, 2); g.closePath(); g.stroke();
      break;
    case 'horn':
      g.beginPath(); g.moveTo(-7, 6); g.quadraticCurveTo(-8, -5, -2, -6); g.moveTo(7, 6); g.quadraticCurveTo(8, -5, 2, -6); g.stroke();
      break;
    case 'flame':
      g.beginPath(); g.moveTo(0, -8); g.quadraticCurveTo(6, -2, 4, 3); g.quadraticCurveTo(3, 7, 0, 7);
      g.quadraticCurveTo(-3, 7, -4, 3); g.quadraticCurveTo(-6, -2, 0, -8); g.stroke();
      break;
    case 'flag':
      g.beginPath(); g.moveTo(-4, 8); g.lineTo(-4, -8); g.lineTo(7, -4); g.lineTo(-4, 0); g.stroke();
      break;
    case 'web':
      g.beginPath();
      for (let i = 0; i < 5; i++) { const a = -Math.PI + i * (Math.PI / 4); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 8, Math.sin(a) * 8); }
      g.stroke();
      g.beginPath(); g.arc(0, 0, 4, Math.PI, TAU); g.stroke();
      g.beginPath(); g.arc(0, 0, 7.5, Math.PI, TAU); g.stroke();
      break;
    case 'key':
      g.beginPath(); g.arc(-4, 0, 3.4, 0, TAU); g.stroke();
      g.beginPath(); g.moveTo(-1, 0); g.lineTo(8, 0); g.moveTo(5, 0); g.lineTo(5, 4); g.moveTo(8, 0); g.lineTo(8, 3.5); g.stroke();
      break;
    case 'eye':
      g.beginPath(); g.moveTo(-9, 0); g.quadraticCurveTo(0, -7, 9, 0); g.quadraticCurveTo(0, 7, -9, 0); g.stroke();
      g.beginPath(); g.arc(0, 0, 2.6, 0, TAU); g.fill();
      break;
    default:
      g.beginPath(); g.rect(-6, -7, 12, 14); g.stroke();
  }
}

function drawPortal(x, y, kind) {
  const info = portalInfo(kind);
  const pulse = .5 + .5 * Math.sin(S.t * 3 + x * .01);
  ctx.save(); ctx.translate(x, y);
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 62);
  g.addColorStop(0, info.c + 'aa'); g.addColorStop(1, info.c + '00');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 62, 0, TAU); ctx.fill();
  ctx.strokeStyle = info.c; ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]); ctx.lineDashOffset = -S.t * 30;
  ctx.beginPath(); ctx.arc(0, 0, 42 + pulse * 3, 0, TAU); ctx.stroke();
  ctx.setLineDash([]);

  // the icon sits in the mouth of the door, above the label
  ctx.save();
  ctx.translate(0, 4);
  ctx.scale(1.5, 1.5);
  ctx.strokeStyle = info.c;
  ctx.fillStyle = info.c;
  ctx.shadowColor = info.c; ctx.shadowBlur = 10;
  drawRoomIcon(ctx, info.icon, 1.5);
  ctx.restore();

  ctx.font = '700 12px "Space Grotesk"'; ctx.textAlign = 'center';
  ctx.fillStyle = '#000'; ctx.fillText(info.label, 0, -56);
  ctx.fillStyle = info.c; ctx.fillText(info.label, 0, -57);
  ctx.restore();
}

/* The furniture that tells you what room you walked into. It is placed by the
   server so every client sees the same anvil in the same spot, and every piece
   falls back to a plain marker if the sprite sheet is missing — the room type
   still has to read without art. */
const ANIMATED_PROPS = { torch: 1, brazier: 1, candlelit: 1 };
function drawDressing(A, vx0, vy0, vx1, vy1) {
  if (!A.dressing || !A.dressing.length) return;
  ctx.imageSmoothingEnabled = false;
  for (const d of A.dressing) {
    // a floor carries a couple of hundred props; only the ones on screen cost
    if (vx1 !== undefined && (d.x < vx0 - 90 || d.x > vx1 + 90 || d.y < vy0 - 120 || d.y > vy1 + 90)) continue;
    // a soft contact shadow so nothing looks like a sticker on the floor
    ctx.fillStyle = 'rgba(0,0,0,.34)';
    ctx.beginPath();
    ctx.ellipse(d.x, d.y + 8 * d.s, 8 * d.s, 3.4 * d.s, 0, 0, TAU);
    ctx.fill();
    let drew;
    if (ANIMATED_PROPS[d.k]) drew = Props.drawAnim(ctx, d.k, d.x, d.y, d.s, S.t + d.x * 0.01);
    else drew = Props.draw(ctx, d.k, d.x, d.y, d.s);
    if (!drew) {
      // no sheet: a small plate so the room still has a focal point
      ctx.strokeStyle = 'rgba(230,180,80,.5)';
      ctx.lineWidth = 2;
      ctx.strokeRect(d.x - 8 * d.s, d.y - 8 * d.s, 16 * d.s, 16 * d.s);
    }
  }
  ctx.imageSmoothingEnabled = true;
}

// The two sigils in a Curse room: what it costs and what it gives, on the
// floor, so the decision is made by looking rather than by guessing.
function drawCurseSigils() {
  if (!S.snap || !S.snap.cu) return;
  for (const [x, y, id, name, cost, gain] of S.snap.cu) {
    const pulse = .5 + .5 * Math.sin(S.t * 2.4 + x * .01);
    ctx.save(); ctx.translate(x, y);
    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 70);
    g.addColorStop(0, 'rgba(164,79,208,.55)'); g.addColorStop(1, 'rgba(164,79,208,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 70, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#a44fd0'; ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 8]); ctx.lineDashOffset = S.t * 20;
    ctx.beginPath(); ctx.arc(0, 0, 44 + pulse * 3, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    ctx.font = '700 13px "Space Grotesk"';
    ctx.fillStyle = '#000'; ctx.fillText(name.toUpperCase(), 0, -59);
    ctx.fillStyle = '#d99bf0'; ctx.fillText(name.toUpperCase(), 0, -60);
    ctx.font = '600 11px "Space Grotesk"';
    ctx.fillStyle = '#ff8a8a'; ctx.fillText(cost, 0, 62);
    ctx.fillStyle = '#8ef0c0'; ctx.fillText(gain, 0, 76);
    ctx.font = '700 10px "JetBrains Mono"';
    ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fillText('E', 0, 5);
    ctx.restore();
  }
}

/* A stall. The plate is sized to its own label rather than a fixed width —
   "Plate Carrier" and "Temper" are very different lengths and a card that
   clips its own name is worse than no name at all. */
function drawShopItem(s) {
  const [i, x, y, kind, name, cost, sold, blurb] = s;
  const label = sold ? 'SOLD' : name.toUpperCase();
  ctx.save(); ctx.translate(x, y);
  ctx.textAlign = 'center';
  ctx.font = '700 11px "Space Grotesk", sans-serif';
  const halfW = Math.max(38, ctx.measureText(label).width / 2 + 12);

  ctx.fillStyle = 'rgba(0,0,0,.5)';
  ctx.beginPath(); ctx.ellipse(0, 18, halfW * 0.9, 15, 0, 0, TAU); ctx.fill();
  const c = sold ? '#3a4457' : (kind === 'affix' || kind === 'temper') ? '#ff8a5c' : '#e6b450';
  ctx.strokeStyle = c; ctx.lineWidth = 2;
  ctx.fillStyle = sold ? 'rgba(30,34,44,.7)' : 'rgba(60,48,20,.62)';
  ctx.beginPath(); ctx.roundRect(-halfW, -38, halfW * 2, 58, 8); ctx.fill(); ctx.stroke();

  // a weapon stall shows the weapon
  if (!sold && kind === 'weapon') {
    const wid = s[8] || null;
    if (wid && Weapons.has(wid)) Weapons.drawIcon(ctx, wid, 0, 6, Math.min(halfW * 1.5, 62), -0.35);
  }

  ctx.font = '700 11px "Space Grotesk", sans-serif';
  ctx.fillStyle = sold ? '#5b6479' : '#ffd484';
  ctx.fillText(label, 0, -20);
  if (!sold) {
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillStyle = c;
    ctx.fillText(cost > 0 ? cost + ' cr' : 'token', 0, 13);
  }
  ctx.restore();
}

// Bullets are drawn as tracers — a bright head with a streak trailing behind
// it, oriented along travel — rather than round glows floating in place. The
// sprite is baked once per kind and blitted with a rotation, so it stays cheap.
const bulletCache = new Map();

function tracerSprite(kind, r, team) {
  const key = kind + '|' + r + '|' + team;
  let c = bulletCache.get(key);
  if (c) return c;

  // head colour, trail colour, length in px, half-thickness
  let core, glow, len, th, round = false;
  if (kind === 3) { core = '#ffffff'; glow = '#6fb6ff'; len = 58; th = Math.max(2.5, r * 0.85); }
  else if (kind === 2) { core = '#fff6c0'; glow = '#ffd93b'; len = 26; th = Math.max(4, r * 0.95); round = true; }
  else if (team === 1) { core = '#ffe8e2'; glow = '#ff7a68'; len = 26; th = Math.max(2, r * 0.8); }
  else { core = '#ffffff'; glow = '#ffcf6a'; len = 42; th = Math.max(2, r * 0.7); }

  const pad = th * 3;
  const w = Math.ceil(len + pad * 2), h = Math.ceil(th * 6);
  c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const cy = h / 2;
  const headX = w - pad;
  const tailX = headX - len;

  // soft outer glow along the streak
  const gg = g.createLinearGradient(tailX, 0, headX, 0);
  gg.addColorStop(0, glow + '00');
  gg.addColorStop(0.65, glow + '55');
  gg.addColorStop(1, glow + 'cc');
  g.strokeStyle = gg;
  g.lineWidth = th * 3.2;
  g.lineCap = 'round';
  g.beginPath(); g.moveTo(tailX, cy); g.lineTo(headX, cy); g.stroke();

  // the streak itself, fading out behind
  const lg = g.createLinearGradient(tailX, 0, headX, 0);
  lg.addColorStop(0, glow + '00');
  lg.addColorStop(0.5, glow + 'aa');
  lg.addColorStop(1, core);
  g.strokeStyle = lg;
  g.lineWidth = th * 1.5;
  g.beginPath(); g.moveTo(tailX, cy); g.lineTo(headX, cy); g.stroke();

  // hot head
  const hg = g.createRadialGradient(headX, cy, 0, headX, cy, th * 2.4);
  hg.addColorStop(0, '#ffffff');
  hg.addColorStop(0.4, core);
  hg.addColorStop(1, glow + '00');
  g.fillStyle = hg;
  g.beginPath(); g.arc(headX, cy, th * 2.4, 0, TAU); g.fill();

  if (round) {
    // boss orbs stay legible as objects you dodge, with a short comet tail
    g.fillStyle = core;
    g.beginPath(); g.arc(headX, cy, th, 0, TAU); g.fill();
  }

  c._headX = headX; c._cy = cy;
  bulletCache.set(key, c);
  return c;
}

function drawBullet(b) {
  const c = tracerSprite(b.kind, b.r, b.team);
  // a round that has only just left the barrel should not show a full streak
  const grow = b.age < 0.05 ? Math.max(0.25, b.age / 0.05) : 1;
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.ang);
  if (grow < 1) ctx.scale(grow, 1);
  ctx.drawImage(c, -c._headX, -c._cy);
  ctx.restore();
}

// ------------------------------------------------------------- enemy art
const ENEMY_ART = {
  grunt: { c: '#c05a5a', r: 15 }, rusher: { c: '#e0703c', r: 13 },
  spitter: { c: '#9c5ac0', r: 18 }, drone: { c: '#4fa3c7', r: 12 },
  brute: { c: '#b8863c', r: 26 }, grin: { c: '#ffd93b', r: 15 },
  wisp: { c: '#6fd6ff', r: 12 }, cultist: { c: '#a44fd0', r: 17 },
  revenant: { c: '#d0c8b0', r: 20 },
};

function drawEnemy(e) {
  const art = ENEMY_ART[e.type] || ENEMY_ART.grunt;
  const R = art.r * (e.elite ? 1.5 : 1);
  ctx.save();
  ctx.translate(e.rx, e.ry);

  if (e.spawn > 0) {   // spawn-in telegraph
    const p = 1 - e.spawn / 0.55;
    ctx.globalAlpha = p;
    ctx.strokeStyle = art.c; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, Math.max(1, R + 26 * (1 - p)), 0, TAU); ctx.stroke();
  }

  ctx.fillStyle = 'rgba(0,0,0,.42)';
  ctx.beginPath(); ctx.ellipse(2, R * .45, R * .95, R * .5, 0, 0, TAU); ctx.fill();

  if (e.mark) {  // SIGHT's recon marks
    ctx.strokeStyle = 'rgba(139,123,240,.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, R + 7, 0, TAU); ctx.stroke();
  }

  const flash = e.flash > 0;

  /* The telegraphs. These are the whole reason enemies are allowed to hit as
     hard as they do now: an aim line you can step out of, and a wind-up glow
     before a charge. Every death should be traceable to a tell you ignored. */
  if (e.aim > 0) {
    const t = clamp(1 - e.aim / 0.8, 0, 1);
    ctx.save();
    ctx.rotate(e.ang);
    ctx.strokeStyle = `rgba(255,90,70,${0.25 + 0.5 * t})`;
    ctx.lineWidth = 1.5 + 2 * t;
    ctx.setLineDash([12, 9]);
    ctx.lineDashOffset = -S.t * 60;
    ctx.beginPath(); ctx.moveTo(R + 4, 0); ctx.lineTo(560, 0); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    ctx.strokeStyle = `rgba(255,90,70,${0.4 + 0.4 * t})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, R + 8 + (1 - t) * 8, 0, TAU); ctx.stroke();
  }
  if (e.tell > 0) {
    const t = clamp(1 - e.tell / 0.6, 0, 1);
    ctx.fillStyle = `rgba(255,140,60,${0.18 + 0.22 * t})`;
    ctx.beginPath(); ctx.arc(0, 0, R + 16 * (1 - t) + 6, 0, TAU); ctx.fill();
    ctx.strokeStyle = `rgba(255,170,90,${0.5 + 0.4 * t})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, R + 10, 0, TAU); ctx.stroke();
  }
  if (e.stun > 0) {
    ctx.strokeStyle = `rgba(255,217,59,${0.4 + 0.3 * Math.sin(S.t * 16)})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const a = S.t * 5 + (i / 3) * TAU;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * (R + 12), Math.sin(a) * (R + 12) - 8, 2.5, 0, TAU);
      ctx.stroke();
    }
  }

  // an elite wears a crown and a ring so it is obvious which one the room was
  // named after, from anywhere on screen
  if (e.elite) {
    ctx.strokeStyle = `rgba(226,72,63,${.45 + .25 * Math.sin(S.t * 3)})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, R + 12, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#e2483f';
    ctx.beginPath();
    const cy = -R - 22, cw = R * 0.8;
    ctx.moveTo(-cw, cy + 8); ctx.lineTo(-cw * .55, cy - 2); ctx.lineTo(0, cy + 5);
    ctx.lineTo(cw * .55, cy - 2); ctx.lineTo(cw, cy + 8);
    ctx.closePath(); ctx.fill();
  }

  // ---- Pixel Poem characters, for the archetypes the 0x72 set has no art for
  const pp = window.ENEMY_SPRITE && ENEMY_SPRITE[e.type] && ENEMY_SPRITE[e.type].pp;
  if (pp && Props.hasChar(pp)) {
    const spec = ENEMY_SPRITE[e.type];
    const h = spec.h * (e.elite ? 1.5 : 1);
    ctx.imageSmoothingEnabled = false;
    Props.drawChar(ctx, pp, 0, h * (0.5 - spec.foot), h, e.flip, S.t + e.eid * 0.2);
    if (flash) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, e.flash) * 0.8;
      Props.drawChar(ctx, pp, 0, h * (0.5 - spec.foot), h, e.flip, S.t + e.eid * 0.2);
      ctx.restore();
    }
    ctx.imageSmoothingEnabled = true;
    if (e.hp < e.mhp) {
      const bw = R * 2.1;
      ctx.fillStyle = 'rgba(0,0,0,.65)';
      ctx.fillRect(-bw / 2, -h * spec.foot - 8, bw, 4);
      ctx.fillStyle = e.elite ? '#e2483f' : '#e2483f';
      ctx.fillRect(-bw / 2, -h * spec.foot - 8, bw * (e.hp / e.mhp), 4);
    }
    ctx.restore();
    return;
  }

  // ---- real sprite path
  const spec = window.ENEMY_SPRITE && ENEMY_SPRITE[e.type];
  if (useAtlas() && spec && spec.set) {
    ctx.imageSmoothingEnabled = false;
    const name = Atlas.frame(spec.set, e.moving, S.t + e.eid * 0.13, spec.anim);
    const drew = Atlas.drawSprite(ctx, name, 0, 0, spec.h, e.flip, spec.foot);
    if (drew && flash) {
      // ctx.filter is very slow; additive re-draw gives the same hit pop
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, e.flash) * 0.8;
      Atlas.drawSprite(ctx, name, 0, 0, spec.h, e.flip, spec.foot);
      ctx.restore();
    }
    if (drew) {
      if (e.hp < e.mhp) {
        const bw = R * 2.1;
        ctx.fillStyle = 'rgba(0,0,0,.65)';
        ctx.fillRect(-bw / 2, -spec.h * spec.foot - 8, bw, 4);
        ctx.fillStyle = '#e2483f';
        ctx.fillRect(-bw / 2, -spec.h * spec.foot - 8, bw * (e.hp / e.mhp), 4);
      }
      ctx.restore();
      return;
    }
  }

  ctx.rotate(e.rang);
  const body = flash ? '#ffffff' : art.c;

  if (e.type === 'rusher') {
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(R * 1.5, 0); ctx.lineTo(-R * .8, -R); ctx.lineTo(-R * .3, 0); ctx.lineTo(-R * .8, R);
    ctx.closePath(); ctx.fill();
  } else if (e.type === 'drone') {
    ctx.strokeStyle = body; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, R, S.t * 4, S.t * 4 + 4.4); ctx.stroke();
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(0, 0, R * .5, 0, TAU); ctx.fill();
  } else if (e.type === 'spitter') {
    ctx.fillStyle = body;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const rr = R * (i % 2 ? .78 : 1.06);
      ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill();
  } else if (e.type === 'brute') {
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.fillRect(-R * .2, -R, R * 1.2, R * 2);
  } else if (e.type === 'grin') {
    // a little VERITY
    const g = ctx.createRadialGradient(-R * .3, -R * .4, 2, 0, 0, R * 1.3);
    g.addColorStop(0, flash ? '#fff' : '#fff2a8'); g.addColorStop(1, flash ? '#fff' : '#e8b91d');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
    ctx.rotate(-e.rang);
    ctx.fillStyle = '#161008';
    ctx.beginPath(); ctx.arc(-R * .34, -R * .18, R * .17, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(R * .34, -R * .18, R * .17, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#161008'; ctx.lineWidth = R * .16; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, R * .05, R * .52, .35, Math.PI - .35); ctx.stroke();
    ctx.rotate(e.rang);
  } else {
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.fillRect(R * .2, -R * .45, R * .55, R * .9);
  }
  ctx.rotate(-e.rang);

  if (flash) {
    ctx.globalAlpha = e.flash * .6;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(0, 0, R + 3, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // health pip
  if (e.hp < e.mhp) {
    const w = R * 2;
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    ctx.fillRect(-w / 2, -R - 11, w, 4);
    ctx.fillStyle = '#e2483f';
    ctx.fillRect(-w / 2, -R - 11, w * (e.hp / e.mhp), 4);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- VERITY
function drawVerity(b, r) {
  const R = b.r;
  const vx = b.x - r.rx, vy = b.y - r.ry;
  const sp = Math.hypot(vx, vy);
  const moveAng = sp > 0.6 ? Math.atan2(vy, vx) : r.rang;
  // only deform while it is actually hurling itself somewhere — interpolation
  // lag alone should never turn it into an egg
  const stretch = (b.st === 'charge' ? clamp(sp * 0.012, 0, 0.20) : 0) + b.sq * 0.13;

  ctx.save();
  ctx.translate(r.rx, r.ry);

  // ground shadow
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  ctx.beginPath(); ctx.ellipse(4, R * .62, R * .95, R * .42, 0, 0, TAU); ctx.fill();

  // charge streaks
  if (b.st === 'charge') {
    ctx.save();
    ctx.rotate(moveAng);
    for (let i = 0; i < 7; i++) {
      const o = (i - 3) * R * 0.26;
      ctx.strokeStyle = `rgba(255,217,59,${0.06 + Math.random() * 0.14})`;
      ctx.lineWidth = 3 + Math.random() * 4;
      ctx.beginPath();
      ctx.moveTo(-R * 0.9, o);
      ctx.lineTo(-R * (1.7 + Math.random() * 1.6), o);
      ctx.stroke();
    }
    ctx.restore();
  }

  // outer glow, hotter as it gets angrier
  const glow = ctx.createRadialGradient(0, 0, R * .7, 0, 0, R * (1.75 + b.ph * .1));
  glow.addColorStop(0, `rgba(255,217,59,${.22 + b.ph * .06})`);
  glow.addColorStop(1, 'rgba(255,180,20,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, R * (1.75 + b.ph * .1), 0, TAU); ctx.fill();

  // squash & stretch along movement
  ctx.save();
  ctx.rotate(moveAng);
  ctx.scale(1 + stretch, 1 - stretch * 0.75);
  ctx.rotate(-moveAng);

  // body
  const bg = ctx.createRadialGradient(-R * .32, -R * .38, R * .1, 0, 0, R * 1.15);
  if (b.fl > 0) { bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, '#fff6c0'); }
  else {
    bg.addColorStop(0, '#fff6b0');
    bg.addColorStop(.55, b.ph === 3 ? '#ffcf22' : '#ffd93b');
    bg.addColorStop(1, b.ph === 3 ? '#d98b12' : '#dfa81a');
  }
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();

  // rim light
  ctx.strokeStyle = 'rgba(255,255,255,.35)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, R - 2, Math.PI * 1.05, Math.PI * 1.75); ctx.stroke();

  // invulnerable shimmer between phases
  if (b.iv) {
    ctx.strokeStyle = `rgba(255,255,255,${.3 + .25 * Math.sin(S.t * 14)})`;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, R + 9, 0, TAU); ctx.stroke();
  }

  // ---- the face. Eyes track the target, mouth escalates with the phase.
  const look = r.rang;
  const eyeOff = R * 0.10;
  const ex = Math.cos(look) * eyeOff, ey = Math.sin(look) * eyeOff;
  const eyeY = -R * 0.20;
  const eyeDX = R * 0.36;
  const ink = '#1b1305';

  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';

  const squint = b.st === 'telegraph' || b.st === 'charge';
  const blink = b.bl;

  for (const s of [-1, 1]) {
    const cx = s * eyeDX + ex, cy = eyeY + ey;
    if (blink) {
      ctx.lineWidth = R * .09;
      ctx.beginPath(); ctx.moveTo(cx - R * .15, cy); ctx.lineTo(cx + R * .15, cy); ctx.stroke();
    } else if (b.ph === 3) {
      // manic: crescent eyes
      ctx.lineWidth = R * .1;
      ctx.beginPath(); ctx.arc(cx, cy + R * .06, R * .16, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    } else if (squint) {
      ctx.lineWidth = R * .1;
      ctx.beginPath();
      ctx.moveTo(cx - R * .16, cy - R * .05);
      ctx.lineTo(cx + R * .16, cy + R * .04);
      ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(cx, cy, R * .135, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.beginPath(); ctx.arc(cx - R * .05, cy - R * .05, R * .045, 0, TAU); ctx.fill();
      ctx.fillStyle = ink;
    }
  }

  // mouth
  const mY = R * 0.14 + ey * 0.5;
  if (b.ph === 1) {
    ctx.lineWidth = R * .11;
    ctx.beginPath();
    ctx.arc(ex * .6, mY, R * .5, 0.32, Math.PI - 0.32);
    ctx.stroke();
  } else if (b.ph === 2) {
    // open grin
    ctx.beginPath();
    ctx.arc(ex * .6, mY, R * .52, 0.18, Math.PI - 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ff8fa0';
    ctx.beginPath();
    ctx.ellipse(ex * .6, mY + R * .34, R * .22, R * .12, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = ink;
  } else {
    // jagged manic grin
    const w = R * .62, y0 = mY - R * .04, y1 = mY + R * .42;
    ctx.beginPath();
    ctx.moveTo(ex * .6 - w, y0);
    ctx.quadraticCurveTo(ex * .6, y1 + R * .16, ex * .6 + w, y0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    const teeth = 7;
    for (let i = 0; i < teeth; i++) {
      const t0 = ex * .6 - w + (i / teeth) * w * 2;
      const t1 = ex * .6 - w + ((i + 1) / teeth) * w * 2;
      ctx.beginPath();
      ctx.moveTo(t0, y0 + R * .02);
      ctx.lineTo(t1, y0 + R * .02);
      ctx.lineTo((t0 + t1) / 2, y0 + R * .2);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = ink;
  }

  ctx.restore();  // undo squash

  // telegraph wind-up ring
  if (b.st === 'telegraph') {
    ctx.strokeStyle = `rgba(255,80,60,${.5 + .3 * Math.sin(S.t * 18)})`;
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 9]); ctx.lineDashOffset = -S.t * 40;
    ctx.beginPath(); ctx.arc(0, 0, R + 22, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    // aim line at whoever it picked
    ctx.strokeStyle = 'rgba(255,80,60,.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(r.rang) * R, Math.sin(r.rang) * R);
    ctx.lineTo(Math.cos(r.rang) * 900, Math.sin(r.rang) * 900);
    ctx.stroke();
  }
  ctx.restore();
}

/* The swing, drawn in its three phases so a fight can be read rather than
   guessed at. Wind-up is a thin outline of where the arc is about to be —
   the telegraph. The active frames are a bright filled sweep. Recovery is a
   fading ghost of what just happened. Getting these visually distinct is what
   lets a player learn the timing instead of mashing. */
function drawSwing(e) {
  const W = S.catalog && S.catalog.weapons[e.w];
  if (!W || W.kind !== 'melee') return;
  const reach = W.reach + 17;
  const half = W.arc / 2;
  const a0 = e.sa - half, a1 = e.sa + half;
  ctx.save();
  ctx.translate(e.rx, e.ry);

  if (e.sw === 1) {                       // wind-up: where it is going to land
    ctx.strokeStyle = 'rgba(255,255,255,.30)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, reach, a0, a1);
    ctx.closePath();
    ctx.stroke();
  } else if (e.sw === 2) {                // the arc is live
    const g = ctx.createRadialGradient(0, 0, 8, 0, 0, reach);
    g.addColorStop(0, 'rgba(255,255,255,.06)');
    g.addColorStop(0.72, 'rgba(220,236,255,.34)');
    g.addColorStop(1, 'rgba(255,255,255,.85)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, reach, a0, a1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, reach, a0, a1); ctx.stroke();
  } else {                                // recovery: the after-image
    ctx.strokeStyle = 'rgba(200,220,255,.22)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, reach * 0.94, a0, a1); ctx.stroke();
  }
  ctx.restore();
}

/* The parry, drawn in its three states. It shares the swing's visual grammar
   on purpose — a thin outline is a promise, a bright fill is the live frames,
   a fading ghost is the recovery — so a player who has learned to read one has
   already learned to read the other. The perfect window is unmistakably
   brighter than the late one, because that difference is the skill. */
function drawParry(e) {
  const R = 68 + 17;
  const half = 2.5 / 2;
  const a0 = e.pa - half, a1 = e.pa + half;
  ctx.save();
  ctx.translate(e.rx, e.ry);
  if (e.pp === 1) {
    const g = ctx.createRadialGradient(0, 0, 10, 0, 0, R);
    const c = e.pf ? '255,255,255' : '140,197,255';
    g.addColorStop(0, `rgba(${c},0.04)`);
    g.addColorStop(0.7, `rgba(${c},${e.pf ? 0.30 : 0.16})`);
    g.addColorStop(1, `rgba(${c},${e.pf ? 0.9 : 0.5})`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a0, a1); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = e.pf ? '#ffffff' : '#8ec5ff';
    ctx.lineWidth = e.pf ? 3.5 : 2;
    ctx.beginPath(); ctx.arc(0, 0, R, a0, a1); ctx.stroke();
  } else if (e.pp === 2) {
    ctx.strokeStyle = 'rgba(140,197,255,.18)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, R * 0.9, a0, a1); ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- agents
function drawAgent(e) {
  const info = S.players.get(e.id) || { name: '?' };
  const cls = S.catalog ? S.catalog.classes[e.cl] : null;
  const look = info.look || { body: cls ? cls.color : '#e6b450', trim: '#e6b450', emblem: 0 };
  const color = look.trim || (cls ? cls.color : '#e6b450');
  const R = 17;
  const isMe = e.id === S.id;

  // the swing arc goes down before the body so the blade reads as coming from
  // behind the character rather than being pasted over it
  if (e.sw) drawSwing(e);
  if (e.pp) drawParry(e);

  ctx.save();
  ctx.translate(e.rx, e.ry);

  ctx.fillStyle = 'rgba(0,0,0,.45)';
  ctx.beginPath(); ctx.ellipse(2, 6, R * .95, R * .5, 0, 0, TAU); ctx.fill();

  if (e.dn) {
    // downed: flattened, blinking, revive ring
    ctx.globalAlpha = .55 + .2 * Math.sin(S.t * 6);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(0, 4, R * 1.05, R * .55, 0, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    if (e.rv > 0) {
      ctx.strokeStyle = '#3fd6a8'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, R + 10, -Math.PI / 2, -Math.PI / 2 + TAU * e.rv); ctx.stroke();
    }
    ctx.fillStyle = '#ff6b60';
    ctx.font = '700 10px "Space Grotesk"'; ctx.textAlign = 'center';
    ctx.fillText(info.name, 0, R + 22);
    ctx.restore();
    return;
  }

  if (e.ult) {   // ultimate active aura
    const g = ctx.createRadialGradient(0, 0, R, 0, 0, R + 26);
    g.addColorStop(0, 'rgba(139,123,240,.5)'); g.addColorStop(1, 'rgba(139,123,240,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R + 26, 0, TAU); ctx.fill();
  }

  ctx.save();
  ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.clip();
  if (info.img && info.img.complete && info.img.naturalWidth) {
    ctx.drawImage(info.img, -R, -R, R * 2, R * 2);
  } else {
    const g = ctx.createLinearGradient(-R, -R, R, R);
    g.addColorStop(0, look.body); g.addColorStop(1, '#0d0f14');
    ctx.fillStyle = g; ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.font = '700 15px "Space Grotesk"'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((info.name || '?')[0].toUpperCase(), 0, 1);
    ctx.textBaseline = 'alphabetic';
  }
  // the emblem the player chose, painted inside the same clip as the photo so
  // it reads as part of the ball rather than a badge floating over it
  if (look.emblem) {
    ctx.globalAlpha = .85;
    ctx.fillStyle = look.trim;
    const k = look.emblem | 0;
    if (k === 1) ctx.fillRect(-R, -R * .16, R * 2, R * .32);
    else if (k === 5) { ctx.beginPath(); ctx.arc(0, 0, R * .3, 0, TAU); ctx.fill(); }
    else if (k === 6) ctx.fillRect(-R, 0, R * 2, R);
    else if (k === 4) { ctx.fillRect(-R * .12, -R * .7, R * .24, R * 1.4); ctx.fillRect(-R * .7, -R * .12, R * 1.4, R * .24); }
    else if (k === 3) { ctx.lineWidth = R * .16; ctx.strokeStyle = look.trim; ctx.beginPath(); ctx.arc(0, 0, R * .55, 0, TAU); ctx.stroke(); }
    else { ctx.beginPath(); ctx.moveTo(-R * .6, R * .3); ctx.lineTo(0, -R * .3); ctx.lineTo(R * .6, R * .3); ctx.lineTo(R * .6, R * .62); ctx.lineTo(0, 0); ctx.lineTo(-R * .6, R * .62); ctx.closePath(); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  const sg = ctx.createRadialGradient(-R * .4, -R * .5, 1, 0, 0, R * 1.5);
  sg.addColorStop(0, 'rgba(255,255,255,.22)');
  sg.addColorStop(.5, 'rgba(255,255,255,0)');
  sg.addColorStop(1, 'rgba(0,0,0,.45)');
  ctx.fillStyle = sg; ctx.fillRect(-R, -R, R * 2, R * 2);
  ctx.restore();

  if (e.fl > 0) {
    ctx.globalAlpha = e.fl * .7; ctx.fillStyle = '#ff6b60';
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.lineWidth = 2.5; ctx.strokeStyle = color;
  ctx.beginPath(); ctx.arc(0, 0, R + 1, 0, TAU); ctx.stroke();

  if (e.iv) {
    ctx.strokeStyle = `rgba(255,255,255,${.3 + .2 * Math.sin(S.t * 10)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, R + 6, 0, TAU); ctx.stroke();
  }

  // what you are holding, in the hand. A gun is a barrel; a blade is a blade,
  // and it is long enough to read its reach before you commit to a swing.
  const W = S.catalog ? S.catalog.weapons[e.w] : null;
  if (W && W.kind === 'melee') {
    // The blade swings with the arm: during a swing it rakes across the arc,
    // the rest of the time it rests off to the side. Drawing it at the aim
    // angle the whole time makes every character look like a turret.
    const len = clamp(W.reach * 0.62, 20, 62);
    let ang = e.rang;
    let rest = 0;
    if (e.sw === 1) rest = -W.arc * 0.55;                    // wound back
    else if (e.sw === 2) rest = W.arc * 0.35;                // mid-follow-through
    else if (e.sw === 3) rest = W.arc * 0.5;                 // recovery
    else rest = -0.5;                                        // idle, held low
    const flip = (e.ss || 0) % 2 === 1;                      // alternate the swing side
    ang += flip ? -rest : rest;
    if (!Weapons.drawHeld(ctx, W.id, Math.cos(ang) * (R - 3), Math.sin(ang) * (R - 3), ang, len, flip)) {
      ctx.save();
      ctx.rotate(ang);
      ctx.strokeStyle = '#cfd8e8';
      ctx.lineWidth = W.dmg > 55 ? 6 : W.reach > 140 ? 2.5 : 4;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(R - 2, 0); ctx.lineTo(R + len, 0); ctx.stroke();
      ctx.restore();
    }
  } else {
    ctx.save();
    ctx.rotate(e.rang);
    ctx.fillStyle = '#c9d2e2';
    ctx.fillRect(R - 3, -3, 16, 6);
    ctx.fillStyle = '#8e97ab';
    ctx.fillRect(R + 8, -2, 5, 4);
    ctx.restore();
  }

  // shield arc
  if (e.sh > 0) {
    ctx.strokeStyle = 'rgba(90,169,255,.85)'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, R + 6, -Math.PI * .8, -Math.PI * .8 + Math.PI * .6 * (e.sh / Math.max(1, e.msh)));
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.font = '500 11px "Space Grotesk"';
  ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillText(info.name, 0, R + 20);
  ctx.fillStyle = isMe ? '#fff' : 'rgba(232,236,244,.82)';
  ctx.fillText(info.name, 0, R + 19);

  ctx.restore();
}

/* ==================================================== INTERACTABLES
   Chests and the people standing next to them. Both use the same prompt, and
   the prompt only appears when you are close enough to actually press it —
   a hint you cannot act on is just noise on the floor. */
function drawSpots() {
  if (!S.snap || !S.snap.sp) return;
  const me = S.ents.get(S.id);
  for (const [i, type, x, y, used, locked, role] of S.snap.sp) {
    const near = me && d2w(me.rx, me.ry, x, y) < 78 * 78;
    ctx.save();
    ctx.translate(x, y);

    if (type === 'chest') {
      const col = used ? '#5b6479' : locked ? '#5aa9ff' : '#e6b450';
      if (!used) {
        const g = ctx.createRadialGradient(0, 0, 3, 0, 0, 40);
        g.addColorStop(0, col + '55'); g.addColorStop(1, col + '00');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 40, 0, TAU); ctx.fill();
      }
      ctx.imageSmoothingEnabled = false;
      if (!Props.draw(ctx, used ? 'chest_open' : locked ? 'chest_shut' : 'chest_gold', 0, 0, 2.6)) {
        ctx.strokeStyle = col; ctx.lineWidth = 2;
        ctx.strokeRect(-16, -12, 32, 24);
      }
      ctx.imageSmoothingEnabled = true;
      if (locked && !used) {
        ctx.strokeStyle = '#5aa9ff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, -26, 6, 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-4, -26); ctx.lineTo(4, -26); ctx.stroke();
      }
    } else {
      // an NPC: the Pixel Poem character art, with a talk marker over them
      ctx.fillStyle = 'rgba(0,0,0,.4)';
      ctx.beginPath(); ctx.ellipse(0, 16, 15, 6, 0, 0, TAU); ctx.fill();
      ctx.imageSmoothingEnabled = false;
      const sprite = { merchant: 'elder', smith: 'blade', oracle: 'pale_a',
        quartermaster: 'ranger', wanderer: 'scout' }[role] || 'scout';
      if (!Props.drawChar(ctx, sprite, 0, -6, 44, false, S.t + i)) {
        ctx.fillStyle = '#8ec5ff';
        ctx.beginPath(); ctx.arc(0, -6, 14, 0, TAU); ctx.fill();
      }
      ctx.imageSmoothingEnabled = true;
      const bob = Math.sin(S.t * 3 + i) * 2;
      ctx.fillStyle = '#e6b450';
      ctx.font = '700 15px "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(used ? '' : '!', 0, -34 + bob);
    }

    if (near && !(type === 'chest' && used)) {
      ctx.font = '700 11px "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      const label = type === 'chest' ? (locked ? 'E — unlock' : 'E — open') : 'E — talk';
      ctx.fillStyle = 'rgba(0,0,0,.75)';
      ctx.fillRect(-42, 22, 84, 17);
      ctx.fillStyle = '#e8ecf4';
      ctx.fillText(label, 0, 34);
    }
    ctx.restore();
  }
}
const d2w = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };

/* ========================================================= THE MINIMAP
   Soul Knight draws the whole floor from the first step: squares for rooms,
   rectangles for the halls, dark for unvisited, bright for where you are, an
   icon for anything special. Revealing the topology up front is what turns a
   floor into a routing decision instead of an exploration chore, and it is the
   single biggest reason that game feels frictionless. Copied deliberately. */
function drawMinimap() {
  const A = S.arena;
  if (!A || !A.rooms || !S.snap) return;
  const PAD = 14, MW = 210, MH = 150;
  const x0 = VW - MW - 16, y0 = 54;
  const sx = (MW - PAD * 2) / A.w, sy = (MH - PAD * 2) / A.h;
  const s = Math.min(sx, sy);
  const ox = x0 + PAD + ((MW - PAD * 2) - A.w * s) / 2;
  const oy = y0 + PAD + ((MH - PAD * 2) - A.h * s) / 2;

  ctx.save();
  ctx.fillStyle = 'rgba(9,11,16,.82)';
  ctx.strokeStyle = 'rgba(255,255,255,.12)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.rect(x0, y0, MW, MH); ctx.fill(); ctx.stroke();

  // corridors first, as the connective tissue between the room squares
  ctx.strokeStyle = 'rgba(120,132,158,.5)';
  ctx.lineWidth = 3;
  for (const d of (A.doors || [])) {
    const R = A.rooms[d.room];
    if (!R) continue;
    ctx.beginPath();
    ctx.moveTo(ox + (R.x + R.w / 2) * s, oy + (R.y + R.h / 2) * s);
    ctx.lineTo(ox + d.x * s, oy + d.y * s);
    ctx.stroke();
  }

  // the open ground: not rooms, but leaving them off the map makes half the
  // floor look like solid rock you cannot walk through
  ctx.fillStyle = 'rgba(90,100,124,.20)';
  for (const o of (A.opens || [])) ctx.fillRect(ox + o.x * s, oy + o.y * s, o.w * s, o.h * s);

  const state = S.snap.rm || [];
  for (const R of A.rooms) {
    const st = state[R.id] || 0;
    const cleared = st & 1, active = st & 2;
    const info = S.catalog && S.catalog.rooms[R.kind];
    const col = info ? info.color : '#c9d1e2';
    const rx = ox + R.x * s, ry = oy + R.y * s, rw = R.w * s, rh = R.h * s;
    // unvisited stays dim; cleared brightens; the live fight pulses
    ctx.fillStyle = active ? 'rgba(226,72,63,.30)' : cleared ? 'rgba(120,132,158,.28)' : 'rgba(60,68,88,.35)';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = active ? '#e2483f' : cleared ? col : 'rgba(140,150,175,.55)';
    ctx.lineWidth = active ? 2 : 1;
    ctx.strokeRect(rx, ry, rw, rh);

    // the icon is the whole point — you route by it
    if (R.kind !== 'fight' && R.kind !== 'start') {
      ctx.save();
      ctx.translate(rx + rw / 2, ry + rh / 2);
      ctx.scale(0.62, 0.62);
      ctx.strokeStyle = col; ctx.fillStyle = col;
      ctx.globalAlpha = cleared ? 0.5 : 1;
      drawRoomIcon(ctx, info ? info.icon : 'swords', 0.62);
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }

  // everyone in the squad, you brightest
  for (const e of S.ents.values()) {
    if (e.out) continue;
    const info = S.players.get(e.id);
    ctx.fillStyle = e.id === S.id ? '#fff' : (info && info.look ? info.look.trim : '#8ec5ff');
    ctx.beginPath();
    ctx.arc(ox + e.rx * s, oy + e.ry * s, e.id === S.id ? 3.4 : 2.6, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/* An arrow at the edge of the screen pointing at wherever you should be going
   next: the boss once the floor is open, the way down once it is dead. It only
   shows when the target is off screen — an arrow pointing at something you can
   already see is clutter. */
function drawGuideArrow(ox, oy, z) {
  const A = S.arena;
  if (!A || !A.rooms || !S.snap) return;
  let tx, ty, label, col;
  if (S.snap.ex) {
    tx = S.snap.ex[0]; ty = S.snap.ex[1]; label = 'THE WAY DOWN'; col = '#3fd6a8';
  } else {
    const boss = A.rooms.find(r => r.kind === 'boss');
    if (!boss) return;
    tx = boss.x + boss.w / 2; ty = boss.y + boss.h / 2;
    label = 'VERITY'; col = '#ffd93b';
  }
  const sx = ox + tx * z, sy = oy + ty * z;
  const m = 76;
  if (sx > m && sx < VW - m && sy > m && sy < VH - m) return;   // already visible

  const cx = VW / 2, cy = VH / 2;
  const ang = Math.atan2(sy - cy, sx - cx);
  const rx = Math.min(VW / 2 - 54, VH / 2 - 54);
  const px = cx + Math.cos(ang) * rx, py = cy + Math.sin(ang) * rx;

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(ang);
  ctx.globalAlpha = 0.55 + 0.25 * Math.sin(S.t * 3);
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(16, 0); ctx.lineTo(-10, -10); ctx.lineTo(-5, 0); ctx.lineTo(-10, 10);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = 0.8;
  ctx.font = '700 10px "Space Grotesk", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#000';
  ctx.fillText(label, px, py + 25);
  ctx.fillStyle = col;
  ctx.fillText(label, px, py + 24);
  ctx.restore();
}

/* The vignette is the same picture every frame, so it is painted once into its
   own canvas and blitted. Evaluating a full-screen radial gradient per pixel
   per frame was the single most expensive thing on the screen — more than the
   floor, the walls or every enemy in the room put together. */
let vignetteCv = null, vignetteKey = '';
function vignette() {
  const key = VW + 'x' + VH;
  if (key !== vignetteKey) {
    vignetteCv = document.createElement('canvas');
    vignetteCv.width = Math.max(1, VW | 0); vignetteCv.height = Math.max(1, VH | 0);
    const g = vignetteCv.getContext('2d');
    const gr = g.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * .45, VW / 2, VH / 2, Math.max(VW, VH) * .85);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(0,0,0,.5)');
    g.fillStyle = gr; g.fillRect(0, 0, VW, VH);
    vignetteKey = key;
  }
  ctx.drawImage(vignetteCv, 0, 0);

  // the low-health pulse: same trick, baked once and faded with globalAlpha,
  // because the one moment you cannot afford dropped frames is at 10% health
  const my = S.snap && S.snap.ps.find(p => p.id === S.id);
  if (my && !my.dn && my.hp / my.mhp < 0.35) {
    if (hurtKey !== vignetteKey) {
      hurtCv = document.createElement('canvas');
      hurtCv.width = Math.max(1, VW | 0); hurtCv.height = Math.max(1, VH | 0);
      const g = hurtCv.getContext('2d');
      const r = g.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * .25, VW / 2, VH / 2, Math.max(VW, VH) * .7);
      r.addColorStop(0, 'rgba(226,72,63,0)');
      r.addColorStop(1, 'rgba(226,72,63,1)');
      g.fillStyle = r; g.fillRect(0, 0, VW, VH);
      hurtKey = vignetteKey;
    }
    const a = (1 - (my.hp / my.mhp) / 0.35) * (.14 + .09 * Math.sin(S.t * 5));
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.drawImage(hurtCv, 0, 0);
    ctx.globalAlpha = 1;
  }
}
let hurtCv = null, hurtKey = '';

// every button gets a click, and the agent cards get a confirm tone
document.addEventListener('click', (e) => {
  const t = e.target.closest('button, .pfp-drop, .pcard');
  // the audio dock makes its own noises (or deliberately none, when muting)
  if (!t || t.id === 'muteBtn' || t.id === 'mixBtn') return;
  if (t.classList.contains('pcard') || t.classList.contains('btn-primary')) Sfx.uiBig();
  else Sfx.ui();
}, true);

resize();

// Load the tileset if it's there. Everything has a code-art fallback, so a
// missing file just means the game looks the way it did before.
if (window.Atlas) {
  Atlas.load().then(ok => {
    console.log(ok ? 'tileset loaded' : 'no tileset at public/assets/tileset.png - using code art');
    if (ok && S.arena) buildFloor();
  });
}
// The Pixel Poem props and characters are optional the same way: every room
// type still reads without them, they just look better with them.
if (window.Props) {
  Props.load().then(ok => {
    if (!ok) console.log('no props at public/assets/props.png - using code art');
  });
}
if (window.Weapons) {
  Weapons.load().then(ok => {
    if (!ok) console.log('no weapon art at public/assets/weapons.png - using code art');
  });
}
