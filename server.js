/*
 * BLACKMARK - top-down 2D melee extraction PvP
 * Authoritative server. Clients only send intent; the server owns the truth.
 */
'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;

// ---------------------------------------------------------------- tuning ---
const CFG = {
  TICK_HZ: 30,
  SNAP_HZ: 20,
  WORLD_W: 3200,
  WORLD_H: 2200,
  PLAYER_R: 18,
  SPEED: 235,
  DASH_SPEED: 720,
  DASH_TIME: 0.14,
  DASH_CD: 3.2,
  HP: 100,
  MELEE_RANGE: 74,
  MELEE_ARC: 1.9,          // radians, total cone width
  MELEE_DMG: 42,
  MELEE_CD: 0.55,
  MELEE_WINDUP: 0.09,
  BACKSTAB_MULT: 3.0,      // from behind = lethal
  BACKSTAB_CONE: 1.9,      // how "behind" you need to be
  KNOCKBACK: 260,
  RESPAWN: 12,
  SPAWN_IMMUNE: 2.5,
  PICKUP_TIME: 0.9,
  CARRY_SLOW_PER_VALUE: 0.00035, // speed penalty scaling
  CARRY_SLOW_MAX: 0.3,
  ROUND_TIME: 420,          // 7 minutes
  ZONE_OPEN_AT: 150,        // seconds elapsed before first extraction opens
  ZONE_ROTATE: 75,          // seconds each zone stays open
  EXTRACT_TIME: 5,
  BOUNTY_CYCLE: 50,
  BOUNTY_MIN_CARRY: 250,    // must be carrying this much to get marked
  BOUNTY_BASE: 400,
  BOUNTY_ESCALATE: 350,     // added each cycle they survive marked
  VIEW_DIST: 900,
  BUSH_REVEAL: 155,
  LOOT_COUNT: 30,
  MAX_PLAYERS: 12,
  MAX_PFP_CHARS: 90000,
};

// Test mode shortens the long waits so the rules suite runs in seconds.
if (process.env.BM_TEST === '1') {
  CFG.ZONE_OPEN_AT = 10;
  CFG.ROUND_TIME = 600;
}

// ------------------------------------------------------------------ utils ---
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
function roomCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = ''; for (let i = 0; i < 4; i++) s += A[(Math.random() * A.length) | 0];
  return s;
}
function circleHitsRect(cx, cy, r, w) {
  const nx = clamp(cx, w.x, w.x + w.w);
  const ny = clamp(cy, w.y, w.y + w.h);
  return dist2(cx, cy, nx, ny) < r * r;
}
function sanitizeName(n) {
  return String(n || '').replace(/[^\w \-_.]/g, '').trim().slice(0, 14) || 'Runner';
}

// ------------------------------------------------------------ world build ---
function buildWorld(seed) {
  const rnd = mulberry32(seed);
  const W = CFG.WORLD_W, H = CFG.WORLD_H, T = 44;
  const walls = [
    { x: 0, y: 0, w: W, h: T },
    { x: 0, y: H - T, w: W, h: T },
    { x: 0, y: 0, w: T, h: H },
    { x: W - T, y: 0, w: T, h: H },
  ];

  // Blocky districts: each grid cell gets a chunk of cover, sized randomly.
  const cols = 6, rows = 4;
  const cw = (W - 2 * T) / cols, ch = (H - 2 * T) / rows;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const roll = rnd();
      const cx = T + i * cw + cw / 2, cy = T + j * ch + ch / 2;
      if (roll < 0.42) {
        const bw = cw * (0.30 + rnd() * 0.34), bh = ch * (0.30 + rnd() * 0.34);
        walls.push({ x: cx - bw / 2 + (rnd() - 0.5) * 60, y: cy - bh / 2 + (rnd() - 0.5) * 60, w: bw, h: bh });
      } else if (roll < 0.70) {
        // L-shaped cover: two thin slabs
        const len = Math.min(cw, ch) * (0.55 + rnd() * 0.35), th = 38;
        if (rnd() < 0.5) {
          walls.push({ x: cx - len / 2, y: cy - th / 2, w: len, h: th });
          walls.push({ x: cx - len / 2, y: cy - th / 2, w: th, h: len * 0.8 });
        } else {
          walls.push({ x: cx - th / 2, y: cy - len / 2, w: th, h: len });
          walls.push({ x: cx - th / 2, y: cy + len / 2 - th, w: len * 0.8, h: th });
        }
      }
      // remaining ~30% stay open as courtyards / sightlines
    }
  }

  const free = (x, y, pad) => {
    for (const w of walls) if (circleHitsRect(x, y, pad, w)) return false;
    return true;
  };
  const findFree = (pad, tries = 400) => {
    for (let i = 0; i < tries; i++) {
      const x = T + pad + rnd() * (W - 2 * T - pad * 2);
      const y = T + pad + rnd() * (H - 2 * T - pad * 2);
      if (free(x, y, pad)) return { x, y };
    }
    return { x: W / 2, y: H / 2 };
  };

  const bushes = [];
  for (let i = 0; i < 26; i++) {
    const r = 62 + rnd() * 52;
    const p = findFree(r + 10);
    bushes.push({ x: p.x, y: p.y, r });
  }

  // Three extraction pads, spread to the corners-ish so rotation means travel.
  const anchors = [
    { x: W * 0.16, y: H * 0.20 }, { x: W * 0.84, y: H * 0.22 },
    { x: W * 0.20, y: H * 0.82 }, { x: W * 0.82, y: H * 0.80 },
    { x: W * 0.50, y: H * 0.50 },
  ];
  const zones = [];
  const picked = [];
  while (picked.length < 3 && anchors.length) {
    picked.push(anchors.splice((rnd() * anchors.length) | 0, 1)[0]);
  }
  for (const a of picked) {
    let best = { x: a.x, y: a.y };
    for (let i = 0; i < 200; i++) {
      const x = a.x + (rnd() - 0.5) * 380, y = a.y + (rnd() - 0.5) * 380;
      if (x > 140 && y > 140 && x < W - 140 && y < H - 140 && free(x, y, 120)) { best = { x, y }; break; }
    }
    zones.push({ x: best.x, y: best.y, r: 105 });
  }

  const spawns = [];
  for (let i = 0; i < CFG.MAX_PLAYERS + 4; i++) spawns.push(findFree(60));

  const lootSpots = [];
  for (let i = 0; i < CFG.LOOT_COUNT * 2; i++) lootSpots.push(findFree(46));

  // Pools of warm light so the arena has depth and landmarks to navigate by.
  const lights = [];
  for (let i = 0; i < 22; i++) {
    const p = findFree(40);
    lights.push({ x: Math.round(p.x), y: Math.round(p.y), r: Math.round(150 + rnd() * 190), h: rnd() < 0.22 ? 1 : 0 });
  }
  // Floor decals: cracks, stains, painted markings.
  const decals = [];
  for (let i = 0; i < 70; i++) {
    const p = findFree(24);
    decals.push({
      x: Math.round(p.x), y: Math.round(p.y),
      r: Math.round(16 + rnd() * 70), a: +(rnd() * Math.PI).toFixed(2),
      k: (rnd() * 3) | 0,
    });
  }

  return { W, H, walls, bushes, zones, spawns, lootSpots, lights, decals, rnd };
}

// ------------------------------------------------------------------ rooms ---
const rooms = new Map();

function makeRoom(code) {
  return {
    code,
    hostId: null,
    nextId: 1,
    players: new Map(),   // id -> player
    state: 'lobby',       // lobby | playing | results
    world: null,
    loot: [],
    nextLootId: 1,
    elapsed: 0,
    cycleT: 0,
    wantedId: null,
    bounty: 0,
    wantedSurvived: 0,
    activeZone: 0,
    zoneT: 0,
    events: [],
    loop: null,
    lastTick: 0,
    snapAcc: 0,
    createdAt: Date.now(),
  };
}

function makePlayer(id, name) {
  return {
    id, name,
    pfp: null,
    ws: null,
    connected: true,
    ready: false,
    x: 0, y: 0, ang: 0,
    hp: CFG.HP,
    alive: true,
    extracted: false,
    respawnT: 0,
    immuneT: 0,
    carry: 0,          // value being carried (lost on death)
    banked: 0,         // value extracted (safe)
    kills: 0,
    deaths: 0,
    dashT: 0, dashCd: 0, dashDX: 0, dashDY: 0,
    swingT: 0, swingCd: 0, swingAng: 0, swingDone: true,
    pickT: 0, pickTarget: null,
    extractT: 0,
    inBush: false,
    marked: false,
    input: { up: 0, down: 0, left: 0, right: 0, ang: 0, pick: 0 },
    kb: { x: 0, y: 0 },
  };
}

function send(ws, obj) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch (e) { /* dead socket */ }
  }
}
function broadcast(room, obj) {
  for (const p of room.players.values()) send(p.ws, obj);
}
function pushEvent(room, kind, data) {
  broadcast(room, Object.assign({ t: 'ev', kind }, data));
}
function roster(room) {
  return {
    t: 'roster',
    host: room.hostId,
    state: room.state,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, pfp: p.pfp, connected: p.connected, banked: p.banked,
    })),
  };
}

// -------------------------------------------------------------- match init ---
function startMatch(room) {
  if (room.state === 'playing') return;
  const world = buildWorld((Math.random() * 1e9) | 0);
  room.world = world;
  room.state = 'playing';
  room.elapsed = 0;
  room.cycleT = CFG.BOUNTY_CYCLE;
  room.wantedId = null;
  room.bounty = 0;
  room.wantedSurvived = 0;
  room.activeZone = -1;
  room.zoneT = CFG.ZONE_OPEN_AT;
  room.loot = [];
  room.nextLootId = 1;

  const spots = world.lootSpots.slice();
  for (let i = 0; i < CFG.LOOT_COUNT && spots.length; i++) {
    const s = spots.splice((Math.random() * spots.length) | 0, 1)[0];
    const roll = Math.random();
    const val = roll < 0.55 ? 100 + Math.floor(Math.random() * 80)
      : roll < 0.87 ? 220 + Math.floor(Math.random() * 130)
        : 420 + Math.floor(Math.random() * 220);
    room.loot.push({ id: room.nextLootId++, x: s.x, y: s.y, val, taken: false });
  }

  let si = 0;
  for (const p of room.players.values()) {
    const s = world.spawns[si++ % world.spawns.length];
    Object.assign(p, {
      x: s.x, y: s.y, hp: CFG.HP, alive: true, extracted: false, carry: 0, banked: 0,
      kills: 0, deaths: 0, respawnT: 0, immuneT: CFG.SPAWN_IMMUNE, dashT: 0, dashCd: 0,
      swingT: 0, swingCd: 0, swingDone: true, pickT: 0, pickTarget: null, extractT: 0,
      marked: false, kb: { x: 0, y: 0 },
    });
  }

  broadcast(room, {
    t: 'start',
    world: {
      w: world.W, h: world.H, walls: world.walls, bushes: world.bushes,
      zones: world.zones, lights: world.lights, decals: world.decals,
    },
    cfg: {
      pickup: CFG.PICKUP_TIME, extract: CFG.EXTRACT_TIME, meleeRange: CFG.MELEE_RANGE,
      meleeArc: CFG.MELEE_ARC, r: CFG.PLAYER_R, view: CFG.VIEW_DIST, round: CFG.ROUND_TIME,
    },
  });
  broadcast(room, roster(room));

  room.lastTick = Date.now();
  room.snapAcc = 0;
  if (room.loop) clearInterval(room.loop);
  room.loop = setInterval(() => tick(room), 1000 / CFG.TICK_HZ);
}

function endMatch(room) {
  room.state = 'results';
  if (room.loop) { clearInterval(room.loop); room.loop = null; }
  const ranking = [...room.players.values()]
    .map(p => ({
      id: p.id, name: p.name, pfp: p.pfp,
      banked: p.banked, lost: p.carry, kills: p.kills, deaths: p.deaths,
      extracted: p.extracted,
    }))
    .sort((a, b) => b.banked - a.banked || b.kills - a.kills);
  broadcast(room, { t: 'results', ranking });
}

// ---------------------------------------------------------------- movement ---
function moveWithCollision(world, p, dx, dy) {
  const r = CFG.PLAYER_R;
  // axis-separated so you slide along walls instead of sticking
  p.x += dx;
  for (const w of world.walls) {
    if (circleHitsRect(p.x, p.y, r, w)) {
      if (dx > 0) p.x = w.x - r; else if (dx < 0) p.x = w.x + w.w + r;
    }
  }
  p.y += dy;
  for (const w of world.walls) {
    if (circleHitsRect(p.x, p.y, r, w)) {
      if (dy > 0) p.y = w.y - r; else if (dy < 0) p.y = w.y + w.h + r;
    }
  }
  p.x = clamp(p.x, r, world.W - r);
  p.y = clamp(p.y, r, world.H - r);
}

// ---------------------------------------------------------------- the tick ---
function tick(room) {
  const now = Date.now();
  let dt = (now - room.lastTick) / 1000;
  room.lastTick = now;
  if (dt > 0.25) dt = 0.25;
  const world = room.world;
  if (!world) return;

  room.elapsed += dt;

  // ---- extraction zone rotation
  room.zoneT -= dt;
  if (room.zoneT <= 0) {
    room.activeZone = room.activeZone < 0
      ? (Math.random() * world.zones.length) | 0
      : (room.activeZone + 1) % world.zones.length;
    room.zoneT = CFG.ZONE_ROTATE;
    const z = world.zones[room.activeZone];
    pushEvent(room, 'zone', { i: room.activeZone, x: Math.round(z.x), y: Math.round(z.y) });
  }

  // ---- bounty cycle
  room.cycleT -= dt;
  if (room.cycleT <= 0) {
    resolveBountyCycle(room);
    room.cycleT = CFG.BOUNTY_CYCLE;
  }

  const alivePlayers = [];

  for (const p of room.players.values()) {
    if (p.extracted) continue;

    if (!p.alive) {
      p.respawnT -= dt;
      if (p.respawnT <= 0) {
        const s = world.spawns[(Math.random() * world.spawns.length) | 0];
        p.x = s.x; p.y = s.y; p.hp = CFG.HP; p.alive = true;
        p.immuneT = CFG.SPAWN_IMMUNE; p.carry = 0; p.extractT = 0;
      }
      continue;
    }

    p.immuneT = Math.max(0, p.immuneT - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.swingCd = Math.max(0, p.swingCd - dt);
    p.ang = p.input.ang;

    // bush check (for stealth)
    p.inBush = false;
    for (const b of world.bushes) {
      if (dist2(p.x, p.y, b.x, b.y) < b.r * b.r) { p.inBush = true; break; }
    }

    // ---- movement
    let mx = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
    let my = (p.input.down ? 1 : 0) - (p.input.up ? 1 : 0);
    const mlen = Math.hypot(mx, my) || 1;
    mx /= mlen; my /= mlen;

    let speed = CFG.SPEED;
    speed *= 1 - Math.min(CFG.CARRY_SLOW_MAX, p.carry * CFG.CARRY_SLOW_PER_VALUE);
    if (p.pickT > 0 || p.extractT > 0) speed *= 0.25; // channelling makes you a sitting duck

    let vx = mx * speed, vy = my * speed;

    if (p.dashT > 0) {
      p.dashT -= dt;
      vx = p.dashDX * CFG.DASH_SPEED;
      vy = p.dashDY * CFG.DASH_SPEED;
    }
    // knockback decay
    vx += p.kb.x; vy += p.kb.y;
    p.kb.x *= Math.pow(0.02, dt); p.kb.y *= Math.pow(0.02, dt);
    if (Math.abs(p.kb.x) < 3) p.kb.x = 0;
    if (Math.abs(p.kb.y) < 3) p.kb.y = 0;

    moveWithCollision(world, p, vx * dt, vy * dt);

    // ---- melee resolve (windup then a single hit check)
    if (p.swingT > 0) {
      p.swingT -= dt;
      if (!p.swingDone && p.swingT <= CFG.MELEE_CD - CFG.MELEE_WINDUP - 0.001) {
        p.swingDone = true;
        resolveSwing(room, p);
      }
    }

    // ---- loot pickup channel
    if (p.input.pick) {
      let target = null, bestD = Infinity;
      for (const l of room.loot) {
        if (l.taken) continue;
        const d = dist2(p.x, p.y, l.x, l.y);
        if (d < 52 * 52 && d < bestD) { bestD = d; target = l; }
      }
      if (target) {
        if (p.pickTarget !== target.id) { p.pickTarget = target.id; p.pickT = 0; }
        p.pickT += dt;
        if (p.pickT >= CFG.PICKUP_TIME) {
          target.taken = true;
          p.carry += target.val;
          p.pickT = 0; p.pickTarget = null;
          send(p.ws, { t: 'ev', kind: 'loot', val: target.val, carry: p.carry });
        }
      } else { p.pickT = 0; p.pickTarget = null; }
    } else { p.pickT = 0; p.pickTarget = null; }

    // ---- extraction channel
    const az = room.activeZone >= 0 ? world.zones[room.activeZone] : null;
    if (az && dist2(p.x, p.y, az.x, az.y) < az.r * az.r) {
      p.extractT += dt;
      if (p.extractT >= CFG.EXTRACT_TIME) {
        let payout = p.carry;
        let bonus = 0;
        if (room.wantedId === p.id) {
          bonus = room.bounty;          // made it out with a price on your head
          room.wantedId = null; room.bounty = 0; p.marked = false;
        }
        p.banked += payout + bonus;
        p.carry = 0;
        p.extracted = true;
        p.alive = false;
        pushEvent(room, 'extract', { id: p.id, name: p.name, val: payout, bonus });
        broadcast(room, roster(room));
      }
    } else {
      p.extractT = 0;
    }

    alivePlayers.push(p);
  }

  // ---- round end
  const stillIn = [...room.players.values()].filter(p => !p.extracted);
  if (room.elapsed >= CFG.ROUND_TIME || (stillIn.length === 0 && room.players.size > 0)) {
    endMatch(room);
    return;
  }

  // ---- snapshots
  room.snapAcc += dt;
  if (room.snapAcc >= 1 / CFG.SNAP_HZ) {
    room.snapAcc = 0;
    sendSnapshots(room);
  }
}

function resolveSwing(room, attacker) {
  const world = room.world;
  for (const v of room.players.values()) {
    if (v.id === attacker.id || !v.alive || v.extracted || v.immuneT > 0) continue;
    const d2 = dist2(attacker.x, attacker.y, v.x, v.y);
    const reach = CFG.MELEE_RANGE + CFG.PLAYER_R;
    if (d2 > reach * reach) continue;
    const toV = Math.atan2(v.y - attacker.y, v.x - attacker.x);
    if (Math.abs(angDiff(toV, attacker.swingAng)) > CFG.MELEE_ARC / 2) continue;
    // wall between them? cheap check: sample the segment
    if (segmentBlocked(world, attacker.x, attacker.y, v.x, v.y)) continue;

    // backstab: victim is facing away from the attacker
    const victimToAttacker = Math.atan2(attacker.y - v.y, attacker.x - v.x);
    const backstab = Math.abs(angDiff(victimToAttacker, v.ang)) > Math.PI - CFG.BACKSTAB_CONE / 2;
    const dmg = Math.round(CFG.MELEE_DMG * (backstab ? CFG.BACKSTAB_MULT : 1));

    v.hp -= dmg;
    const kbAng = toV;
    v.kb.x += Math.cos(kbAng) * CFG.KNOCKBACK;
    v.kb.y += Math.sin(kbAng) * CFG.KNOCKBACK;
    v.pickT = 0; v.extractT = 0;

    pushEvent(room, 'hit', { id: v.id, by: attacker.id, dmg, back: backstab ? 1 : 0, x: Math.round(v.x), y: Math.round(v.y) });

    if (v.hp <= 0) killPlayer(room, v, attacker, backstab);
  }
}

function segmentBlocked(world, x1, y1, x2, y2) {
  const steps = 6;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
    for (const w of world.walls) {
      if (x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h) return true;
    }
  }
  return false;
}

function killPlayer(room, victim, killer, backstab) {
  victim.alive = false;
  victim.hp = 0;
  victim.deaths++;
  victim.respawnT = CFG.RESPAWN;
  victim.extractT = 0;
  victim.pickT = 0;

  const dropped = victim.carry;
  victim.carry = 0;

  let bountyPaid = 0;
  if (room.wantedId === victim.id) {
    bountyPaid = room.bounty;
    room.wantedId = null;
    room.bounty = 0;
    room.wantedSurvived = 0;
    victim.marked = false;
  }

  if (killer) {
    killer.kills++;
    killer.carry += dropped + bountyPaid; // you take what they were holding, plus the price on their head
  } else if (dropped > 0) {
    // no killer: scatter it back onto the map
    room.loot.push({ id: room.nextLootId++, x: victim.x, y: victim.y, val: dropped, taken: false });
  }

  pushEvent(room, 'kill', {
    id: victim.id, name: victim.name,
    by: killer ? killer.id : null, byName: killer ? killer.name : null,
    back: backstab ? 1 : 0, loot: dropped, bounty: bountyPaid,
    x: Math.round(victim.x), y: Math.round(victim.y),
  });
  broadcast(room, roster(room));
}

function resolveBountyCycle(room) {
  // Did the current mark survive the cycle?
  if (room.wantedId != null) {
    const w = room.players.get(room.wantedId);
    if (w && w.alive && !w.extracted) {
      w.carry += room.bounty;             // survived marked -> the bounty is yours to carry
      room.wantedSurvived++;
      pushEvent(room, 'survived', { id: w.id, name: w.name, val: room.bounty, streak: room.wantedSurvived });
    }
    if (w) w.marked = false;
    room.wantedId = null;
    room.bounty = 0;
  }

  // Pick the new mark: whoever is holding the most.
  let top = null;
  for (const p of room.players.values()) {
    if (!p.alive || p.extracted) continue;
    if (p.carry < CFG.BOUNTY_MIN_CARRY) continue;
    if (!top || p.carry > top.carry) top = p;
  }
  if (top) {
    room.wantedId = top.id;
    top.marked = true;
    room.bounty = CFG.BOUNTY_BASE + room.wantedSurvived * CFG.BOUNTY_ESCALATE + Math.round(top.carry * 0.25);
    pushEvent(room, 'wanted', { id: top.id, name: top.name, bounty: room.bounty });
  }
}

function sendSnapshots(room) {
  const world = room.world;
  const all = [...room.players.values()];
  const lootArr = room.loot.filter(l => !l.taken).map(l => [l.id, Math.round(l.x), Math.round(l.y), l.val]);
  const tl = Math.max(0, Math.round(CFG.ROUND_TIME - room.elapsed));

  for (const me of all) {
    if (!me.ws || me.ws.readyState !== 1) continue;
    const vis = [];
    for (const o of all) {
      if (o.extracted) continue;
      const isMe = o.id === me.id;
      if (!isMe) {
        if (!o.alive) continue;
        const d2 = dist2(me.x, me.y, o.x, o.y);
        const marked = room.wantedId === o.id;
        // The mark is always visible - that's the whole point of the bounty.
        if (!marked) {
          if (d2 > CFG.VIEW_DIST * CFG.VIEW_DIST) continue;
          if (o.inBush && d2 > CFG.BUSH_REVEAL * CFG.BUSH_REVEAL) continue;
        }
      }
      vis.push([
        o.id, Math.round(o.x), Math.round(o.y), +o.ang.toFixed(2),
        o.hp, o.carry,
        (o.alive ? 0 : 1),
        o.swingT > 0 ? +(o.swingT).toFixed(2) : 0,
        o.inBush ? 1 : 0,
        room.wantedId === o.id ? 1 : 0,
        o.immuneT > 0 ? 1 : 0,
      ]);
    }
    send(me.ws, {
      t: 's',
      tl,
      cy: Math.max(0, Math.round(room.cycleT)),
      zi: room.activeZone,
      zt: Math.max(0, Math.round(room.zoneT)),
      wt: room.wantedId,
      bt: room.bounty,
      ps: vis,
      lt: lootArr,
      me: {
        hp: me.hp, carry: me.carry, banked: me.banked, alive: me.alive ? 1 : 0,
        ext: me.extracted ? 1 : 0, rs: Math.max(0, Math.round(me.respawnT)),
        pk: +(me.pickT / CFG.PICKUP_TIME).toFixed(2),
        ex: +(me.extractT / CFG.EXTRACT_TIME).toFixed(2),
        dc: +(me.dashCd).toFixed(1), kills: me.kills,
      },
    });
  }
}

// ------------------------------------------------------------- networking ---
const app = express();
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  let room = null;
  let player = null;

  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  const fail = (m) => send(ws, { t: 'err', m });

  ws.on('message', (raw) => {
    if (raw.length > 200000) return;
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    if (!msg || typeof msg.t !== 'string') return;

    switch (msg.t) {
      case 'create': {
        if (player) return;
        let code = roomCode();
        while (rooms.has(code)) code = roomCode();
        room = makeRoom(code);
        rooms.set(code, room);
        player = makePlayer(room.nextId++, sanitizeName(msg.name));
        player.ws = ws;
        room.players.set(player.id, player);
        room.hostId = player.id;
        send(ws, { t: 'joined', id: player.id, code, host: true });
        broadcast(room, roster(room));
        break;
      }
      case 'join': {
        if (player) return;
        const code = String(msg.code || '').toUpperCase().trim();
        const r = rooms.get(code);
        if (!r) return fail('No lobby with that code.');
        if (r.players.size >= CFG.MAX_PLAYERS) return fail('Lobby is full.');
        if (r.state === 'playing') return fail('That match already started.');
        room = r;
        player = makePlayer(room.nextId++, sanitizeName(msg.name));
        player.ws = ws;
        room.players.set(player.id, player);
        send(ws, { t: 'joined', id: player.id, code, host: room.hostId === player.id });
        broadcast(room, roster(room));
        break;
      }
      case 'pfp': {
        if (!player) return;
        const d = String(msg.data || '');
        if (!d.startsWith('data:image/') || d.length > CFG.MAX_PFP_CHARS) return fail('Avatar too big.');
        player.pfp = d;
        broadcast(room, roster(room));
        break;
      }
      case 'name': {
        if (!player) return;
        player.name = sanitizeName(msg.name);
        broadcast(room, roster(room));
        break;
      }
      case 'start': {
        if (!room || !player || room.hostId !== player.id) return;
        if (room.state === 'playing') return;
        if (room.players.size < 1) return fail('Need at least one player.');
        startMatch(room);
        break;
      }
      case 'again': {
        if (!room || !player || room.hostId !== player.id) return;
        room.state = 'lobby';
        for (const p of room.players.values()) { p.banked = 0; p.carry = 0; p.kills = 0; p.deaths = 0; p.extracted = false; }
        broadcast(room, { t: 'tolobby' });
        broadcast(room, roster(room));
        break;
      }
      case 'i': {
        if (!player || !room || room.state !== 'playing') return;
        const k = msg.k | 0;
        player.input.up = k & 1; player.input.down = k & 2;
        player.input.left = k & 4; player.input.right = k & 8;
        player.input.pick = k & 16;
        if (typeof msg.a === 'number' && isFinite(msg.a)) player.input.ang = msg.a;
        break;
      }
      case 'atk': {
        if (!player || !room || room.state !== 'playing') return;
        if (!player.alive || player.extracted || player.swingCd > 0) return;
        player.swingCd = CFG.MELEE_CD;
        player.swingT = CFG.MELEE_CD;
        player.swingDone = false;
        player.swingAng = typeof msg.a === 'number' && isFinite(msg.a) ? msg.a : player.ang;
        player.pickT = 0;
        break;
      }
      case 'dash': {
        if (!player || !room || room.state !== 'playing') return;
        if (!player.alive || player.extracted || player.dashCd > 0) return;
        let dx = (player.input.right ? 1 : 0) - (player.input.left ? 1 : 0);
        let dy = (player.input.down ? 1 : 0) - (player.input.up ? 1 : 0);
        if (!dx && !dy) { dx = Math.cos(player.ang); dy = Math.sin(player.ang); }
        const l = Math.hypot(dx, dy) || 1;
        player.dashDX = dx / l; player.dashDY = dy / l;
        player.dashT = CFG.DASH_TIME;
        player.dashCd = CFG.DASH_CD;
        break;
      }
      case 'ping': send(ws, { t: 'pong', c: msg.c }); break;

      // Test-only teleport hook. Off unless BM_TEST=1 is set in the environment.
      case 'tp': {
        if (process.env.BM_TEST !== '1') return;
        if (!player || !room || room.state !== 'playing') return;
        player.x = Number(msg.x) || player.x;
        player.y = Number(msg.y) || player.y;
        if (msg.ang != null) { player.ang = Number(msg.ang); player.input.ang = Number(msg.ang); }
        if (msg.immune === 0) player.immuneT = 0;
        break;
      }
    }
  });

  ws.on('close', () => {
    if (!room || !player) return;
    if (room.state === 'playing') {
      // drop their loot where they stood so a disconnect isn't a free escape
      if (player.carry > 0 && player.alive) {
        room.loot.push({ id: room.nextLootId++, x: player.x, y: player.y, val: player.carry, taken: false });
      }
      if (room.wantedId === player.id) { room.wantedId = null; room.bounty = 0; }
    }
    room.players.delete(player.id);
    if (room.hostId === player.id) {
      const next = room.players.keys().next();
      room.hostId = next.done ? null : next.value;
    }
    if (room.players.size === 0) {
      if (room.loop) clearInterval(room.loop);
      rooms.delete(room.code);
    } else {
      broadcast(room, roster(room));
    }
  });
});

// keepalive: Render's proxy drops idle sockets
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    try { ws.ping(); } catch (e) { /* noop */ }
  });
}, 25000);

// sweep dead lobbies
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    if (r.players.size === 0 && now - r.createdAt > 60000) {
      if (r.loop) clearInterval(r.loop);
      rooms.delete(code);
    }
  }
}, 60000);

server.listen(PORT, () => {
  console.log(`BLACKMARK listening on :${PORT}`);
});
