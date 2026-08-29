/* ===========================================================================
   BLACKMARK — client. Whole-room camera, server-authoritative everything.
   ======================================================================== */
'use strict';

const $ = id => document.getElementById(id);
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (dt, rate) => 1 - Math.exp(-rate * dt);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function show(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $('screen-' + name).classList.add('active');
}

// The music never cuts between states — the one consistent complaint in the
// audio study this was built from was that a hard switch between the calm and
// combat tracks jolted players out of the game. Every track shares a clock and
// a key, so a crossfade lands in time and in tune.
let musicWant = 'menu';
function musicState(name, fade) {
  musicWant = name;
  try { Sfx.music.set(name, fade); } catch (e) { /* audio is optional */ }
}

// ------------------------------------------------------------------ state
const S = {
  ws: null, id: null, code: null, isHost: false, catalog: null,
  agent: 'jett',
  profile: { marks: 0, unlocks: {}, runs: 0, wins: 0, bestRoom: 0 },
  players: new Map(),       // roster: name, pfp, img, agent
  ents: new Map(),          // smoothed player render entities
  enemies: new Map(),
  arena: null, snap: null, me: null, boss: null, bossR: null,
  bullets: new Map(),
  phase: 'fight', roomIdx: 0, roomTot: 14,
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

const AGENT_KEYS = ['jett', 'sage', 'sova', 'phoenix'];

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
const skillWasReady = { ab: false, ult: false };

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
      pctx.clearRect(0, 0, 120, 120);
      pctx.save(); pctx.beginPath(); pctx.arc(60, 60, 60, 0, TAU); pctx.clip();
      pctx.drawImage(c, 0, 0, 120, 120); pctx.restore();
      $('pfpDrop').classList.add('has');
      sendMsg({ t: 'pfp', data: S.pfpData });
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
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
    sendMsg({ t: 'agent', id: S.agent });
  });
};
$('joinForm').onsubmit = e => {
  e.preventDefault();
  const code = $('codeInput').value.trim().toUpperCase();
  if (code.length !== 4) { $('menuErr').textContent = 'Codes are 4 characters.'; return; }
  connect(() => {
    sendMsg({ t: 'join', code, name: myName(), pid: PID });
    if (S.pfpData) sendMsg({ t: 'pfp', data: S.pfpData });
    sendMsg({ t: 'agent', id: S.agent });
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

$('btnStart').onclick = () => sendMsg({ t: 'start' });
$('btnAgain').onclick = () => sendMsg({ t: 'again' });
$('btnCopy').onclick = () => {
  navigator.clipboard?.writeText(`${location.origin}${location.pathname}?c=${S.code}`);
  $('btnCopy').textContent = 'copied!';
  setTimeout(() => ($('btnCopy').textContent = 'copy link'), 1400);
};

function handle(m) {
  switch (m.t) {
    case 'catalog': S.catalog = m; buildAgentGrid(); renderArmoury(); break;
    case 'profile':
      S.profile = m.p;
      renderArmoury();
      buildAgentGrid();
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
      musicState('combat', 2.2);
      break;
    case 'room':
      S.arena = m.arena; S.roomIdx = m.index; S.roomTot = m.total;
      S.ents.clear(); S.enemies.clear(); S.bullets.clear(); S.bossR = null;
      S.hitstop = 0; S.zoom = S.zoomT = 1; S.zoomHold = 0;
      S.cam.x = S.cam.y = 0;
      buildFloor();
      $('hudBiome').textContent = biome().name;
      $('bossBar').classList.toggle('hidden', m.kind !== 'boss');
      // A shop is the safe beat between fights, so it gets the calm track and
      // a long fade; the boss track waits until VERITY is actually in the room.
      musicState(m.kind === 'shop' ? 'shop' : 'combat', m.kind === 'shop' ? 2.4 : 1.8);
      break;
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

// ---------------------------------------------------------------- lobby UI
function buildAgentGrid() {
  const g = $('agentGrid');
  g.innerHTML = '';
  for (const key of AGENT_KEYS) {
    const a = S.catalog.agents[key];
    if (!a) continue;
    const locked = agentLocked(key);
    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'acard' + (key === S.agent ? ' on' : '') + (locked ? ' locked' : '');
    d.style.setProperty('--ac', a.color);
    d.innerHTML = `
      <div class="an">${esc(a.name)}</div>
      <div class="ab">${esc(a.blurb)}</div>
      <div class="arow"><span>HP <b>${a.hp}</b></span><span>Shield <b>${a.shield}</b></span><span>Speed <b>${Math.round(a.speed * 100)}%</b></span></div>
      <div class="skill-line"><kbd>Q</kbd><span><em>${esc(a.ability.name)}</em> — ${esc(a.ability.blurb)}</span></div>
      <div class="skill-line"><kbd>F</kbd><span><em>${esc(a.ult.name)}</em> — ${esc(a.ult.blurb)}</span></div>`;
    d.onclick = () => {
      if (locked) {
        const entry = (S.catalog.unlocks || []).find(u => u.kind === 'agent' && u.agent === key);
        notify(`${esc(a.name)} is locked — recruit in the armoury for <b>${entry ? entry.costs[0] : '?'}</b> marks`, 'blood');
        Sfx.dry();
        return;
      }
      S.agent = key;
      document.querySelectorAll('.acard').forEach(x => x.classList.remove('on'));
      d.classList.add('on');
      sendMsg({ t: 'agent', id: key });
    };
    g.appendChild(d);
  }
}

// ------------------------------------------------------------- armoury
function agentLocked(key) {
  if (!S.catalog) return false;
  if (key === (S.catalog.freeAgent || 'jett')) return false;
  const entry = (S.catalog.unlocks || []).find(u => u.kind === 'agent' && u.agent === key);
  if (!entry) return false;
  return !(S.profile.unlocks && S.profile.unlocks[entry.id]);
}

function renderArmoury() {
  if (!S.catalog || !S.catalog.unlocks) return;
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
    const a = S.catalog ? S.catalog.agents[p.agent] : null;
    const d = document.createElement('div');
    d.className = 'rcard' + (p.id === m.host ? ' host' : '');
    const ball = document.createElement('div');
    ball.className = 'ball';
    if (p.pfp) ball.style.backgroundImage = `url(${p.pfp})`;
    else ball.style.background = a ? a.color : '#e6b450';
    if (a) ball.style.borderColor = a.color;
    d.appendChild(ball);
    const n = document.createElement('div');
    n.className = 'rn'; n.textContent = p.name + (p.id === S.id ? ' (you)' : '');
    d.appendChild(n);
    const t = document.createElement('div');
    t.className = 'rt'; t.textContent = a ? a.name : 'agent';
    if (a) t.style.color = a.color;
    d.appendChild(t);
    wrap.appendChild(d);
  }
  $('lobbyCount').textContent = `${m.players.length} agent${m.players.length === 1 ? '' : 's'}`;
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
    const a = S.catalog ? S.catalog.agents[r.agent] : null;
    const protos = r.protocols.map(p => {
      const info = S.catalog.protocols.find(x => x.id === p.id);
      return (info ? info.name : p.id) + (p.n > 1 ? ` ×${p.n}` : '');
    }).join(' · ') || 'no protocols';
    const li = document.createElement('li');
    li.className = 'res-row';
    li.style.animationDelay = (i * 70) + 'ms';
    li.innerHTML = `
      <span class="res-ball" style="${r.pfp ? `background-image:url(${r.pfp})` : `background:${a ? a.color : '#e6b450'}`};border-color:${a ? a.color : '#2a3040'}"></span>
      <span class="res-name"><b>${esc(r.name)} · ${a ? esc(a.name) : ''}</b><span>${esc(protos)}</span></span>
      <span class="res-val">${r.kills}</span>`;
    list.appendChild(li);
  });
}

// =============================================================== SNAPSHOTS
function applySnapshot(m) {
  S.snap = m; S.me = m.me; S.phase = m.ph;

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
    const [eid, type, x, y, ang, hp, mhp, flash, mark, spawn] = a;
    eseen.add(eid);
    let e = S.enemies.get(eid);
    if (!e) { e = { rx: x, ry: y, rang: ang, lx: x, ly: y, flip: false, moving: false }; S.enemies.set(eid, e); }
    // walk/idle animation and facing come from how the server moved it
    const dx = x - e.lx, dy = y - e.ly;
    e.moving = Math.hypot(dx, dy) > 1.1;
    if (dx < -0.6) e.flip = true; else if (dx > 0.6) e.flip = false;
    e.lx = x; e.ly = y;
    Object.assign(e, { eid, type, x, y, ang, hp, mhp, flash, mark, spawn });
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

function updateHUD(m) {
  const me = m.me;
  const my = m.ps.find(p => p.id === S.id);
  const agent = S.catalog && my ? S.catalog.agents[my.ag] : null;
  if (agent) document.documentElement.style.setProperty('--ac', agent.color);

  $('hudRoom').textContent = `${m.idx + 1}/${m.tot}`;
  $('runProgress').style.width = ((m.idx / Math.max(1, m.tot - 1)) * 100) + '%';
  $('hudWave').classList.toggle('hidden', !(m.wv && m.wv[1] && m.ph === 'fight' && !m.boss));
  if (m.wv) $('hudWaveN').textContent = `${m.wv[0]}/${m.wv[1]}`;

  if (my) {
    $('hpFill').style.width = clamp((my.hp / my.mhp) * 100, 0, 100) + '%';
    $('hpTxt').textContent = my.hp;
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

  // weapon
  const w = S.catalog && my ? S.catalog.weapons[my.w] : null;
  $('wepName').textContent = w ? w.name : '—';
  $('ammoNow').textContent = me.ammo;
  $('ammoMag').textContent = '/' + me.mag;
  $('ammoNow').parentElement.classList.toggle('low', me.ammo <= Math.max(1, me.mag * 0.25));
  $('magFill').style.width = clamp((me.ammo / Math.max(1, me.mag)) * 100, 0, 100) + '%';
  const rl = me.rl > 0;
  $('reloadWrap').classList.toggle('hidden', !rl);
  if (rl && w) $('reloadFill').style.width = (100 * (1 - me.rl / (w.reload))) + '%';
  $('hudCredits').textContent = me.cr;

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

  // shop proximity
  S.nearShop = null;
  if (m.ph === 'shop' && my) {
    for (const s of m.sh) {
      const [i, x, y, kind, name, cost, sold, blurb] = s;
      if (sold) continue;
      if ((my.x - x) ** 2 + (my.y - y) ** 2 < 64 * 64) { S.nearShop = { name, cost, blurb }; break; }
    }
  }
  $('shopHint').classList.toggle('hidden', !S.nearShop);
  if (S.nearShop) $('shopTxt').textContent = `${S.nearShop.name} — ${S.nearShop.cost} cr · ${S.nearShop.blurb}`;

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
    case 'pick':
      if (m.type === 'weapon') addFeed(`picked up the <b>${esc(S.catalog.weapons[m.w].name)}</b>`, 'gold');
      Sfx.pickup();
      break;
    case 'reload': if (m.id === S.id) Sfx.reload(); break;
    case 'reloaded': if (m.id === S.id) Sfx.reloaded(); break;
    case 'ability': abilityFx(m); Sfx.ability(m.agent); break;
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
  const colors = { jett: '#5aa9ff', sage: '#3fd6a8', sova: '#8b7bf0', phoenix: '#ff8a5c' };
  const c = colors[m.agent] || '#fff';
  burst(m.x, m.y, c, 22, 200);
  addRing(m.x, m.y, 12, m.agent === 'sova' ? 520 : 200, 0.55, c);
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
  invalidateScaled();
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
  if (e.code === 'KeyM') { const m = Sfx.toggle(); syncMute(); if (!m) musicState(musicWant, 0.8); }
  if (['KeyQ', 'KeyF', 'KeyR', 'KeyE', 'Space'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', e => { S.keys[e.code] = 0; });
window.addEventListener('blur', () => { S.keys = {}; S.mouseDown = false; });
canvas.addEventListener('mousemove', e => {
  const r = canvas.getBoundingClientRect();
  S.mouse.x = e.clientX - r.left; S.mouse.y = e.clientY - r.top;
});
canvas.addEventListener('mousedown', e => { if (e.button === 0) S.mouseDown = true; });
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
    | (S.mouseDown ? 16 : 0);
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

let floorLayer = null, motes = [];
const useAtlas = () => window.Atlas && Atlas.ready;

// tint the dungeon tiles toward the biome so all three floors don't look alike
const BIOME_TILE_TINT = {
  vault: 'rgba(70,110,170,.16)',
  overgrowth: 'rgba(70,150,80,.17)',
  furnace: 'rgba(180,70,30,.18)',
};

function buildFloor() {
  if (useAtlas()) return buildFloorTiles();
  return buildFloorProcedural();
}

// ---------------------------------------------- tiled floor (real art path)
function buildFloorTiles() {
  const A = S.arena;
  const B = biome();
  const G = 32;                     // one 16px tile drawn at 2x
  const c = document.createElement('canvas');
  c.width = A.w; c.height = A.h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;

  g.fillStyle = '#0a0b0f';
  g.fillRect(0, 0, A.w, A.h);

  // weighted floor variety: mostly plain, occasional cracked or stained
  for (let y = 0; y < A.h; y += G) {
    for (let x = 0; x < A.w; x += G) {
      const r = Math.random();
      const name = r < 0.62 ? 'floor_1'
        : r < 0.74 ? 'floor_2' : r < 0.82 ? 'floor_3'
          : r < 0.88 ? 'floor_4' : r < 0.92 ? 'floor_5'
            : r < 0.95 ? 'floor_6' : r < 0.98 ? 'floor_7' : 'floor_8';
      Atlas.draw(g, name, x, y, 2);
    }
  }

  // a light scattering of floor features — rare enough to stay interesting
  const FEATURE = {
    grate: 'hole', bones: 'skull',
    puddle: A.biome === 'overgrowth' ? 'wall_goo_base' : 'hole',
    rubble: null, ash: null, moss: null, root: null, pipe: null,
    hazard: null, cable: null, bolt: null, seam: null,
  };
  let placed = 0;
  for (const p of (A.props || [])) {
    const name = FEATURE[p.k];
    if (!name || placed >= 6 || Math.random() < 0.65) continue;
    placed++;
    Atlas.draw(g, name, Math.round(p.x / G) * G, Math.round(p.y / G) * G, 2);
  }
  // one ladder somewhere as a landmark
  const lp = (A.props || [])[3];
  if (lp) Atlas.draw(g, 'floor_ladder', Math.round(lp.x / G) * G, Math.round(lp.y / G) * G, 2);

  // biome wash so the three floors read differently
  g.globalCompositeOperation = 'overlay';
  g.fillStyle = BIOME_TILE_TINT[A.biome] || BIOME_TILE_TINT.vault;
  g.fillRect(0, 0, A.w, A.h);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = 'rgba(118,118,138,1)';
  g.fillRect(0, 0, A.w, A.h);
  paintLampCones(g, A, B);
  g.globalCompositeOperation = 'lighter';
  for (const L of A.lights) {
    const rg = g.createRadialGradient(L.x, L.y, 1, L.x, L.y, L.r);
    const c1 = L.h ? B.lamp : B.warm;
    rg.addColorStop(0, `rgba(${c1[0]},${c1[1]},${c1[2]},.13)`);
    rg.addColorStop(.5, `rgba(${c1[0]},${c1[1]},${c1[2]},.05)`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(L.x, L.y, L.r, 0, TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';

  floorLayer = c;
  seedMotes();
  buildWallLayer();
  invalidateScaled();
}

function seedMotes() {
  const A = S.arena;
  motes = [];
  for (let i = 0; i < 70; i++) {
    motes.push({
      x: Math.random() * A.w, y: Math.random() * A.h,
      r: 0.7 + Math.random() * 1.9, sp: 4 + Math.random() * 16,
      a: Math.random() * TAU, ph: Math.random() * TAU,
    });
  }
}

function buildFloorProcedural() {
  const A = S.arena;
  if (!A) return;
  const B = biome();
  const SC = 0.65;
  const c = document.createElement('canvas');
  c.width = Math.ceil(A.w * SC); c.height = Math.ceil(A.h * SC);
  const g = c.getContext('2d');
  g.scale(SC, SC);

  // ---- base concrete tile
  const t = document.createElement('canvas');
  t.width = t.height = 256;
  const tg = t.getContext('2d');
  tg.fillStyle = B.floor; tg.fillRect(0, 0, 256, 256);
  const [sr, sg_, sb] = B.speck;
  for (let i = 0; i < 2600; i++) {
    const v = Math.random() * 18;
    tg.fillStyle = `rgba(${sr + v},${sg_ + v},${sb + v},${.2 + Math.random() * .5})`;
    tg.fillRect(Math.random() * 256, Math.random() * 256, 1, 1);
  }
  tg.strokeStyle = B.seam; tg.lineWidth = 1;
  for (let i = 0; i <= 256; i += 64) {
    tg.beginPath(); tg.moveTo(i, 0); tg.lineTo(i, 256); tg.stroke();
    tg.beginPath(); tg.moveTo(0, i); tg.lineTo(256, i); tg.stroke();
  }
  // panel bolts on the seams
  tg.fillStyle = 'rgba(255,255,255,.05)';
  for (let x = 0; x <= 256; x += 64) for (let y = 0; y <= 256; y += 64) { tg.fillRect(x - 1.5, y - 1.5, 3, 3); }
  g.fillStyle = g.createPattern(t, 'repeat');
  g.fillRect(0, 0, A.w, A.h);

  // ---- decals: stains, cracks, faded paint, scorch
  for (const d of A.decals) {
    g.save(); g.translate(d.x, d.y); g.rotate(d.a);
    if (d.k === 0) {
      const rg = g.createRadialGradient(0, 0, 1, 0, 0, d.r);
      rg.addColorStop(0, 'rgba(0,0,0,.42)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg; g.beginPath(); g.ellipse(0, 0, d.r, d.r * .7, 0, 0, TAU); g.fill();
    } else if (d.k === 1) {
      g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 1.8;
      g.beginPath(); let x = -d.r, y = 0; g.moveTo(x, y);
      for (let i = 0; i < 7; i++) { x += d.r / 3.5; y += (Math.random() - .5) * d.r * .45; g.lineTo(x, y); }
      g.stroke();
      // hairline branches
      g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,.3)';
      g.beginPath(); g.moveTo(0, 0); g.lineTo(d.r * .4, -d.r * .3); g.stroke();
    } else if (d.k === 2) {
      g.strokeStyle = B.seam.replace(/[\d.]+\)$/, '.5)'); g.lineWidth = 5;
      g.beginPath(); g.arc(0, 0, d.r * .8, .4, 2.6); g.stroke();
    } else {
      const rg = g.createRadialGradient(0, 0, 1, 0, 0, d.r * .8);
      rg.addColorStop(0, 'rgba(10,6,4,.5)'); rg.addColorStop(1, 'rgba(10,6,4,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, d.r * .8, 0, TAU); g.fill();
    }
    g.restore();
  }

  // ---- props
  for (const p of (A.props || [])) drawProp(g, p, B);

  // ---- ambient light pools
  paintLampCones(g, A, B);
  g.globalCompositeOperation = 'lighter';
  for (const L of A.lights) {
    const rg = g.createRadialGradient(L.x, L.y, 1, L.x, L.y, L.r);
    const c1 = L.h ? B.lamp : B.warm;
    rg.addColorStop(0, `rgba(${c1[0]},${c1[1]},${c1[2]},.10)`);
    rg.addColorStop(.5, `rgba(${c1[0]},${c1[1]},${c1[2]},.035)`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(L.x, L.y, L.r, 0, TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  floorLayer = c;
  seedMotes();
  buildWallLayer();
  invalidateScaled();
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
    const walls = S.arena.walls;
    for (const [id, b] of S.bullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      b.age += dt;
      if (b.life <= 0) { S.bullets.delete(id); continue; }
      // cull on impact locally so rounds never appear to pass through a wall
      // while we wait for the server to confirm it
      for (let i = 0; i < walls.length; i++) {
        const w = walls[i];
        if (b.x > w.x - b.r && b.x < w.x + w.w + b.r && b.y > w.y - b.r && b.y < w.y + w.h + b.r) {
          S.bullets.delete(id);
          break;
        }
      }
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
  if (self) {
    // look-ahead: the target sits between the agent and where they point, so
    // you see a little more of what you are about to shoot into
    const reach = 130;
    S.cam.tx = self.rx + Math.cos(self.rang) * reach;
    S.cam.ty = self.ry + Math.sin(self.rang) * reach;
    if (S.cam.x === 0 && S.cam.y === 0) { S.cam.x = S.cam.tx; S.cam.y = S.cam.ty; }
    S.cam.x = lerp(S.cam.x, S.cam.tx, smooth(dt, 3.4));
    S.cam.y = lerp(S.cam.y, S.cam.ty, smooth(dt, 3.4));
  }

  if (S.arena) {
    const A = S.arena;
    for (const m of motes) {
      m.x += Math.cos(m.a) * m.sp * dt;
      m.y += Math.sin(m.a) * m.sp * dt - 4 * dt;
      m.a += (Math.random() - .5) * dt * 1.2;
      if (m.x < 0) m.x += A.w; else if (m.x > A.w) m.x -= A.w;
      if (m.y < 0) m.y += A.h; else if (m.y > A.h) m.y -= A.h;
    }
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

  // fit the whole room on screen — Soul Knight reads the same way
  const availW = VW - 36, availH = VH - 150;
  const zBase = clamp(Math.min(availW / A.w, availH / A.h), 0.35, 1.25);
  const z = zBase * S.zoom;

  // Centre on the follow target while zoomed in, then clamp back toward the
  // fit-centre by exactly the slack the zoom created. At zoom 1 the slack is
  // zero and this collapses to the old framing, so the default view is
  // unchanged and the pan can never expose an edge.
  const centX = (VW - A.w * z) / 2;
  const centY = 96 + (availH - A.h * z) / 2;
  const slackX = Math.max(0, (A.w * z - availW) / 2);
  const slackY = Math.max(0, (A.h * z - availH) / 2);
  const ox = slackX ? clamp(VW / 2 - S.cam.x * z, centX - slackX, centX + slackX) : centX;
  const oy = slackY ? clamp((96 + availH / 2) - S.cam.y * z, centY - slackY, centY + slackY) : centY;
  S.view = { z, ox, oy };

  const sh = S.shake;
  const shx = sh ? (Math.random() - .5) * sh : 0;
  const shy = sh ? (Math.random() - .5) * sh : 0;

  // The floor and wall layers are static per room, so pre-scale them once to
  // their on-screen size and blit 1:1. Rescaling two arena-sized surfaces every
  // frame was the single biggest cost left in the renderer — so the bake stays
  // pinned to the *base* zoom and the punch rides as a cheap blit scale
  // instead of re-rasterising two room-sized layers on every frame of a zoom.
  ensureScaledLayers(A, zBase);
  // sizing the blit off the baked bitmap (not off A.w * z) keeps a zoom of 1
  // an exact 1:1 copy, so the room is never resampled while nothing is happening
  const pz = S.zoom;

  if (scaledFloor && !DBG.skip.floor) {
    ctx.drawImage(scaledFloor, Math.round(ox + shx), Math.round(oy + shy),
      scaledFloor.width * pz, scaledFloor.height * pz);
  }

  ctx.save();
  ctx.translate(ox + shx, oy + shy);
  ctx.scale(z, z);
  if (!DBG.skip.motes) drawMotes();

  // zones under everything
  if (S.snap && !DBG.skip.zones) for (let i = 0; i < S.snap.zn.length; i++) drawZone(S.snap.zn[i]);

  // pickups
  for (const [pid, type, x, y, wep] of (S.snap ? S.snap.pk : [])) drawPickup(type, x, y, wep);

  // portals + shop
  if (S.snap) {
    for (const [x, y, kind] of S.snap.po) drawPortal(x, y, kind);
    if (S.phase === 'shop') for (const s of S.snap.sh) drawShopItem(s);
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

  // enemies
  if (!DBG.skip.enemies) for (const e of S.enemies.values()) drawEnemy(e);

  // boss
  if (S.boss && S.bossR && !DBG.skip.boss) drawVerity(S.boss, S.bossR);

  // players
  if (!DBG.skip.players) for (const e of S.ents.values()) if (!e.out) drawAgent(e);

  // bullets
  if (!DBG.skip.bullets) for (const b of S.bullets.values()) drawBullet(b);

  // walls on top so blocks properly occlude what stands behind them
  ctx.restore();
  if (scaledWall && !DBG.skip.walls) {
    ctx.drawImage(scaledWall, Math.round(ox + shx), Math.round(oy + shy),
      scaledWall.width * pz, scaledWall.height * pz);
  }
  ctx.save();
  ctx.translate(ox + shx, oy + shy);
  ctx.scale(z, z);
  drawLampFixtures(ctx, A, biome());
  drawDoors(A);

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
}

// ---------------------------------------------------------------- walls
// Walls never change inside a room, so bake them once instead of re-tiling a
// few hundred drawImage calls every frame.
let wallLayer = null;
function buildWallLayer() {
  const A = S.arena;
  if (!A) { wallLayer = null; return; }
  const c = document.createElement('canvas');
  c.width = A.w; c.height = A.h + 96;      // room for the skirt below the bottom wall
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  if (useAtlas()) drawWallsTiled(g, A); else drawWallsProcedural(g, A);
  wallLayer = c;
}

let scaledFloor = null, scaledWall = null, scaledKey = '';
function invalidateScaled() { scaledKey = ''; }

function ensureScaledLayers(A, z) {
  const key = `${A.w}x${A.h}@${z.toFixed(4)}`;
  if (key === scaledKey && scaledFloor && scaledWall) return;
  scaledKey = key;
  const w = Math.max(1, Math.ceil(A.w * z));
  const hf = Math.max(1, Math.ceil(A.h * z));
  const hw = Math.max(1, Math.ceil((A.h + 96) * z));

  scaledFloor = document.createElement('canvas');
  scaledFloor.width = w; scaledFloor.height = hf;
  if (floorLayer) {
    const g = scaledFloor.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(floorLayer, 0, 0, w, hf);
  }

  scaledWall = document.createElement('canvas');
  scaledWall.width = w; scaledWall.height = hw;
  if (wallLayer) {
    const g = scaledWall.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(wallLayer, 0, 0, w, hw);
  }
}

// Tiled walls: brick face across the block, a capped lip along the top, and a
// 32px skirt below so blocks read as solid volumes you stand behind.
function drawWallsTiled(ctx, A) {
  const G = 32;
  ctx.imageSmoothingEnabled = false;

  // shadows for the free-standing blocks
  for (const w of A.walls) {
    if (w.m === 'edge') continue;
    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.fillRect(w.x + 8, w.y + 14, w.w, w.h + 14);
  }

  for (const w of A.walls) {
    if (w.m === 'crate') {
      Atlas.drawSprite(ctx, 'crate', w.x + w.w / 2, w.y + w.h / 2 - 6, 48, false, 0.5);
      continue;
    }

    const cols = Math.max(1, Math.round(w.w / G));
    const rows = Math.max(1, Math.round(w.h / G));

    // brick face
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = w.x + c * G, y = w.y + r * G;
        let name = 'wall_mid';
        if (r === 0) name = c === 0 ? 'wall_top_left' : c === cols - 1 ? 'wall_top_right' : 'wall_top_mid';
        Atlas.draw(ctx, name, x, y, 2);
      }
    }

    // dressing on the taller pieces: banners, holes, goo
    if (w.m !== 'edge' && rows >= 2 && cols >= 2) {
      const key = (w.x * 31 + w.y * 17) % 100;
      if (key < 22) {
        const banner = ['wall_banner_red', 'wall_banner_blue', 'wall_banner_green', 'wall_banner_yellow'][key % 4];
        Atlas.draw(ctx, banner, w.x + Math.floor(cols / 2) * G, w.y + G, 2);
      } else if (key < 38) {
        Atlas.draw(ctx, key % 2 ? 'wall_hole_1' : 'wall_hole_2', w.x + Math.floor(cols / 2) * G, w.y + G, 2);
      } else if (key < 48 && A.biome === 'overgrowth') {
        Atlas.draw(ctx, 'wall_goo', w.x + G, w.y + (rows - 1) * G, 2);
      }
    }

    // skirt below the block, then the bottom lip
    for (let c = 0; c < cols; c++) {
      const x = w.x + c * G;
      Atlas.draw(ctx, 'wall_mid', x, w.y + w.h, 2);
      Atlas.draw(ctx, 'edge_down', x, w.y + w.h + G, 2);
      Atlas.draw(ctx, 'edge_down', x + G / 2, w.y + w.h + G, 2);
    }
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.fillRect(w.x, w.y + w.h, w.w, G);
  }

  // columns tucked into the room corners
  const T = 32;
  for (const [cx, cy] of [[T * 2, T * 2], [A.w - T * 3, T * 2], [T * 2, A.h - T * 4], [A.w - T * 3, A.h - T * 4]]) {
    Atlas.draw(ctx, 'column', cx, cy, 2);
  }

}

function drawWallsProcedural(ctx, A) {
  const B = biome();

  // cast shadows first so they never land on top of a neighbouring block
  for (const w of A.walls) {
    if (w.m === 'edge') continue;
    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.fillRect(w.x + 8, w.y + 13, w.w, w.h);
  }

  for (const w of A.walls) {
    const H = w.m === 'edge' ? 20 : w.m === 'crate' ? 12 : 17;
    const isCrate = w.m === 'crate';

    // --- south face gives the block height
    const sf = ctx.createLinearGradient(0, w.y + w.h, 0, w.y + w.h + H);
    sf.addColorStop(0, isCrate ? B.crateSide : B.side);
    sf.addColorStop(1, 'rgba(0,0,0,.92)');
    ctx.fillStyle = sf;
    ctx.fillRect(w.x, w.y + w.h, w.w, H);

    // --- top face
    const g = ctx.createLinearGradient(w.x, w.y, w.x, w.y + w.h);
    if (isCrate) { g.addColorStop(0, B.crateTop); g.addColorStop(1, B.crateSide); }
    else if (w.m === 'edge') { g.addColorStop(0, B.edgeTop); g.addColorStop(1, B.top2); }
    else { g.addColorStop(0, B.top); g.addColorStop(1, B.top2); }
    ctx.fillStyle = g;
    ctx.fillRect(w.x, w.y, w.w, w.h);

    // --- material detail
    if (isCrate) {
      ctx.strokeStyle = B.crateLine; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(w.x + 3, w.y + 3); ctx.lineTo(w.x + w.w - 3, w.y + w.h - 3);
      ctx.moveTo(w.x + w.w - 3, w.y + 3); ctx.lineTo(w.x + 3, w.y + w.h - 3);
      ctx.stroke();
      ctx.strokeRect(w.x + 3.5, w.y + 3.5, w.w - 7, w.h - 7);
    } else if (w.m === 'edge') {
      // ribs along the long axis
      ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 2;
      if (w.w > w.h) {
        for (let x = w.x + 40; x < w.x + w.w; x += 40) {
          ctx.beginPath(); ctx.moveTo(x, w.y + 4); ctx.lineTo(x, w.y + w.h - 4); ctx.stroke();
        }
      } else {
        for (let y = w.y + 40; y < w.y + w.h; y += 40) {
          ctx.beginPath(); ctx.moveTo(w.x + 4, y); ctx.lineTo(w.x + w.w - 4, y); ctx.stroke();
        }
      }
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.lineWidth = 1;
      ctx.strokeRect(w.x + 5.5, w.y + 5.5, w.w - 11, w.h - 11);
      if (w.m === 'ruin') {
        // knock chunks out of the top edge and crack the face
        ctx.fillStyle = B.side;
        const n = 3 + ((w.w / 60) | 0);
        for (let i = 0; i < n; i++) {
          const cx = w.x + ((i + .5) / n) * w.w + Math.sin(i * 7.3 + w.x) * 6;
          const cw = 9 + ((Math.sin(i * 3.1 + w.y) + 1) * 7);
          ctx.fillRect(cx - cw / 2, w.y, cw, 5 + ((i * 13 + w.x) % 7));
        }
        ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(w.x + w.w * .3, w.y + 8);
        ctx.lineTo(w.x + w.w * .45, w.y + w.h * .5);
        ctx.lineTo(w.x + w.w * .3, w.y + w.h - 8);
        ctx.stroke();
      }
    }

    // top-edge highlight
    ctx.fillStyle = 'rgba(255,255,255,.10)';
    ctx.fillRect(w.x, w.y, w.w, 2.5);
    ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 1;
    ctx.strokeRect(w.x + .5, w.y + .5, w.w - 1, w.h - 1);
  }
}

function drawLampFixtures(ctx, A, B) {
  for (const L of A.lamps) {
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
function paintLampCones(g, A, B) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (const L of A.lamps) {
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

// ----------------------------------------------------------------- doors
function drawDoors(A) {
  const B = biome();
  const open = new Map();
  if (S.snap) for (const [x, y, kind] of S.snap.po) open.set(x, kind);

  for (const dx of A.doors) {
    const kind = open.get(dx);
    const isOpen = kind !== undefined;
    const info = PORTAL_INFO[kind] || PORTAL_INFO.none;
    const W = 48, T = 34;

    ctx.save();
    ctx.translate(dx, 0);

    if (useAtlas()) {
      // 16px door art drawn at 1.5x: 16 + 32 + 16 wide = 96, matching the gap
      const s = 1.5;
      ctx.imageSmoothingEnabled = false;
      // the leaf straddles the 32px wall band; the arch sits just above it
      const leafY = -14, leafH = 32 * s;
      ctx.fillStyle = '#05070b';
      ctx.fillRect(-W + 4, leafY, W * 2 - 8, leafH);
      Atlas.draw(ctx, 'doors_frame_top', -W + 16 * s - 8 * s, leafY - 16 * s, s);
      Atlas.draw(ctx, 'doors_leaf_' + (isOpen ? 'open' : 'closed'), -W + 8 * s, leafY, s);
      Atlas.draw(ctx, 'doors_frame_left', -W - 8 * s, leafY, s);
      Atlas.draw(ctx, 'doors_frame_right', W - 8 * s, leafY, s);
      if (isOpen) {
        const g = ctx.createLinearGradient(0, T, 0, T + 190);
        g.addColorStop(0, info.c + '55');
        g.addColorStop(1, info.c + '00');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-W + 6, T + 10); ctx.lineTo(W - 6, T + 10);
        ctx.lineTo(W + 60, T + 190); ctx.lineTo(-W - 60, T + 190);
        ctx.closePath(); ctx.fill();
      } else {
        ctx.fillStyle = `rgba(226,72,63,${.35 + .3 * Math.sin(S.t * 4)})`;
        ctx.beginPath(); ctx.arc(0, T + 4, 4, 0, TAU); ctx.fill();
      }
      ctx.restore();
      continue;
    }

    // the opening itself
    ctx.fillStyle = '#05070b';
    ctx.fillRect(-W, 0, W * 2, T);

    if (isOpen) {
      // light spilling into the room
      const g = ctx.createLinearGradient(0, T, 0, T + 190);
      g.addColorStop(0, info.c + '55');
      g.addColorStop(1, info.c + '00');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-W + 6, T); ctx.lineTo(W - 6, T);
      ctx.lineTo(W + 60, T + 190); ctx.lineTo(-W - 60, T + 190);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = info.c;
      ctx.globalAlpha = .5 + .35 * Math.sin(S.t * 3);
      ctx.fillRect(-W + 4, T - 4, W * 2 - 8, 4);
      ctx.globalAlpha = 1;
    } else {
      // shutter, closed until the room is empty
      ctx.fillStyle = '#1c2029';
      ctx.fillRect(-W + 4, 2, W * 2 - 8, T - 4);
      ctx.fillStyle = 'rgba(0,0,0,.5)';
      for (let y = 5; y < T - 4; y += 8) ctx.fillRect(-W + 5, y, W * 2 - 10, 3);
      ctx.strokeStyle = 'rgba(226,72,63,.55)'; ctx.lineWidth = 2;
      ctx.strokeRect(-W + 5, 3, W * 2 - 10, T - 6);
      ctx.fillStyle = `rgba(226,72,63,${.45 + .35 * Math.sin(S.t * 4)})`;
      ctx.beginPath(); ctx.arc(0, T / 2, 4, 0, TAU); ctx.fill();
    }

    // frame posts
    ctx.fillStyle = B.edgeTop;
    ctx.fillRect(-W - 9, 0, 9, T + 8);
    ctx.fillRect(W, 0, 9, T + 8);
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fillRect(-W - 9, T + 8, 9, 12);
    ctx.fillRect(W, T + 8, 9, 12);
    // hazard stripes on the lintel
    ctx.save();
    ctx.beginPath(); ctx.rect(-W, T - 7, W * 2, 7); ctx.clip();
    for (let i = -W - 10; i < W + 10; i += 14) {
      ctx.fillStyle = ((i / 14) | 0) % 2 ? 'rgba(230,180,80,.5)' : 'rgba(15,15,18,.6)';
      ctx.beginPath();
      ctx.moveTo(i, T - 8); ctx.lineTo(i + 8, T - 8); ctx.lineTo(i + 15, T); ctx.lineTo(i + 7, T);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    ctx.restore();
  }
}

function drawMotes() {
  if (!motes.length) return;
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
  if (type === 'heal') {
    ctx.fillStyle = 'rgba(63,214,168,.22)';
    ctx.beginPath(); ctx.arc(0, 0, 20, 0, TAU); ctx.fill();
    ctx.fillStyle = '#3fd6a8';
    ctx.fillRect(-9, -3, 18, 6); ctx.fillRect(-3, -9, 6, 18);
  } else if (type === 'weapon') {
    ctx.fillStyle = 'rgba(230,180,80,.2)';
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e6b450';
    ctx.fillRect(-14, -3, 26, 6); ctx.fillRect(-6, -1, 6, 10);
    ctx.font = '700 9px "Space Grotesk"'; ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd484';
    ctx.fillText((S.catalog.weapons[wep] || { name: '' }).name.toUpperCase(), 0, 26);
  } else {
    ctx.fillStyle = '#e6b450';
    ctx.beginPath(); ctx.arc(0, 0, 7, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

const PORTAL_INFO = {
  protocol: { c: '#e6b450', label: 'PROTOCOL' },
  credits: { c: '#ffd484', label: 'CREDITS' },
  heal: { c: '#3fd6a8', label: 'REPAIR' },
  weapon: { c: '#5aa9ff', label: 'WEAPON' },
  none: { c: '#3fd6a8', label: 'EXIT' },
};
function drawPortal(x, y, kind) {
  const info = PORTAL_INFO[kind] || PORTAL_INFO.none;
  const pulse = .5 + .5 * Math.sin(S.t * 3 + x * .01);
  ctx.save(); ctx.translate(x, y);
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 62);
  g.addColorStop(0, info.c + 'aa'); g.addColorStop(1, info.c + '00');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 62, 0, TAU); ctx.fill();
  ctx.strokeStyle = info.c; ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]); ctx.lineDashOffset = -S.t * 30;
  ctx.beginPath(); ctx.arc(0, 0, 42 + pulse * 3, 0, TAU); ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = '700 12px "Space Grotesk"'; ctx.textAlign = 'center';
  ctx.fillStyle = '#000'; ctx.fillText(info.label, 0, -56);
  ctx.fillStyle = info.c; ctx.fillText(info.label, 0, -57);
  ctx.restore();
}

function drawShopItem(s) {
  const [i, x, y, kind, name, cost, sold, blurb] = s;
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  ctx.beginPath(); ctx.ellipse(0, 16, 40, 16, 0, 0, TAU); ctx.fill();
  const c = sold ? '#3a4457' : '#e6b450';
  ctx.strokeStyle = c; ctx.lineWidth = 2;
  ctx.fillStyle = sold ? 'rgba(30,34,44,.7)' : 'rgba(60,48,20,.6)';
  ctx.beginPath(); ctx.roundRect(-34, -34, 68, 52, 8); ctx.fill(); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = '700 11px "Space Grotesk"';
  ctx.fillStyle = sold ? '#5b6479' : '#ffd484';
  ctx.fillText(sold ? 'SOLD' : name.toUpperCase(), 0, -12);
  if (!sold) {
    ctx.font = '700 13px "JetBrains Mono"';
    ctx.fillStyle = '#e6b450';
    ctx.fillText(cost + ' cr', 0, 8);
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
};

function drawEnemy(e) {
  const art = ENEMY_ART[e.type] || ENEMY_ART.grunt;
  const R = art.r;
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

  // ---- real sprite path
  const spec = window.ENEMY_SPRITE && ENEMY_SPRITE[e.type];
  if (useAtlas() && spec) {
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

// ---------------------------------------------------------------- agents
function drawAgent(e) {
  const info = S.players.get(e.id) || { name: '?' };
  const agent = S.catalog ? S.catalog.agents[e.ag] : null;
  const color = agent ? agent.color : '#e6b450';
  const R = 17;
  const isMe = e.id === S.id;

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
    g.addColorStop(0, color); g.addColorStop(1, '#0d0f14');
    ctx.fillStyle = g; ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.font = '700 15px "Space Grotesk"'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((info.name || '?')[0].toUpperCase(), 0, 1);
    ctx.textBaseline = 'alphabetic';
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

  // gun barrel
  ctx.save();
  ctx.rotate(e.rang);
  ctx.fillStyle = '#c9d2e2';
  ctx.fillRect(R - 3, -3, 16, 6);
  ctx.fillStyle = '#8e97ab';
  ctx.fillRect(R + 8, -2, 5, 4);
  ctx.restore();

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

let vignetteGrad = null, vignetteKey = '';
function vignette() {
  const key = VW + 'x' + VH;
  if (key !== vignetteKey) {
    vignetteGrad = ctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * .45, VW / 2, VH / 2, Math.max(VW, VH) * .85);
    vignetteGrad.addColorStop(0, 'rgba(0,0,0,0)');
    vignetteGrad.addColorStop(1, 'rgba(0,0,0,.5)');
    vignetteKey = key;
  }
  ctx.fillStyle = vignetteGrad; ctx.fillRect(0, 0, VW, VH);

  const my = S.snap && S.snap.ps.find(p => p.id === S.id);
  if (my && !my.dn && my.hp / my.mhp < 0.35) {
    const a = (1 - (my.hp / my.mhp) / 0.35) * (.14 + .09 * Math.sin(S.t * 5));
    const r = ctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * .25, VW / 2, VH / 2, Math.max(VW, VH) * .7);
    r.addColorStop(0, 'rgba(226,72,63,0)');
    r.addColorStop(1, `rgba(226,72,63,${a})`);
    ctx.fillStyle = r; ctx.fillRect(0, 0, VW, VH);
  }
}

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
