/* ===========================================================================
 * BLACKMARK — co-op roguelite. Valorant agents, Soul Knight run structure.
 * Authoritative server: clients send intent, the server owns everything else.
 * ======================================================================== */
'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const { WEAPONS, WEAPON_LIST, AGENTS, AGENT_LIST, PROTOCOLS, ENEMIES,
        UNLOCKS, UNLOCK_LIST, FREE_AGENT } = require('./data');
const Profiles = require('./profiles');

const PORT = process.env.PORT || 3000;

const CFG = {
  TICK_HZ: 30,
  SNAP_HZ: 30,
  PLAYER_R: 17,
  BASE_SPEED: 240,
  DASH_SPEED: 900,
  DASH_TIME: 0.16,
  SHIELD_DELAY: 4.5,        // seconds without damage before shield regenerates
  SHIELD_RATE: 14,          // shield per second once regenerating
  DOWN_TIME: 28,            // seconds bleeding out
  REVIVE_TIME: 3,
  REVIVE_RANGE: 74,
  REVIVE_HP: 0.45,
  PORTAL_COUNTDOWN: 3,
  MAX_PLAYERS: 4,
  MAX_PFP_CHARS: 90000,
  MAX_BULLETS: 260,
  ULT_PER_KILL: 1,
  CONTACT_CD: 0.7,
};

// ------------------------------------------------------------------ utils
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const d2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[(Math.random() * arr.length) | 0];
const TAU = Math.PI * 2;

function circleHitsRect(cx, cy, r, w) {
  const nx = clamp(cx, w.x, w.x + w.w);
  const ny = clamp(cy, w.y, w.y + w.h);
  return d2(cx, cy, nx, ny) < r * r;
}
function roomCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = ''; for (let i = 0; i < 4; i++) s += A[(Math.random() * A.length) | 0];
  return s;
}
function sanitizeName(n) {
  return String(n || '').replace(/[^\w \-_.]/g, '').trim().slice(0, 14) || 'Runner';
}

// ------------------------------------------------------------ run layout
// Soul Knight's shape: a few fight rooms, a boss, a shop, repeat.
function buildLayout() {
  const out = [];
  for (let floor = 0; floor < 3; floor++) {
    for (let i = 0; i < 3; i++) out.push({ kind: 'fight', floor });
    out.push({ kind: 'boss', floor });
    if (floor < 2) out.push({ kind: 'shop', floor });
  }
  return out;
}

// ------------------------------------------------------- arena generation
// Three biomes, one per floor, the way Soul Knight changes the furniture as
// you descend. The biome drives colours, props and hazards on the client.
const BIOMES = ['vault', 'overgrowth', 'furnace'];

// Everything snaps to a 32px grid so a 16px tileset drawn at 2x lines up.
const GRID = 32;
const snap = v => Math.round(v / GRID) * GRID;

function buildArena(index, kind, floor) {
  const big = kind === 'boss';
  const shop = kind === 'shop';
  const w = snap(big ? 1568 : shop ? 1216 : rnd(1184, 1440));
  const h = snap(big ? 1088 : shop ? 832 : rnd(832, 1024));
  const T = GRID;
  const biome = BIOMES[clamp(floor, 0, 2)];

  const walls = [
    { x: 0, y: 0, w, h: T, m: 'edge' }, { x: 0, y: h - T, w, h: T, m: 'edge' },
    { x: 0, y: 0, w: T, h, m: 'edge' }, { x: w - T, y: 0, w: T, h, m: 'edge' },
  ];

  const free = (x, y, pad) => {
    if (x < T + pad || y < T + pad || x > w - T - pad || y > h - T - pad) return false;
    for (const q of walls) if (circleHitsRect(x, y, pad, q)) return false;
    return true;
  };
  const clearOf = (x, y, pw, ph, gap) => {
    for (let j = 4; j < walls.length; j++) {
      const q = walls[j];
      if (x < q.x + q.w + gap && x + pw + gap > q.x && y < q.y + q.h + gap && y + ph + gap > q.y) return false;
    }
    return true;
  };

  // ---- structural cover
  const count = big ? 4 : shop ? 2 : 3 + ((Math.random() * 4) | 0);
  for (let i = 0; i < count; i++) {
    for (let tries = 0; tries < 60; tries++) {
      const pw = snap(rnd(64, big ? 128 : 192)), ph = snap(rnd(64, big ? 128 : 192));
      const x = snap(rnd(T + 96, w - T - 96 - pw)), y = snap(rnd(T + 128, h - T - 96 - ph));
      const cx = x + pw / 2, cy = y + ph / 2;
      if (d2(cx, cy, w / 2, h / 2) < (big ? 340 : 260) ** 2) continue;
      if (d2(cx, cy, w * 0.5, h - 130) < 200 * 200) continue;
      if (!clearOf(x, y, pw, ph, 70)) continue;
      walls.push({ x, y, w: pw, h: ph, m: Math.random() < 0.35 ? 'ruin' : 'block' });
      break;
    }
  }

  // ---- crates: small breakable-looking cover, clustered for cheap detail
  if (!shop) {
    const clusters = 2 + ((Math.random() * 3) | 0);
    for (let c = 0; c < clusters; c++) {
      let bx, by, ok = false;
      for (let t = 0; t < 50 && !ok; t++) {
        bx = rnd(T + 120, w - T - 180); by = rnd(T + 160, h - T - 180);
        ok = clearOf(bx, by, 130, 130, 60) && d2(bx, by, w / 2, h / 2) > 200 * 200;
      }
      if (!ok) continue;
      const n = 1 + ((Math.random() * 3) | 0);
      for (let i = 0; i < n; i++) {
        const x = snap(bx + rnd(0, 96)), y = snap(by + rnd(0, 96));
        if (!clearOf(x, y, GRID, GRID, 12)) continue;
        walls.push({ x, y, w: GRID, h: GRID, m: 'crate' });
      }
    }
  }

  // ---- doors punched into the top wall
  const doorN = 3;
  const doors = [];
  for (let i = 0; i < doorN; i++) doors.push(snap((w * (i + 1)) / (doorN + 1)));

  // ---- floor decals (baked by the client)
  const decals = [];
  for (let i = 0; i < 34; i++) {
    let x, y, ok = false;
    for (let t = 0; t < 30 && !ok; t++) { x = rnd(T, w - T); y = rnd(T, h - T); ok = free(x, y, 10); }
    decals.push({ x: Math.round(x), y: Math.round(y), r: Math.round(rnd(18, 80)), a: +rnd(0, Math.PI).toFixed(2), k: (Math.random() * 4) | 0 });
  }

  // ---- props: flat scenery, no collision.
  // Structural pieces (pipes, grates, stripes) run along the architecture at
  // right angles; organic mess (moss, rubble, puddles) scatters freely.
  const SETS = {
    vault: { hard: ['grate', 'pipe', 'hazard', 'cable', 'bolt'], soft: ['puddle', 'rubble', 'ash'] },
    overgrowth: { hard: ['grate', 'pipe', 'cable'], soft: ['moss', 'root', 'puddle', 'rubble', 'bones'] },
    furnace: { hard: ['pipe', 'hazard', 'bolt', 'grate'], soft: ['seam', 'rubble', 'ash'] },
  };
  const set = SETS[biome];
  const props = [];
  const HALF = Math.PI / 2;

  // structural props laid along wall faces
  const structural = 10 + ((Math.random() * 5) | 0);
  for (let i = 0; i < structural; i++) {
    const q = walls[(Math.random() * walls.length) | 0];
    if (q.m === 'crate') continue;
    const side = (Math.random() * 4) | 0;   // 0 top 1 right 2 bottom 3 left
    const off = 40 + Math.random() * 26;
    let x, y, a;
    if (side === 0) { x = q.x + Math.random() * q.w; y = q.y - off; a = 0; }
    else if (side === 2) { x = q.x + Math.random() * q.w; y = q.y + q.h + off; a = 0; }
    else if (side === 1) { x = q.x + q.w + off; y = q.y + Math.random() * q.h; a = HALF; }
    else { x = q.x - off; y = q.y + Math.random() * q.h; a = HALF; }
    if (!free(x, y, 18)) continue;
    props.push({
      k: pick(set.hard), x: Math.round(x), y: Math.round(y),
      s: +rnd(0.55, 0.85).toFixed(2), a: +a.toFixed(2),
    });
  }

  // a couple of long runs across the room to break up the empty floor
  for (let i = 0; i < 2; i++) {
    const horiz = Math.random() < 0.5;
    const at = horiz ? rnd(T + 120, h - T - 120) : rnd(T + 120, w - T - 120);
    for (let j = 0; j < 6; j++) {
      const x = horiz ? T + 80 + j * ((w - 2 * T - 160) / 5) : at;
      const y = horiz ? at : T + 80 + j * ((h - 2 * T - 160) / 5);
      if (!free(x, y, 20)) continue;
      props.push({ k: 'pipe', x: Math.round(x), y: Math.round(y), s: 0.72, a: horiz ? 0 : +HALF.toFixed(2) });
    }
  }

  // organic mess anywhere
  for (let i = 0; i < 18; i++) {
    let x, y, ok = false;
    for (let t = 0; t < 24 && !ok; t++) { x = rnd(T + 24, w - T - 24); y = rnd(T + 24, h - T - 24); ok = free(x, y, 18); }
    if (!ok) continue;
    props.push({
      k: pick(set.soft), x: Math.round(x), y: Math.round(y),
      s: +rnd(0.6, 1.05).toFixed(2), a: +rnd(0, Math.PI * 2).toFixed(2),
    });
  }

  // ---- wall lamps: the light sources the client draws cones from
  const lamps = [];
  const lampN = big ? 6 : 5;
  for (let i = 0; i < lampN; i++) {
    lamps.push({ x: Math.round((w * (i + 1)) / (lampN + 1)), y: T + 4, dir: 1, s: +rnd(.85, 1.15).toFixed(2) });
  }
  for (let i = 0; i < 3; i++) {
    lamps.push({ x: Math.round(rnd(T + 100, w - T - 100)), y: h - T - 4, dir: -1, s: +rnd(.8, 1.1).toFixed(2) });
  }

  const lights = [];
  for (let i = 0; i < 8; i++) {
    lights.push({ x: Math.round(rnd(T, w - T)), y: Math.round(rnd(T, h - T)), r: Math.round(rnd(190, 340)), h: Math.random() < 0.25 ? 1 : 0 });
  }

  return { w, h, biome, walls, doors, decals, props, lamps, lights, free, spawn: { x: w / 2, y: h - 120 } };
}

// ------------------------------------------------------------------ rooms
const rooms = new Map();

function makeRoom(code) {
  return {
    code, hostId: null, nextId: 1,
    players: new Map(),
    state: 'lobby',            // lobby | run | over | win
    phase: 'fight',            // fight | clear | moving | shop
    layout: null, index: 0, arena: null,
    enemies: [], bullets: [], zones: [], pickups: [], portals: [], shop: [],
    newBullets: [], deadBullets: [],
    boss: null, nextEid: 1, nextBid: 1, nextPid: 1,
    spawnQueue: [], waveT: 0, wave: 0, waves: 0,
    countdown: 0, chosenPortal: null,
    banner: null, bannerT: 0, evq: [],
    stats: { kills: 0, rooms: 0, credits: 0, start: 0 },
    loop: null, lastTick: 0, snapAcc: 0,
    createdAt: Date.now(),
  };
}

function baseMods() {
  return {
    dmg: 1, rate: 1, mag: 1, reload: 1, speed: 1, crit: 0, pierce: 0, vamp: 0,
    cd: 1, ult: 1, shieldRegen: 1, thorns: 0, extra: 0, spread: 0, greed: 1,
    phase: 0, exec: 0,
  };
}

function makePlayer(id, name) {
  return {
    id, name, pfp: null, ws: null, agentId: 'jett',
    x: 0, y: 0, ang: 0,
    hp: 100, maxHp: 100, shield: 50, maxShield: 50, regenT: 0,
    weapon: 'classic', ammo: 12, reloadT: 0, fireT: 0, burstT: 0,
    downed: false, downT: 0, reviveT: 0, out: false,
    invuln: 0, dashT: 0, dashDX: 0, dashDY: 0,
    abCd: 0, ultCharge: 0, ultT: 0, ultKind: null, rebirth: null,
    credits: 0, kills: 0, protocols: {}, choices: null, evq: [],
    pid: null, unlocks: {},
    mods: baseMods(),
    contactCd: 0, flash: 0,
    input: { up: 0, down: 0, left: 0, right: 0, fire: 0, use: 0, ang: 0 },
  };
}

// Permanent upgrades bought between runs. Applied after the agent's base
// stats, before the first room.
function applyUnlocks(room, p) {
  const owned = p.unlocks || {};
  for (const [id, n] of Object.entries(owned)) {
    const u = UNLOCKS[id];
    if (!u || !n) continue;
    if (u.kind === 'stat' && typeof u.apply === 'function') {
      try { u.apply(p, n); } catch (e) { console.error('[unlock]', id, e.message); }
    }
  }
  // Contingency needs the protocol table, so it is resolved here rather than
  // in the catalog.
  if (owned.contingency) {
    const roll = rollProtocols(p)[0];
    if (roll) {
      const proto = PROTOCOLS.find(x => x.id === roll.id);
      if (proto) {
        p.protocols[proto.id] = (p.protocols[proto.id] || 0) + 1;
        proto.apply(p);
        evTo(p, 'protocol', { id: p.id, name: proto.name });
      }
    }
  }
}

function agentUnlocked(p, agentId) {
  if (agentId === FREE_AGENT) return true;
  const entry = UNLOCK_LIST.find(u => u.kind === 'agent' && u.agent === agentId);
  if (!entry) return true;
  return !!(p.unlocks && p.unlocks[entry.id]);
}

function applyAgent(p) {
  const a = AGENTS[p.agentId] || AGENTS.jett;
  p.maxHp = a.hp; p.hp = a.hp;
  p.maxShield = a.shield; p.shield = a.shield;
  p.mods = baseMods();
  p.mods.speed = a.speed;
  for (const [pid, n] of Object.entries(p.protocols)) {
    const proto = PROTOCOLS.find(x => x.id === pid);
    for (let i = 0; i < n; i++) proto.apply(p);
  }
}

// --------------------------------------------------------------- messaging
function send(ws, o) { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(o)); } catch (e) {} } }
function broadcast(room, o) { for (const p of room.players.values()) send(p.ws, o); }
function sendRaw(ws, s) { if (ws && ws.readyState === 1) { try { ws.send(s); } catch (e) {} } }

// Events ride along inside the next snapshot instead of each one becoming its
// own websocket frame. Per-event frames were most of the traffic and the lag.
const EV_CAP = 48;
const EV_NOISY = { shot: 1, dmg: 1 };
function ev(room, kind, data) {
  // cosmetic events are dropped first so a busy frame cannot push a kill or a
  // banner out of the queue
  if (EV_NOISY[kind] && room.evq.length > EV_CAP * 0.6) return;
  const o = data ? Object.assign({ kind }, data) : { kind };
  room.evq.push(o);
  if (room.evq.length > EV_CAP) room.evq.shift();
}
function evTo(p, kind, data) {
  const o = data ? Object.assign({ kind }, data) : { kind };
  p.evq.push(o);
  if (p.evq.length > 16) p.evq.shift();
}
function banner(room, text, sub, tone) {
  room.banner = { text, sub: sub || '', tone: tone || 'gold' };
  room.bannerT = 2.6;
  ev(room, 'banner', room.banner);
}
function roster(room) {
  return {
    t: 'roster', host: room.hostId, state: room.state,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, pfp: p.pfp, agent: p.agentId,
    })),
  };
}

// ================================================================ RUN FLOW
function startRun(room) {
  room.state = 'run';
  room.layout = buildLayout();
  room.index = -1;
  room.stats = { kills: 0, rooms: 0, credits: 0, start: Date.now() };
  for (const p of room.players.values()) {
    p.protocols = {}; p.weapon = 'classic'; p.credits = 120;
    p.downed = false; p.out = false; p.ultCharge = 0; p.kills = 0;
    applyAgent(p);
    applyUnlocks(room, p);          // the meta layer: what carried over
    p.ammo = magSize(p);
  }
  send0(room);
  nextRoom(room);
  if (room.loop) clearInterval(room.loop);
  room.lastTick = Date.now();
  room.loop = setInterval(() => tick(room), 1000 / CFG.TICK_HZ);
}

function send0(room) {
  broadcast(room, { t: 'runstart', total: room.layout.length });
}

function nextRoom(room) {
  room.index++;
  if (room.index >= room.layout.length) return endRun(room, true);

  const slot = room.layout[room.index];
  const arena = buildArena(room.index, slot.kind, slot.floor);
  room.arena = arena;
  room.enemies = []; room.bullets = []; room.zones = []; room.pickups = []; room.portals = []; room.shop = [];
  room.newBullets = []; room.deadBullets = [];
  room.boss = null;
  room.countdown = 0; room.chosenPortal = null;
  room.evq.length = 0;                       // no stale effects in the new room
  room.tickErrors = 0;
  for (const p of room.players.values()) p.evq.length = 0;

  for (const p of room.players.values()) {
    if (p.out) continue;
    p.x = arena.spawn.x + rnd(-70, 70);
    p.y = arena.spawn.y + rnd(-30, 30);
    p.invuln = Math.max(p.invuln, 1.2);
    p.reloadT = 0; p.ammo = magSize(p);
    if (p.downed) { p.downed = false; p.hp = Math.max(1, Math.round(p.maxHp * 0.35)); }
  }

  if (slot.kind === 'shop') {
    room.phase = 'shop';
    buildShop(room);
    spawnPortals(room);
    banner(room, 'SUPPLY POINT', 'spend your credits — E to buy', 'jade');
  } else if (slot.kind === 'boss') {
    room.phase = 'fight';
    spawnBoss(room, slot.floor);
    banner(room, 'VERITY', 'it is very happy to see you', 'blood');
  } else {
    room.phase = 'fight';
    planWaves(room, slot.floor);
    banner(room, `ROOM ${room.index + 1}`, 'clear it', 'gold');
  }

  broadcast(room, {
    t: 'room',
    index: room.index, total: room.layout.length, kind: slot.kind, floor: slot.floor,
    arena: {
      w: arena.w, h: arena.h, biome: arena.biome, walls: arena.walls, doors: arena.doors,
      decals: arena.decals, props: arena.props, lamps: arena.lamps, lights: arena.lights,
    },
  });
}

function endRun(room, won) {
  room.state = won ? 'win' : 'over';
  if (room.loop) { clearInterval(room.loop); room.loop = null; }
  // no more snapshots will carry them, so flush the queue on its own
  if (room.evq.length) { broadcast(room, { t: 'evb', ev: room.evq.slice() }); room.evq.length = 0; }
  for (const p of room.players.values()) p.evq.length = 0;
  const secs = Math.round((Date.now() - room.stats.start) / 1000);
  // Marks are paid for rooms actually cleared, win or lose — a failed run
  // still has to be worth something or early attempts feel wasted.
  const bosses = room.layout
    ? room.layout.slice(0, room.index + 1).filter(x => x.kind === 'boss').length
    : 0;
  for (const p of room.players.values()) {
    if (!p.pid) continue;
    const res = Profiles.award(p.pid, {
      rooms: room.stats.rooms, bosses, won, kills: p.kills,
    });
    p.unlocks = res.profile.unlocks;
    send(p.ws, { t: 'profile', p: Profiles.view(res.profile), gained: res.gained });
  }

  broadcast(room, {
    t: 'runover', won,
    rooms: room.stats.rooms, kills: room.stats.kills, time: secs,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, pfp: p.pfp, agent: p.agentId,
      kills: p.kills, credits: p.credits, weapon: p.weapon,
      protocols: Object.entries(p.protocols).map(([id, n]) => ({ id, n })),
    })),
  });
}

// --------------------------------------------------------------- waves
function planWaves(room, floor) {
  const idx = room.index;
  const budget = 5 + idx * 2.4 + floor * 3;
  const pool = ['grunt', 'rusher', 'drone'];
  if (idx >= 2) pool.push('spitter');
  if (idx >= 5) pool.push('brute');

  room.waves = 2 + (idx > 4 ? 1 : 0);
  room.wave = 0;
  room.spawnQueue = [];
  for (let w = 0; w < room.waves; w++) {
    const list = [];
    let left = Math.round(budget / room.waves) + w;
    while (left > 0) {
      const type = pick(pool);
      const cost = type === 'brute' ? 3 : type === 'spitter' ? 2 : 1;
      if (cost > left && list.length) break;
      list.push(type);
      left -= cost;
    }
    room.spawnQueue.push(list);
  }
  room.waveT = 0.8;
}

function spawnWave(room) {
  const list = room.spawnQueue.shift();
  if (!list) return;
  room.wave++;
  const a = room.arena;
  // The paper's trials found enemies appearing beside the entry, taking health
  // before players could react, and it reading as unfair rather than hard.
  // Keep every spawn clear of the entrance AND of everyone currently alive.
  const living = alivePlayers(room);
  const SAFE = 300;
  for (const type of list) {
    let x, y, ok = false;
    for (let i = 0; i < 80 && !ok; i++) {
      x = rnd(70, a.w - 70); y = rnd(70, a.h - 70);
      ok = a.free(x, y, 30) && d2(x, y, a.spawn.x, a.spawn.y) > 340 * 340;
      if (ok) for (const p of living) {
        if (d2(x, y, p.x, p.y) < SAFE * SAFE) { ok = false; break; }
      }
    }
    if (!ok) {
      // last resort: the point furthest from anyone alive
      let best = null, bestD = -1;
      for (let i = 0; i < 40; i++) {
        const px = rnd(70, a.w - 70), py = rnd(70, a.h - 70);
        if (!a.free(px, py, 30)) continue;
        let d = Infinity;
        for (const p of living) d = Math.min(d, d2(px, py, p.x, p.y));
        if (living.length === 0) d = 1e9;
        if (d > bestD) { bestD = d; best = { x: px, y: py }; }
      }
      x = best ? best.x : a.w / 2;
      y = best ? best.y : a.h / 2;
    }
    const d = ENEMIES[type];
    const scale = 1 + room.index * 0.11;
    room.enemies.push({
      eid: room.nextEid++, type, x, y, ang: 0,
      hp: Math.round(d.hp * scale), maxHp: Math.round(d.hp * scale),
      r: d.r, fireT: rnd(0.4, d.fireCd || 1), flash: 0, markT: 0,
      spawnT: 0.55, vx: 0, vy: 0, wob: rnd(0, TAU), scale,
    });
  }
  ev(room, 'wave', { n: room.wave, of: room.waves });
}

// ------------------------------------------------------------------ boss
function spawnBoss(room, floor) {
  const a = room.arena;
  const tier = floor + 1;
  const hp = Math.round(1100 * tier * (0.75 + 0.25 * room.players.size));
  room.boss = {
    x: a.w / 2, y: a.h * 0.34, vx: 0, vy: 0, ang: Math.PI / 2,
    hp, maxHp: hp, r: 72, tier,
    phase: 1, state: 'idle', stateT: 1.4, spin: 0, flash: 0,
    invuln: 1.2, targetId: null, blink: rnd(2, 5), squash: 0,
    name: tier === 1 ? 'VERITY' : tier === 2 ? 'VERITY MK-II' : 'VERITY PRIME',
  };
  ev(room, 'bossin', { name: room.boss.name, hp, tier });
}

function bossPhaseFor(b) {
  const f = b.hp / b.maxHp;
  return f > 0.66 ? 1 : f > 0.33 ? 2 : 3;
}

function updateBoss(room, dt) {
  const b = room.boss;
  if (!b) return;
  const a = room.arena;
  b.flash = Math.max(0, b.flash - dt * 4);
  b.invuln = Math.max(0, b.invuln - dt);
  b.blink -= dt;
  if (b.blink < -0.14) b.blink = rnd(2.4, 5.5);
  b.squash = Math.max(0, b.squash - dt * 2.4);

  const np = bossPhaseFor(b);
  if (np !== b.phase) {
    b.phase = np;
    b.state = 'roar'; b.stateT = 1.25; b.invuln = 1.25;
    ringBurst(room, b.x, b.y, 26, 220, 14);
    ev(room, 'bossphase', { phase: np });
  }

  const targets = alivePlayers(room);
  if (!targets.length) return;
  let tgt = targets[0], best = Infinity;
  for (const p of targets) {
    const d = d2(b.x, b.y, p.x, p.y);
    if (d < best) { best = d; tgt = p; }
  }
  b.targetId = tgt.id;
  const toT = Math.atan2(tgt.y - b.y, tgt.x - b.x);

  b.stateT -= dt;
  const fast = b.phase === 3 ? 0.68 : b.phase === 2 ? 0.85 : 1;

  switch (b.state) {
    case 'roar':
      b.vx = b.vy = 0;
      if (b.stateT <= 0) { b.state = 'idle'; b.stateT = 0.5; }
      break;

    case 'idle': {
      // drift lazily toward the middle-ish
      const cx = a.w / 2, cy = a.h / 2;
      b.vx += ((cx - b.x) * 0.5 - b.vx) * dt * 1.2;
      b.vy += ((cy - b.y) * 0.5 - b.vy) * dt * 1.2;
      b.ang += (toT - b.ang) * dt * 3;
      if (b.stateT <= 0) {
        const opts = b.phase === 1 ? ['telegraph', 'telegraph', 'spiral']
          : b.phase === 2 ? ['telegraph', 'spiral', 'summon', 'telegraph']
            : ['telegraph', 'spiral', 'rain', 'summon', 'telegraph'];
        b.state = pick(opts);
        b.stateT = b.state === 'telegraph' ? 0.85 * fast
          : b.state === 'spiral' ? 2.6
            : b.state === 'summon' ? 1.1
              : 2.2;
        if (b.state === 'spiral') b.spin = Math.random() * TAU;
        if (b.state === 'rain') b.rain = [];
      }
      break;
    }

    case 'telegraph': {
      b.vx *= Math.pow(0.02, dt); b.vy *= Math.pow(0.02, dt);
      b.ang = toT;
      b.squash = 1;
      if (b.stateT <= 0) {
        b.state = 'charge';
        b.stateT = 1.05;
        const sp = 720 + b.tier * 60 + (b.phase === 3 ? 220 : 0);
        b.vx = Math.cos(toT) * sp;
        b.vy = Math.sin(toT) * sp;
        ev(room, 'bosscharge', {});
      }
      break;
    }

    case 'charge': {
      const speed = Math.hypot(b.vx, b.vy);
      if (b.stateT <= 0 || speed < 90) {
        b.state = 'slam'; b.stateT = 0.35;
        b.vx = b.vy = 0;
      }
      break;
    }

    case 'slam':
      if (b.stateT <= 0) {
        const n = b.phase === 3 ? 26 : b.phase === 2 ? 20 : 14;
        ringBurst(room, b.x, b.y, n, 250, 12);
        ev(room, 'bossslam', { x: Math.round(b.x), y: Math.round(b.y) });
        b.state = 'idle';
        b.stateT = (b.phase === 3 ? 0.5 : 1.0);
      }
      break;

    case 'spiral': {
      b.vx *= Math.pow(0.4, dt); b.vy *= Math.pow(0.4, dt);
      b.spin += dt * (b.phase === 3 ? 3.4 : 2.3);
      b.spiralAcc = (b.spiralAcc || 0) + dt;
      const period = b.phase === 3 ? 0.075 : 0.11;
      while (b.spiralAcc > period) {
        b.spiralAcc -= period;
        const arms = b.phase === 3 ? 3 : 2;
        for (let i = 0; i < arms; i++) {
          const ang = b.spin + (i * TAU) / arms;
          spawnBullet(room, {
            x: b.x + Math.cos(ang) * b.r * 0.8, y: b.y + Math.sin(ang) * b.r * 0.8,
            vx: Math.cos(ang) * 250, vy: Math.sin(ang) * 250,
            dmg: 12, team: 1, r: 8, kind: 2, life: 5,
          });
        }
      }
      if (b.stateT <= 0) { b.state = 'idle'; b.stateT = 0.8 * fast; }
      break;
    }

    case 'summon': {
      b.vx = b.vy = 0;
      if (b.stateT <= 0) {
        const n = 2 + b.tier;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * TAU;
          const x = clamp(b.x + Math.cos(ang) * 150, 60, a.w - 60);
          const y = clamp(b.y + Math.sin(ang) * 150, 60, a.h - 60);
          room.enemies.push({
            eid: room.nextEid++, type: 'grin', x, y, ang: 0,
            hp: 30 * b.tier, maxHp: 30 * b.tier, r: 15,
            fireT: 0.8, flash: 0, markT: 0, spawnT: 0.5, vx: 0, vy: 0,
            wob: rnd(0, TAU), scale: b.tier,
          });
        }
        ev(room, 'bosssummon', {});
        b.state = 'idle'; b.stateT = 0.7;
      }
      break;
    }

    case 'rain': {
      b.vx *= Math.pow(0.3, dt); b.vy *= Math.pow(0.3, dt);
      b.rainAcc = (b.rainAcc || 0) + dt;
      while (b.rainAcc > 0.32) {
        b.rainAcc -= 0.32;
        const t = pick(targets);
        const x = clamp(t.x + rnd(-140, 140), 60, a.w - 60);
        const y = clamp(t.y + rnd(-140, 140), 60, a.h - 60);
        addZone(room, { x, y, r: 78, kind: 'mark', t: 1.15, dmg: 22, team: 1 });
      }
      if (b.stateT <= 0) { b.state = 'idle'; b.stateT = 0.9 * fast; }
      break;
    }
  }

  // integrate + bounce off the arena walls
  b.x += b.vx * dt; b.y += b.vy * dt;
  const R = b.r;
  if (b.x < R + 34) { b.x = R + 34; b.vx = Math.abs(b.vx) * 0.55; b.squash = 1; }
  if (b.x > a.w - R - 34) { b.x = a.w - R - 34; b.vx = -Math.abs(b.vx) * 0.55; b.squash = 1; }
  if (b.y < R + 34) { b.y = R + 34; b.vy = Math.abs(b.vy) * 0.55; b.squash = 1; }
  if (b.y > a.h - R - 34) { b.y = a.h - R - 34; b.vy = -Math.abs(b.vy) * 0.55; b.squash = 1; }

  // rolling into someone hurts
  if (b.state === 'charge') {
    for (const p of targets) {
      if (p.invuln > 0 || p.contactCd > 0) continue;
      if (d2(b.x, b.y, p.x, p.y) < (b.r + CFG.PLAYER_R) ** 2) {
        damagePlayer(room, p, 26 + b.tier * 4, b.x, b.y);
        p.contactCd = CFG.CONTACT_CD;
        const ang = Math.atan2(p.y - b.y, p.x - b.x);
        p.kbX = Math.cos(ang) * 520; p.kbY = Math.sin(ang) * 520;
      }
    }
  }
}

function ringBurst(room, x, y, n, speed, dmg) {
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * TAU + Math.random() * 0.1;
    spawnBullet(room, {
      x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      dmg, team: 1, r: 9, kind: 2, life: 5,
    });
  }
}

// --------------------------------------------------------------- bullets
function spawnBullet(room, b) {
  if (room.bullets.length >= CFG.MAX_BULLETS) return;
  b.life = b.life || 2.2;
  b.hits = null;
  b.pierce = b.pierce || 0;
  b.bid = room.nextBid++;
  room.bullets.push(b);
  room.newBullets.push(b);
}

// every removal is announced so the client can drop its copy
function killBullet(room, i) {
  const b = room.bullets[i];
  room.bullets.splice(i, 1);
  room.deadBullets.push(b.bid);
  if (room.deadBullets.length > 400) room.deadBullets.shift();
}

function updateBullets(room, dt) {
  const a = room.arena;
  for (let i = room.bullets.length - 1; i >= 0; i--) {
    const b = room.bullets[i];
    b.life -= dt;
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.life <= 0 || b.x < 0 || b.y < 0 || b.x > a.w || b.y > a.h) { killBullet(room, i); continue; }

    let hitWall = false;
    for (const w of a.walls) if (circleHitsRect(b.x, b.y, b.r, w)) { hitWall = true; break; }
    if (hitWall) { killBullet(room, i); continue; }

    if (b.team === 0) {
      // player bullet -> enemies and boss
      let done = false;
      for (const e of room.enemies) {
        if (e.spawnT > 0) continue;
        if (d2(b.x, b.y, e.x, e.y) < (b.r + e.r) ** 2) {
          if (b.hits && b.hits.includes(e.eid)) continue;
          hitEnemy(room, e, b);
          if (b.pierce > 0) { b.pierce--; (b.hits = b.hits || []).push(e.eid); }
          else { done = true; }
          break;
        }
      }
      if (!done && room.boss && room.boss.invuln <= 0 &&
        d2(b.x, b.y, room.boss.x, room.boss.y) < (b.r + room.boss.r) ** 2) {
        hitBoss(room, b);
        if (b.pierce > 0) b.pierce--; else done = true;
      }
      if (done) { killBullet(room, i); continue; }
    } else {
      for (const p of room.players.values()) {
        if (p.out || p.downed || p.invuln > 0) continue;
        if (d2(b.x, b.y, p.x, p.y) < (b.r + CFG.PLAYER_R) ** 2) {
          damagePlayer(room, p, b.dmg, b.x, b.y);
          killBullet(room, i);
          break;
        }
      }
    }
  }
}

function hitEnemy(room, e, b) {
  const shooter = room.players.get(b.owner);
  let dmg = b.dmg;
  let crit = false;
  if (shooter) {
    if (Math.random() < shooter.mods.crit) { dmg *= 2; crit = true; }
    if (shooter.mods.exec && e.hp / e.maxHp < 0.3) dmg *= 1 + shooter.mods.exec;
    if (crit && shooter.mods.vamp) healPlayer(shooter, shooter.mods.vamp);
  }
  if (e.markT > 0) dmg *= 1.3;
  dmg = Math.round(dmg);
  e.hp -= dmg;
  e.flash = 1;
  e.dmgAcc = (e.dmgAcc || 0) + dmg;
  if (crit) e.critAcc = 1;
  if (e.hp <= 0) killEnemy(room, e, shooter);
}

function hitBoss(room, b) {
  const shooter = room.players.get(b.owner);
  const bs = room.boss;
  let dmg = b.dmg;
  let crit = false;
  if (shooter) {
    if (Math.random() < shooter.mods.crit) { dmg *= 2; crit = true; }
    if (shooter.mods.exec && bs.hp / bs.maxHp < 0.3) dmg *= 1 + shooter.mods.exec;
    if (crit && shooter.mods.vamp) healPlayer(shooter, shooter.mods.vamp);
  }
  dmg = Math.round(dmg);
  bs.hp -= dmg;
  bs.flash = 1;
  bs.dmgAcc = (bs.dmgAcc || 0) + dmg;
  if (crit) bs.critAcc = 1;
  if (bs.hp <= 0) {
    if (bs.dmgAcc) {
      ev(room, 'dmg', { x: Math.round(bs.x), y: Math.round(bs.y - bs.r), v: Math.round(bs.dmgAcc), c: bs.critAcc ? 1 : 0 });
      bs.dmgAcc = 0;
    }
    room.boss = null;
    ev(room, 'bossdead', { x: Math.round(bs.x), y: Math.round(bs.y) });
    banner(room, 'VERITY DOWN', 'it stopped smiling', 'jade');
    for (const p of room.players.values()) {
      p.credits += Math.round(220 * bs.tier * p.mods.greed);
      p.ultCharge = Math.min(ultMax(p), p.ultCharge + 4);
    }
  }
}

function killEnemy(room, e, killer) {
  const i = room.enemies.indexOf(e);
  if (i >= 0) room.enemies.splice(i, 1);
  room.stats.kills++;
  const d = ENEMIES[e.type];
  const worth = d ? d.credits : 8;
  if (killer) {
    killer.kills++;
    killer.credits += Math.round(worth * killer.mods.greed);
    killer.ultCharge = Math.min(ultMax(killer), killer.ultCharge + CFG.ULT_PER_KILL * killer.mods.ult);
  }
  // flush the damage that killed it so the number still shows
  if (e.dmgAcc) {
    ev(room, 'dmg', { x: Math.round(e.x), y: Math.round(e.y - e.r), v: Math.round(e.dmgAcc), c: e.critAcc ? 1 : 0 });
    e.dmgAcc = 0; e.critAcc = 0;
  }
  ev(room, 'die', { x: Math.round(e.x), y: Math.round(e.y), c: d ? d.color : '#e6b450' });
  if (Math.random() < 0.14) {
    room.pickups.push({ pid: room.nextPid++, type: 'heal', x: e.x, y: e.y, val: 22 });
  }
}

// --------------------------------------------------------------- enemies
function updateEnemies(room, dt) {
  const a = room.arena;
  const targets = alivePlayers(room);

  for (const e of room.enemies) {
    e.flash = Math.max(0, e.flash - dt * 4);
    e.markT = Math.max(0, e.markT - dt);
    if (e.spawnT > 0) { e.spawnT -= dt; continue; }
    if (!targets.length) continue;

    const d = ENEMIES[e.type] || { speed: 120, r: 15, fireCd: 1.4, range: 500, keep: 280, contact: 0, bullet: { dmg: 9, speed: 320, r: 5 } };

    let t = targets[0], best = Infinity;
    for (const p of targets) { const q = d2(e.x, e.y, p.x, p.y); if (q < best) { best = q; t = p; } }
    const dist = Math.sqrt(best);
    e.ang = Math.atan2(t.y - e.y, t.x - e.x);

    // ---- movement
    let mx = 0, my = 0;
    if (e.type === 'grin') {                       // boss minions bob toward you
      e.wob += dt * 3;
      mx = Math.cos(e.ang); my = Math.sin(e.ang);
      if (dist < 220) { mx *= -0.4; my *= -0.4; }
      mx += Math.cos(e.wob) * 0.5; my += Math.sin(e.wob) * 0.5;
    } else if (d.keep && dist < d.keep) {          // shooters back off
      mx = -Math.cos(e.ang); my = -Math.sin(e.ang);
    } else if (d.keep && dist > d.keep + 120) {
      mx = Math.cos(e.ang); my = Math.sin(e.ang);
    } else if (!d.keep) {
      mx = Math.cos(e.ang); my = Math.sin(e.ang);
    }
    if (d.strafe) { e.wob += dt * 2.2; mx += -Math.sin(e.ang) * Math.cos(e.wob) * 0.9; my += Math.cos(e.ang) * Math.cos(e.wob) * 0.9; }

    const ml = Math.hypot(mx, my) || 1;
    const sp = (e.type === 'grin' ? 130 : d.speed);
    moveCircle(a, e, (mx / ml) * sp * dt, (my / ml) * sp * dt, e.r);

    // ---- contact damage
    if (d.contact && dist < e.r + CFG.PLAYER_R + 2) {
      if (t.contactCd <= 0 && t.invuln <= 0) {
        damagePlayer(room, t, d.contact, e.x, e.y);
        t.contactCd = CFG.CONTACT_CD;
      }
    }

    // ---- shooting
    const fireCd = e.type === 'grin' ? 1.5 : d.fireCd;
    if (fireCd) {
      e.fireT -= dt;
      if (e.fireT <= 0 && dist < (d.range || 520) && hasLine(a, e.x, e.y, t.x, t.y)) {
        e.fireT = fireCd * rnd(0.85, 1.15);
        const bl = d.bullet || { dmg: 9, speed: 330, r: 6 };
        const n = d.spread || 1;
        for (let i = 0; i < n; i++) {
          const off = (i - (n - 1) / 2) * 0.16;
          const ang = e.ang + off + rnd(-0.05, 0.05);
          spawnBullet(room, {
            x: e.x + Math.cos(ang) * (e.r + 6), y: e.y + Math.sin(ang) * (e.r + 6),
            vx: Math.cos(ang) * bl.speed, vy: Math.sin(ang) * bl.speed,
            dmg: bl.dmg, team: 1, r: bl.r, kind: e.type === 'grin' ? 2 : 1, life: 4,
          });
        }
      }
    }
  }
}

function hasLine(a, x1, y1, x2, y2) {
  const steps = 10;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
    for (const w of a.walls) if (x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h) return false;
  }
  return true;
}

function moveCircle(a, o, dx, dy, r) {
  o.x += dx;
  for (const w of a.walls) {
    if (circleHitsRect(o.x, o.y, r, w)) { if (dx > 0) o.x = w.x - r; else if (dx < 0) o.x = w.x + w.w + r; }
  }
  o.y += dy;
  for (const w of a.walls) {
    if (circleHitsRect(o.x, o.y, r, w)) { if (dy > 0) o.y = w.y - r; else if (dy < 0) o.y = w.y + w.h + r; }
  }
  o.x = clamp(o.x, r, a.w - r);
  o.y = clamp(o.y, r, a.h - r);
}

// --------------------------------------------------------------- players
const alivePlayers = room => [...room.players.values()].filter(p => !p.out && !p.downed);
const magSize = p => Math.round(WEAPONS[p.weapon].mag * p.mods.mag);
const ultMax = p => (AGENTS[p.agentId] || AGENTS.jett).ult.charge;

function healPlayer(p, v) { p.hp = Math.min(p.maxHp, p.hp + v); }

function damagePlayer(room, p, dmg, sx, sy) {
  if (p.invuln > 0 || p.downed || p.out) return;
  p.regenT = CFG.SHIELD_DELAY;
  p.flash = 1;
  let left = dmg;
  if (p.shield > 0) {
    const absorbed = Math.min(p.shield, left);
    p.shield -= absorbed; left -= absorbed;
  }
  p.hp -= left;
  ev(room, 'phit', { id: p.id, x: Math.round(p.x), y: Math.round(p.y), v: dmg });

  if (p.mods.thorns) {
    const base = Math.atan2(p.y - sy, p.x - sx);
    for (let i = 0; i < 6; i++) {
      const ang = base + (i - 2.5) * 0.28;
      spawnBullet(room, {
        x: p.x, y: p.y, vx: Math.cos(ang) * 620, vy: Math.sin(ang) * 620,
        dmg: 9 * p.mods.thorns, team: 0, owner: p.id, r: 4, kind: 0, life: 0.9,
      });
    }
  }

  if (p.hp <= 0) {
    if (p.rebirth) {                      // EMBER's ultimate
      p.x = p.rebirth.x; p.y = p.rebirth.y;
      p.hp = p.maxHp; p.shield = p.maxShield; p.invuln = 1.6;
      p.rebirth = null;
      ev(room, 'rebirth', { id: p.id, x: Math.round(p.x), y: Math.round(p.y) });
      return;
    }
    p.hp = 0;
    p.downed = true;
    p.downT = CFG.DOWN_TIME;
    p.reviveT = 0;
    ev(room, 'down', { id: p.id, name: p.name });
  }
}

function updatePlayers(room, dt) {
  const a = room.arena;
  for (const p of room.players.values()) {
    if (p.out) continue;
    p.flash = Math.max(0, p.flash - dt * 4);
    p.contactCd = Math.max(0, p.contactCd - dt);
    p.invuln = Math.max(0, p.invuln - dt);
    p.abCd = Math.max(0, p.abCd - dt);
    p.ang = p.input.ang;

    if (p.ultT > 0) {
      p.ultT -= dt;
      if (p.ultT <= 0) { p.ultKind = null; ev(room, 'ultend', { id: p.id }); }
    }
    if (p.rebirth) {
      p.rebirth.t -= dt;
      if (p.rebirth.t <= 0) p.rebirth = null;
    }

    // ---- downed
    if (p.downed) {
      p.downT -= dt;
      let reviver = null;
      for (const o of room.players.values()) {
        if (o === p || o.downed || o.out) continue;
        if (d2(o.x, o.y, p.x, p.y) < CFG.REVIVE_RANGE * CFG.REVIVE_RANGE) { reviver = o; break; }
      }
      if (reviver) {
        p.reviveT += dt;
        if (p.reviveT >= CFG.REVIVE_TIME) {
          p.downed = false;
          p.hp = Math.round(p.maxHp * CFG.REVIVE_HP);
          p.shield = 0; p.regenT = CFG.SHIELD_DELAY;
          p.invuln = 1.5;
          ev(room, 'revived', { id: p.id, name: p.name, by: reviver.name });
        }
      } else {
        p.reviveT = Math.max(0, p.reviveT - dt * 0.6);
      }
      if (p.downT <= 0) {
        p.out = true;
        ev(room, 'out', { id: p.id, name: p.name });
      }
      continue;
    }

    // ---- shield regen (Soul Knight's armour rule)
    if (p.regenT > 0) p.regenT -= dt;
    else if (p.shield < p.maxShield) {
      p.shield = Math.min(p.maxShield, p.shield + CFG.SHIELD_RATE * p.mods.shieldRegen * dt);
    }

    // ---- movement
    let mx = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
    let my = (p.input.down ? 1 : 0) - (p.input.up ? 1 : 0);
    const ml = Math.hypot(mx, my) || 1;
    let vx = (mx / ml) * CFG.BASE_SPEED * p.mods.speed;
    let vy = (my / ml) * CFG.BASE_SPEED * p.mods.speed;
    if (p.dashT > 0) {
      p.dashT -= dt;
      vx = p.dashDX * CFG.DASH_SPEED;
      vy = p.dashDY * CFG.DASH_SPEED;
    }
    if (p.kbX) { vx += p.kbX; p.kbX *= Math.pow(0.02, dt); if (Math.abs(p.kbX) < 4) p.kbX = 0; }
    if (p.kbY) { vy += p.kbY; p.kbY *= Math.pow(0.02, dt); if (Math.abs(p.kbY) < 4) p.kbY = 0; }
    moveCircle(a, p, vx * dt, vy * dt, CFG.PLAYER_R);

    // ---- shooting
    const W = WEAPONS[p.weapon];
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) { p.ammo = magSize(p); ev(room, 'reloaded', { id: p.id }); }
    }
    p.fireT = Math.max(0, p.fireT - dt);
    const wantsFire = p.input.fire && (W.auto || !p.firedThisPress);
    if (wantsFire && p.reloadT <= 0 && p.fireT <= 0) {
      if (p.ammo <= 0) startReload(room, p);
      else { fire(room, p); p.firedThisPress = true; }
    }
    if (!p.input.fire) p.firedThisPress = false;

    // ---- pickups
    for (let i = room.pickups.length - 1; i >= 0; i--) {
      const k = room.pickups[i];
      if (d2(p.x, p.y, k.x, k.y) > 34 * 34) continue;
      if (k.type === 'heal') { healPlayer(p, k.val); ev(room, 'pick', { id: p.id, type: 'heal', v: k.val }); }
      else if (k.type === 'credit') { p.credits += k.val; ev(room, 'pick', { id: p.id, type: 'credit', v: k.val }); }
      else if (k.type === 'weapon') {
        const old = p.weapon;
        p.weapon = k.wep; p.ammo = magSize(p); p.reloadT = 0;
        ev(room, 'pick', { id: p.id, type: 'weapon', w: k.wep });
        k.type = 'weapon'; k.wep = old; k.x = p.x + rnd(-40, 40); k.y = p.y + rnd(-40, 40);
        continue;                      // swap: the old gun stays on the floor
      }
      room.pickups.splice(i, 1);
    }
  }
}

function startReload(room, p) {
  if (p.reloadT > 0 || p.ammo >= magSize(p)) return;
  p.reloadT = WEAPONS[p.weapon].reload * p.mods.reload;
  ev(room, 'reload', { id: p.id, t: +p.reloadT.toFixed(2) });
}

function fire(room, p) {
  const W = WEAPONS[p.weapon];
  const blade = p.ultKind === 'blade';
  const rate = (60 / W.rpm) / (p.mods.rate * (blade ? 2 : 1));
  p.fireT = rate;
  p.ammo--;

  const spread = W.spread + p.mods.spread;
  const shots = (W.pellets || 1) + p.mods.extra;
  const dmg = W.dmg * p.mods.dmg;
  const pierce = (W.pierce || 0) + p.mods.pierce + (blade ? 2 : 0);

  for (let i = 0; i < shots; i++) {
    const ang = p.ang + rnd(-spread, spread);
    spawnBullet(room, {
      x: p.x + Math.cos(p.ang) * (CFG.PLAYER_R + 8),
      y: p.y + Math.sin(p.ang) * (CFG.PLAYER_R + 8),
      vx: Math.cos(ang) * W.speed, vy: Math.sin(ang) * W.speed,
      dmg, team: 0, owner: p.id, r: blade ? 7 : (W.dmg > 60 ? 6 : 4),
      kind: blade ? 3 : 0, pierce, life: 2.2,
    });
  }
  ev(room, 'shot', { id: p.id, x: Math.round(p.x), y: Math.round(p.y), a: +p.ang.toFixed(2), k: blade ? 3 : 0 });
  if (p.ammo <= 0) startReload(room, p);
}

// ------------------------------------------------------------- abilities
function useAbility(room, p) {
  if (p.abCd > 0 || p.downed || p.out) return;
  const A = AGENTS[p.agentId];
  p.abCd = A.ability.cd * p.mods.cd;
  if (p.mods.phase) p.invuln = Math.max(p.invuln, 1.0);

  switch (p.agentId) {
    case 'jett': {
      let dx = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
      let dy = (p.input.down ? 1 : 0) - (p.input.up ? 1 : 0);
      if (!dx && !dy) { dx = Math.cos(p.ang); dy = Math.sin(p.ang); }
      const l = Math.hypot(dx, dy) || 1;
      p.dashDX = dx / l; p.dashDY = dy / l;
      p.dashT = CFG.DASH_TIME;
      p.invuln = Math.max(p.invuln, 0.45);
      break;
    }
    case 'sage': {
      for (const o of room.players.values()) {
        if (o.out || o.downed) continue;
        if (d2(o.x, o.y, p.x, p.y) < 240 * 240) healPlayer(o, 42);
      }
      addZone(room, { x: p.x, y: p.y, r: 240, kind: 'heal', t: 0.7 });
      break;
    }
    case 'sova': {
      for (const e of room.enemies) e.markT = 6;
      addZone(room, { x: p.x, y: p.y, r: 520, kind: 'recon', t: 0.6 });
      break;
    }
    case 'phoenix': {
      const ang = p.ang;
      for (let i = -2; i <= 2; i++) {
        addZone(room, {
          x: p.x + Math.cos(ang) * 110 - Math.sin(ang) * i * 52,
          y: p.y + Math.sin(ang) * 110 + Math.cos(ang) * i * 52,
          r: 46, kind: 'fire', t: 6, dmg: 26, owner: p.id, tick: 0,
        });
      }
      break;
    }
  }
  ev(room, 'ability', { id: p.id, agent: p.agentId, x: Math.round(p.x), y: Math.round(p.y), a: +p.ang.toFixed(2) });
}

function useUlt(room, p) {
  if (p.downed || p.out) return;
  if (p.ultCharge < ultMax(p)) return;
  p.ultCharge = 0;
  const A = AGENTS[p.agentId];

  switch (p.agentId) {
    case 'jett': p.ultKind = 'blade'; p.ultT = 7; break;
    case 'sage': {
      for (const o of room.players.values()) {
        if (o.downed) {
          o.downed = false; o.hp = Math.round(o.maxHp * 0.5); o.invuln = 1.6;
          ev(room, 'revived', { id: o.id, name: o.name, by: p.name });
        }
        if (!o.out) o.shield = o.maxShield;
      }
      break;
    }
    case 'sova': {
      // Three beams that sweep outward over time. This used to be 78 setTimeout
      // calls each pushing a zone — they piled up, leaked across rooms and tanked
      // the frame rate. It is three entities now, advanced by the tick.
      for (let k = 0; k < 3; k++) {
        addZone(room, {
          kind: 'beam', x: p.x, y: p.y, ang: p.ang + (k - 1) * 0.42,
          len: 900, prog: 0, dur: 0.55, t: 0.85, r: 34,
          dmg: 46, owner: p.id, hit: [],
        });
      }
      break;
    }
    case 'phoenix': p.rebirth = { x: p.x, y: p.y, t: 10 }; break;
  }
  ev(room, 'ult', { id: p.id, name: A.ult.name, agent: p.agentId });
  banner(room, A.ult.name.toUpperCase(), p.name, 'violet');
}

// Hard cap so no ability can flood the room with effects.
const ZONE_CAP = 64;
function addZone(room, z) {
  if (room.zones.length >= ZONE_CAP) room.zones.shift();
  room.zones.push(z);
}

function updateZones(room, dt) {
  for (let i = room.zones.length - 1; i >= 0; i--) {
    const z = room.zones[i];
    z.t -= dt;

    if (z.kind === 'beam') {
      const from = z.prog * z.len;
      z.prog = Math.min(1, z.prog + dt / z.dur);
      const to = z.prog * z.len;
      if (to > from) {
        // damage anything the leading edge crossed this frame, once each
        const cs = Math.cos(z.ang), sn = Math.sin(z.ang);
        const list = room.enemies.slice();        // killEnemy mutates the live array
        for (const e of list) {
          if (e.hp <= 0 || e.spawnT > 0 || z.hit.includes(e.eid)) continue;
          const proj = (e.x - z.x) * cs + (e.y - z.y) * sn;
          if (proj < from - 40 || proj > to + 20) continue;
          const perp = Math.abs(-(e.x - z.x) * sn + (e.y - z.y) * cs);
          if (perp > z.r + e.r) continue;
          z.hit.push(e.eid);
          hitEnemy(room, e, { dmg: z.dmg, owner: z.owner });
        }
        const b = room.boss;
        if (b && b.invuln <= 0 && !z.hitBoss) {
          const proj = (b.x - z.x) * cs + (b.y - z.y) * sn;
          const perp = Math.abs(-(b.x - z.x) * sn + (b.y - z.y) * cs);
          if (proj >= from - 40 && proj <= to + 20 && perp < z.r + b.r) {
            z.hitBoss = 1;
            hitBoss(room, { dmg: z.dmg, owner: z.owner });
          }
        }
      }
    } else if (z.kind === 'fire' || z.kind === 'fury') {
      z.tick -= dt;
      if (z.tick <= 0) {
        z.tick = z.once ? 999 : 0.5;
        const list = room.enemies.slice();        // killEnemy mutates the live array
        for (const e of list) {
          if (e.hp <= 0 || e.spawnT > 0) continue;
          if (d2(e.x, e.y, z.x, z.y) < (z.r + e.r) ** 2) {
            hitEnemy(room, e, { dmg: z.dmg, owner: z.owner });
          }
        }
        if (room.boss && room.boss.invuln <= 0 && d2(room.boss.x, room.boss.y, z.x, z.y) < (z.r + room.boss.r) ** 2) {
          hitBoss(room, { dmg: z.dmg, owner: z.owner });
        }
        if (z.kind === 'fire') {
          const o = room.players.get(z.owner);
          if (o && !o.downed && d2(o.x, o.y, z.x, z.y) < z.r * z.r) healPlayer(o, 4);
        }
      }
    } else if (z.kind === 'mark' && z.t <= 0) {
      // VERITY's telegraphed ground slam finally lands
      for (const p of room.players.values()) {
        if (p.out || p.downed || p.invuln > 0) continue;
        if (d2(p.x, p.y, z.x, z.y) < z.r * z.r) damagePlayer(room, p, z.dmg, z.x, z.y);
      }
      ev(room, 'boom', { x: Math.round(z.x), y: Math.round(z.y), r: z.r });
    }
    if (z.t <= 0) room.zones.splice(i, 1);
  }
}

// ------------------------------------------------------- clear / portals
const REWARDS = ['protocol', 'credits', 'heal', 'weapon'];

function spawnPortals(room) {
  const a = room.arena;
  const kinds = [];
  if (room.phase === 'shop') kinds.push('none');
  else {
    const pool = REWARDS.slice();
    const n = 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) kinds.push(pool.splice((Math.random() * pool.length) | 0, 1)[0]);
  }
  // portals sit in the doors cut into the top wall
  const slots = a.doors.slice();
  const chosen = [];
  if (kinds.length === 1) chosen.push(slots[1]);
  else if (kinds.length === 2) { chosen.push(slots[0], slots[2]); }
  else chosen.push(...slots);
  room.portals = kinds.map((kind, i) => ({ i, kind, x: chosen[i], y: 108 }));
}

function roomCleared(room) {
  if (room.phase !== 'fight') return false;
  return room.enemies.length === 0 && !room.boss && room.spawnQueue.length === 0;
}

function onCleared(room) {
  room.phase = 'clear';
  room.stats.rooms++;
  spawnPortals(room);
  for (const p of room.players.values()) {
    if (p.out) continue;
    p.credits += 30;
    if (p.downed) { p.downed = false; p.hp = Math.round(p.maxHp * 0.3); ev(room, 'revived', { id: p.id, name: p.name, by: 'the lull' }); }
  }
  banner(room, 'ROOM CLEAR', 'pick a door', 'jade');
  ev(room, 'clear', {});
}

function grantReward(room, kind) {
  if (kind === 'protocol') {
    for (const p of room.players.values()) {
      if (p.out) continue;
      p.choices = rollProtocols(p);
    }
  } else if (kind === 'credits') {
    for (const p of room.players.values()) {
      if (!p.out) p.credits += Math.round(rnd(120, 200) * p.mods.greed);
    }
  } else if (kind === 'heal') {
    for (const p of room.players.values()) {
      if (p.out) continue;
      healPlayer(p, Math.round(p.maxHp * 0.4));
      p.shield = p.maxShield;
    }
  } else if (kind === 'weapon') {
    room.pendingWeapon = true;
  }
}

function rollProtocols(p) {
  const avail = PROTOCOLS.filter(x => (p.protocols[x.id] || 0) < x.max);
  const out = [];
  const pool = avail.slice();
  while (out.length < 3 && pool.length) {
    // lower rarity shows up more often
    const weights = pool.map(x => (x.rarity === 1 ? 5 : x.rarity === 2 ? 3 : 1.4));
    let total = weights.reduce((a, b) => a + b, 0), r = Math.random() * total, k = 0;
    while (r > weights[k]) { r -= weights[k]; k++; }
    out.push(pool.splice(k, 1)[0]);
  }
  return out.map(x => ({ id: x.id, name: x.name, blurb: x.blurb, rarity: x.rarity }));
}

function buildShop(room) {
  const a = room.arena;
  const tier = room.layout[room.index].floor + 1;
  const guns = WEAPON_LIST.filter(w => w.tier > 0 && w.tier <= tier + 1);
  const g1 = pick(guns), g2 = pick(guns.filter(g => g.id !== g1.id)) || g1;
  room.shop = [
    { i: 0, x: a.w * 0.30, y: a.h * 0.45, kind: 'weapon', wep: g1.id, name: g1.name, blurb: g1.blurb, cost: g1.cost, sold: false },
    { i: 1, x: a.w * 0.50, y: a.h * 0.45, kind: 'weapon', wep: g2.id, name: g2.name, blurb: g2.blurb, cost: g2.cost, sold: false },
    { i: 2, x: a.w * 0.70, y: a.h * 0.45, kind: 'protocol', name: 'Protocol Cache', blurb: 'Choose one of three upgrades', cost: 260, sold: false },
    { i: 3, x: a.w * 0.40, y: a.h * 0.68, kind: 'heal', name: 'Med Kit', blurb: 'Full health and shield', cost: 180, sold: false },
    { i: 4, x: a.w * 0.60, y: a.h * 0.68, kind: 'shield', name: 'Plate Carrier', blurb: '+25 max shield, permanent', cost: 300, sold: false },
  ];
}

function tryBuy(room, p) {
  if (room.phase !== 'shop') return;
  for (const s of room.shop) {
    if (s.sold) continue;
    if (d2(p.x, p.y, s.x, s.y) > 64 * 64) continue;
    if (p.credits < s.cost) { evTo(p, 'nope', { m: 'Not enough credits' }); return; }
    p.credits -= s.cost;
    s.sold = true;
    if (s.kind === 'weapon') { p.weapon = s.wep; p.ammo = magSize(p); p.reloadT = 0; }
    else if (s.kind === 'protocol') p.choices = rollProtocols(p);
    else if (s.kind === 'heal') { p.hp = p.maxHp; p.shield = p.maxShield; }
    else if (s.kind === 'shield') { p.maxShield += 25; p.shield = p.maxShield; }
    ev(room, 'bought', { id: p.id, name: s.name });
    return;
  }
}

function updatePortals(room, dt) {
  if (room.phase !== 'clear' && room.phase !== 'shop') return;
  if (room.countdown > 0) {
    room.countdown -= dt;
    if (room.countdown <= 0) {
      const kind = room.chosenPortal;
      if (kind && kind !== 'none') grantReward(room, kind);
      nextRoom(room);
      if (room.pendingWeapon) {
        room.pendingWeapon = false;
        const tier = Math.min(3, 1 + Math.floor(room.index / 4));
        const guns = WEAPON_LIST.filter(w => w.tier > 0 && w.tier <= tier + 1);
        const g = pick(guns);
        room.pickups.push({ pid: room.nextPid++, type: 'weapon', wep: g.id, x: room.arena.w / 2, y: room.arena.h / 2 });
      }
    }
    return;
  }
  for (const p of room.players.values()) {
    if (p.out || p.downed) continue;
    for (const pt of room.portals) {
      if (d2(p.x, p.y, pt.x, pt.y) < 54 * 54) {
        room.countdown = CFG.PORTAL_COUNTDOWN;
        room.chosenPortal = pt.kind;
        ev(room, 'portal', { kind: pt.kind, by: p.name });
        return;
      }
    }
  }
}

// ------------------------------------------------------------------ tick
// One bad frame must never take the whole server down with it — an exception
// inside setInterval is an unhandled throw, which would kill every lobby.
function tick(room) {
  try {
    tickInner(room);
  } catch (err) {
    console.error(`[tick] room ${room.code} frame failed:`, err && err.stack || err);
    room.tickErrors = (room.tickErrors || 0) + 1;
    if (room.tickErrors > 60) {
      console.error(`[tick] room ${room.code} is wedged, ending the run`);
      try { endRun(room, false); } catch (e) { /* nothing left to do */ }
    }
  }
}

function tickInner(room) {
  const now = Date.now();
  let dt = (now - room.lastTick) / 1000;
  room.lastTick = now;
  if (dt > 0.2) dt = 0.2;
  if (!room.arena) return;

  if (room.bannerT > 0) { room.bannerT -= dt; if (room.bannerT <= 0) room.banner = null; }

  updatePlayers(room, dt);
  updateEnemies(room, dt);
  updateBoss(room, dt);
  updateBullets(room, dt);
  updateZones(room, dt);
  updatePortals(room, dt);

  if (room.phase === 'fight' && room.spawnQueue.length && room.enemies.length === 0) {
    room.waveT -= dt;
    if (room.waveT <= 0) { spawnWave(room); room.waveT = 1.4; }
  }
  if (roomCleared(room)) onCleared(room);

  // everyone down or out = run over
  const inPlay = [...room.players.values()].filter(p => !p.out);
  if (inPlay.length && inPlay.every(p => p.downed || p.out)) {
    const anyReviving = false;
    if (!anyReviving) return endRun(room, false);
  }
  if (!inPlay.length && room.players.size) return endRun(room, false);

  room.snapAcc += dt;
  if (room.snapAcc >= 1 / CFG.SNAP_HZ) { room.snapAcc = 0; snapshot(room); }
}

function snapshot(room) {
  const ps = [...room.players.values()].filter(p => !p.out || true).map(p => ({
    id: p.id, x: Math.round(p.x), y: Math.round(p.y), a: +p.ang.toFixed(2),
    hp: Math.round(p.hp), mhp: p.maxHp, sh: Math.round(p.shield), msh: p.maxShield,
    dn: p.downed ? 1 : 0, dt: Math.round(p.downT), rv: +(p.reviveT / CFG.REVIVE_TIME).toFixed(2),
    out: p.out ? 1 : 0, iv: p.invuln > 0 ? 1 : 0, fl: +p.flash.toFixed(2),
    ag: p.agentId, w: p.weapon, ult: p.ultKind ? 1 : 0,
  }));
  const es = room.enemies.map(e => [
    e.eid, e.type, Math.round(e.x), Math.round(e.y), +e.ang.toFixed(2),
    Math.round(e.hp), e.maxHp, +e.flash.toFixed(2), e.markT > 0 ? 1 : 0,
    +Math.max(0, e.spawnT).toFixed(2),
  ]);
  // bn = bullets born since the last snapshot, bd = the ones that died.
  // Between those two lists the client runs them itself.
  const bn = room.newBullets.map(b => [
    b.bid, Math.round(b.x), Math.round(b.y),
    Math.round(b.vx), Math.round(b.vy),
    b.team, b.r, b.kind || 0, +b.life.toFixed(2),
  ]);
  const bd = room.deadBullets.slice();
  room.newBullets.length = 0;
  room.deadBullets.length = 0;
  const zn = room.zones.map(z => (z.kind === 'beam'
    ? [Math.round(z.x), Math.round(z.y), Math.round(z.r), 'beam', +z.t.toFixed(2), +z.ang.toFixed(2), Math.round(z.prog * z.len)]
    : [Math.round(z.x), Math.round(z.y), Math.round(z.r), z.kind, +z.t.toFixed(2)]));

  // roll up the damage each target took since the last snapshot into one number
  for (const e of room.enemies) {
    if (!e.dmgAcc) continue;
    ev(room, 'dmg', { x: Math.round(e.x), y: Math.round(e.y - e.r), v: Math.round(e.dmgAcc), c: e.critAcc ? 1 : 0 });
    e.dmgAcc = 0; e.critAcc = 0;
  }
  if (room.boss && room.boss.dmgAcc) {
    ev(room, 'dmg', {
      x: Math.round(room.boss.x + rnd(-30, 30)), y: Math.round(room.boss.y - room.boss.r),
      v: Math.round(room.boss.dmgAcc), c: room.boss.critAcc ? 1 : 0,
    });
    room.boss.dmgAcc = 0; room.boss.critAcc = 0;
  }
  const pk = room.pickups.map(k => [k.pid, k.type, Math.round(k.x), Math.round(k.y), k.wep || 0]);
  const boss = room.boss ? {
    x: Math.round(room.boss.x), y: Math.round(room.boss.y),
    hp: Math.round(room.boss.hp), mhp: room.boss.maxHp, r: room.boss.r,
    ph: room.boss.phase, st: room.boss.state, a: +room.boss.ang.toFixed(2),
    fl: +room.boss.flash.toFixed(2), bl: room.boss.blink < 0 ? 1 : 0,
    sq: +room.boss.squash.toFixed(2), iv: room.boss.invuln > 0 ? 1 : 0,
    name: room.boss.name,
  } : null;

  // Everything except `me` is identical for every player, so serialise it once
  // and splice each player's slice onto the end. With four players that is one
  // big JSON.stringify per tick instead of four.
  const shared = {
    t: 's', ph: room.phase, idx: room.index, tot: room.layout.length,
    ps, es, bn, bd, zn, pk, boss,
    po: room.portals.map(x => [Math.round(x.x), Math.round(x.y), x.kind]),
    cd: room.countdown > 0 ? +room.countdown.toFixed(1) : 0,
    sh: room.shop.map(s => [s.i, Math.round(s.x), Math.round(s.y), s.kind, s.name, s.cost, s.sold ? 1 : 0, s.blurb]),
    wv: [room.wave, room.waves],
    ev: room.evq,
  };
  let head;
  try {
    head = JSON.stringify(shared);
  } catch (e) {
    console.error('[snapshot] could not serialise room state:', e);
    room.evq.length = 0;
    return;
  }
  head = head.slice(0, -1);   // drop the closing brace, we append `me` below

  for (const p of room.players.values()) {
    if (!p.ws || p.ws.readyState !== 1) continue;
    const me = {
      cr: p.credits, ammo: p.ammo, mag: magSize(p), rl: +Math.max(0, p.reloadT).toFixed(2),
      ab: +p.abCd.toFixed(1), abm: (AGENTS[p.agentId] || AGENTS.jett).ability.cd * p.mods.cd,
      uc: +p.ultCharge.toFixed(1), um: ultMax(p),
      ch: p.choices, kills: p.kills,
      pr: Object.entries(p.protocols).map(([id, n]) => [id, n]),
      ev: p.evq.length ? p.evq : 0,
    };
    sendRaw(p.ws, head + ',"me":' + JSON.stringify(me) + '}');
    if (p.evq.length) p.evq.length = 0;
  }
  room.evq.length = 0;
}

// ------------------------------------------------------------ networking
const app = express();
// Markup, scripts and styles must revalidate on every load. Caching them for
// an hour meant a code change could leave a browser running a mix of old and
// new files, which looks like the game is broken for no reason.
app.use(express.static(path.join(__dirname, 'public'), {
  etag: true,
  lastModified: true,
  setHeaders(res, filePath) {
    if (/\.(html|js|css)$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
    else res.setHeader('Cache-Control', 'public, max-age=86400');
  },
}));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const CATALOG = {
  t: 'catalog',
  agents: Object.fromEntries(Object.entries(AGENTS).map(([k, v]) => [k, {
    id: v.id, name: v.name, color: v.color, hp: v.hp, shield: v.shield,
    speed: v.speed, ability: v.ability, ult: v.ult, blurb: v.blurb,
  }])),
  weapons: WEAPONS,
  protocols: PROTOCOLS.map(p => ({ id: p.id, name: p.name, blurb: p.blurb, rarity: p.rarity })),
  unlocks: UNLOCK_LIST.map(u => ({
    id: u.id, kind: u.kind, agent: u.agent || null, name: u.name,
    blurb: u.blurb, costs: u.costs,
  })),
  freeAgent: FREE_AGENT,
};

wss.on('connection', (ws) => {
  let room = null, player = null, pendingPid = null;

  function bindProfile(p, pid) {
    const id = pid || pendingPid;
    if (!id) return;
    p.pid = id;
    const prof = Profiles.get(id);
    p.unlocks = prof.unlocks;
    send(p.ws, { t: 'profile', p: Profiles.view(prof) });
  }
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  send(ws, CATALOG);

  const fail = m => send(ws, { t: 'err', m });

  ws.on('message', (raw) => {
    if (raw.length > 200000) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;

    switch (m.t) {
      case 'create': {
        if (player) return;
        let code = roomCode();
        while (rooms.has(code)) code = roomCode();
        room = makeRoom(code);
        rooms.set(code, room);
        player = makePlayer(room.nextId++, sanitizeName(m.name));
        player.ws = ws;
        room.players.set(player.id, player);
        room.hostId = player.id;
        bindProfile(player, m.pid);
        send(ws, { t: 'joined', id: player.id, code, host: true });
        broadcast(room, roster(room));
        break;
      }
      case 'join': {
        if (player) return;
        const code = String(m.code || '').toUpperCase().trim();
        const r = rooms.get(code);
        if (!r) return fail('No lobby with that code.');
        if (r.players.size >= CFG.MAX_PLAYERS) return fail('Squad is full (4).');
        if (r.state === 'run') return fail('That run already started.');
        room = r;
        player = makePlayer(room.nextId++, sanitizeName(m.name));
        player.ws = ws;
        room.players.set(player.id, player);
        bindProfile(player, m.pid);
        send(ws, { t: 'joined', id: player.id, code, host: room.hostId === player.id });
        broadcast(room, roster(room));
        break;
      }
      case 'pfp': {
        if (!player) return;
        const d = String(m.data || '');
        if (!d.startsWith('data:image/') || d.length > CFG.MAX_PFP_CHARS) return fail('Avatar too big.');
        player.pfp = d;
        broadcast(room, roster(room));
        break;
      }
      case 'hello': {
        if (!player) { pendingPid = typeof m.pid === 'string' ? m.pid : null; return; }
        bindProfile(player, m.pid);
        break;
      }
      case 'unlock': {
        if (!player || !player.pid) return fail('No profile yet.');
        if (room && room.state === 'run') return fail('Not during a run.');
        const res = Profiles.buy(player.pid, m.id);
        if (!res.ok) return fail(res.err);
        player.unlocks = res.profile.unlocks;
        send(ws, { t: 'profile', p: Profiles.view(res.profile), bought: res.name });
        if (room) broadcast(room, roster(room));
        break;
      }
      case 'agent': {
        if (!player || !AGENTS[m.id]) return;
        if (!agentUnlocked(player, m.id)) return fail('That agent is still locked.');
        player.agentId = m.id;
        applyAgent(player);
        broadcast(room, roster(room));
        break;
      }
      case 'start': {
        if (!room || !player || room.hostId !== player.id || room.state === 'run') return;
        startRun(room);
        break;
      }
      case 'again': {
        if (!room || !player || room.hostId !== player.id) return;
        room.state = 'lobby';
        if (room.loop) { clearInterval(room.loop); room.loop = null; }
        room.arena = null;
        broadcast(room, { t: 'tolobby' });
        broadcast(room, roster(room));
        break;
      }
      case 'i': {
        if (!player || !room || room.state !== 'run') return;
        const k = m.k | 0;
        player.input.up = k & 1; player.input.down = k & 2;
        player.input.left = k & 4; player.input.right = k & 8;
        player.input.fire = k & 16; player.input.use = k & 32;
        if (typeof m.a === 'number' && isFinite(m.a)) player.input.ang = m.a;
        break;
      }
      case 'ab': if (player && room && room.state === 'run') useAbility(room, player); break;
      case 'ult': if (player && room && room.state === 'run') useUlt(room, player); break;
      case 'rl': if (player && room && room.state === 'run') startReload(room, player); break;
      case 'buy': if (player && room && room.state === 'run') tryBuy(room, player); break;
      case 'choose': {
        if (!player || !player.choices) return;
        const c = player.choices.find(x => x.id === m.id);
        if (!c) return;
        const proto = PROTOCOLS.find(x => x.id === m.id);
        player.protocols[m.id] = (player.protocols[m.id] || 0) + 1;
        proto.apply(player);
        player.choices = null;
        ev(room, 'protocol', { id: player.id, name: proto.name });
        break;
      }
      case 'ping': send(ws, { t: 'pong', c: m.c }); break;

      // test-only: bank marks without playing a run. Off unless BM_TEST=1.
      case 'grantmarks': {
        if (process.env.BM_TEST !== '1' || !player || !player.pid) return;
        const n = Math.max(0, Math.min(9999, Number(m.n) || 0));
        const prof = Profiles.get(player.pid);
        prof.marks += n;
        player.unlocks = prof.unlocks;
        send(ws, { t: 'profile', p: Profiles.view(prof) });
        break;
      }

      case 'endrun': {
        if (process.env.BM_TEST !== '1' || !room || room.state !== 'run') return;
        endRun(room, !!m.won);
        break;
      }

      // test-only teleport, off unless BM_TEST=1
      case 'tp': {
        if (process.env.BM_TEST !== '1' || !player || !room || !room.arena) return;
        if (m.x != null) player.x = Number(m.x);
        if (m.y != null) player.y = Number(m.y);
        if (m.hp != null) player.hp = Number(m.hp);
        if (m.credits != null) player.credits = Number(m.credits);
        if (m.ult) player.ultCharge = ultMax(player);
        if (m.killall) { room.enemies = []; room.spawnQueue = []; }
        if (m.bosshp != null && room.boss) {
          room.boss.hp = Math.max(1, Math.round(room.boss.maxHp * Number(m.bosshp)));
          room.boss.phase = bossPhaseFor(room.boss);
        }
        if (m.bossstate && room.boss) { room.boss.state = String(m.bossstate); room.boss.stateT = 3; }
        if (m.killboss && room.boss) hitBoss(room, { dmg: 999999, owner: player.id });
        break;
      }
    }
  });

  ws.on('close', () => {
    if (!room || !player) return;
    room.players.delete(player.id);
    if (room.hostId === player.id) {
      const n = room.players.keys().next();
      room.hostId = n.done ? null : n.value;
    }
    if (room.players.size === 0) {
      if (room.loop) clearInterval(room.loop);
      rooms.delete(room.code);
    } else broadcast(room, roster(room));
  });
});

setInterval(() => {
  wss.clients.forEach(ws => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    try { ws.ping(); } catch (e) {}
  });
}, 25000);

setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    if (r.players.size === 0 && now - r.createdAt > 60000) {
      if (r.loop) clearInterval(r.loop);
      rooms.delete(code);
    }
  }
}, 60000);

server.listen(PORT, () => console.log(`BLACKMARK listening on :${PORT}`));
