/* ===========================================================================
 * BLACKMARK — co-op roguelite. Built characters, Soul Knight run structure.
 * Authoritative server: clients send intent, the server owns everything else.
 *
 * A character is a class, a stat sheet, a perk loadout and a look. The client
 * can hold that in a file and send it back, so nothing needs a database — but
 * that also means the file is player-editable, so every build that arrives
 * here goes through validateBuild() before it is allowed to touch a run.
 * ======================================================================== */
'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const {
  STATS, STAT_KEYS, STAT_MIN, STAT_MAX, START_POINTS, POINTS_PER_LEVEL, XP_PER_LEVEL,
  deriveStats, CLASSES, CLASS_LIST, FREE_CLASSES, PERKS, PERK_LIST, PERK_SLOTS,
  WEAPONS, WEAPON_LIST, GUNS, GUN_LIST, BLADES, BLADE_LIST, STARTER,
  PROTOCOLS, ROOMS, ROOM_LIST, DOOR_POOL, CHALLENGES, CURSES,
  RARITY, DROPS, UNLOCKS, UNLOCK_LIST, ENEMIES, ELITE,
} = require('./data');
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
  // melee: a blade user has to walk into the room to do anything, so they get
  // paid for it — more health, a shorter dash, and a lunge that closes the last
  // stretch for them.
  MELEE_HP_BONUS: 1.18,
  MELEE_DASH_MUL: 0.8,
  LUNGE_TIME: 0.11,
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
// Soul Knight's shape — a run of rooms, a boss, repeat — but which rooms you
// get is now the players' call. Every slot except the first of a floor and the
// boss is filled in by whichever door the squad walked through, so the layout
// is a skeleton and the doors are the flesh.
const FLOOR_SLOTS = 4;
function buildLayout() {
  const out = [];
  for (let floor = 0; floor < 3; floor++) {
    for (let i = 0; i < FLOOR_SLOTS; i++) {
      // the first room of a floor is always a straight fight: you need
      // somewhere to land, and a Curse room as a floor opener reads as a trap
      out.push({ kind: 'fight', floor, fixed: i === 0 });
    }
    out.push({ kind: 'boss', floor, fixed: true });
  }
  return out;
}

// Weighted roll of what a door can lead to. Two rules keep it from feeling
// random rather than chosen: never offer the same kind twice on one wall, and
// never offer a Vault the squad has no key for — a locked door you cannot open
// is a punishment for reading the UI.
function rollDoorKinds(room, n) {
  const haveKey = [...room.players.values()].some(p => (p.keys || 0) > 0);
  const pool = DOOR_POOL.filter(([id]) => id !== 'vault' || haveKey);
  const out = [];
  const used = new Set();
  let guard = 0;
  while (out.length < n && guard++ < 200) {
    let total = 0;
    for (const [id, w] of pool) if (!used.has(id)) total += w;
    if (total <= 0) break;
    let r = Math.random() * total;
    for (const [id, w] of pool) {
      if (used.has(id)) continue;
      r -= w;
      if (r <= 0) { used.add(id); out.push(id); break; }
    }
  }
  while (out.length < n) out.push('fight');
  return out;
}

// ------------------------------------------------------- arena generation
// Three biomes, one per floor, the way Soul Knight changes the furniture as
// you descend. The biome drives colours, props and hazards on the client.
const BIOMES = ['vault', 'overgrowth', 'furnace'];

// Everything snaps to a 32px grid so a 16px tileset drawn at 2x lines up.
const GRID = 32;
const snap = v => Math.round(v / GRID) * GRID;

// Rooms where nothing is trying to kill you are deliberately smaller and
// emptier. A Treasure room the size of a boss arena reads as a fight that
// forgot to spawn; a tight room reads as a moment.
const QUIET = { treasure: 1, shop: 1, forge: 1, rest: 1, curse: 1, vault: 1 };

function buildArena(index, kind, floor) {
  const big = kind === 'boss';
  const shop = !!QUIET[kind];
  const w = snap(big ? 1568 : shop ? 1088 : rnd(1184, 1440));
  const h = snap(big ? 1088 : shop ? 768 : rnd(832, 1024));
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
      // A quiet room's whole middle is furniture — stalls, sigils, an anvil, a
      // chest — and a block landing across a label makes the room unreadable.
      // Keep the central band clear rather than hoping the roll misses it.
      if (shop && cy > h * 0.20 && cy < h * 0.80 &&
          x < w * 0.5 + 430 && x + pw > w * 0.5 - 430) continue;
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

  // ---- dressing: the pixel-art furniture that tells you what room you are in
  // before anyone says a word. A Forge has an anvil and a fire; a Vault has a
  // gate; an Ambush has cobwebs and bones over what looks like a payday. This
  // is the room type's signature, so it is placed deliberately, not scattered.
  const dressing = [];
  const put = (k, x, y, s) => dressing.push({ k, x: Math.round(x), y: Math.round(y), s: s || 2 });
  const cx = w / 2, mid = h * 0.46;
  // The interactive furniture — shop stalls, forge anvils, curse sigils — sits
  // on the band around `mid`, so the scenery goes above and below it. A prop
  // underneath something you have to stand on is just clutter you walk through.
  const up = mid - 130, down = mid + 150;
  const flank = (k, dx, y, s) => { put(k, cx - dx, y, s); put(k, cx + dx, y, s); };
  switch (kind) {
    case 'treasure':
      put('chest_gold', cx, up, 4.5);
      flank('candlelit', 190, up - 4, 2.8);
      put('coin', cx - 110, down, 2.6); put('ingot', cx + 110, down + 4, 2.6);
      break;
    case 'shop':
      put('shelf_a', cx - 310, up, 3.2); put('shelf_b', cx + 310, up, 3.2);
      put('crate_a', cx - 350, down, 2.8); put('crate_b', cx + 350, down, 2.8);
      flank('candlelit', 200, up - 30, 2.6);
      break;
    case 'forge':
      put('bench', cx, up, 3.6);
      put('sword', cx, up - 62, 3);
      flank('brazier', 300, up + 16, 3.2);
      put('ladder', cx - 360, down, 2.8);
      break;
    case 'rest':
      put('brazier', cx, mid, 3.8);
      flank('candle', 200, mid + 30, 2.8);
      put('potion_red', cx - 120, down, 2.8); put('potion_blue', cx + 120, down, 2.8);
      break;
    case 'curse':
      put('horn', cx, up, 3.6);
      put('skull', cx, up + 70, 2.8);
      flank('candlelit', 150, up + 20, 2.4);
      flank('web_b', 330, 130, 2.6);
      break;
    case 'vault':
      put('gate_l', cx - 26, up, 3.4); put('gate_r', cx + 26, up, 3.4);
      flank('torch', 170, up - 20, 2.6);
      put('chest_shut', cx - 240, down, 2.8);
      put('chest_shut', cx + 240, down, 2.8);
      break;
    case 'elite':
      flank('banner', 280, 118, 3);
      put('skull', cx, up, 2.8);
      break;
    case 'challenge':
      flank('flag', 260, 118, 2.8);
      flank('torch', 170, up, 2.6);
      break;
    case 'ambush':
      put('chest_open', cx, up, 3.6);
      flank('web_a', 240, 112, 2.8);
      put('bone', cx - 110, down, 2.4); put('skull', cx + 110, down - 4, 2.6);
      break;
    default:
      // ordinary rooms get a little scatter so they are not bare
      for (let i = 0; i < 3; i++) {
        let x, y, ok = false;
        for (let t = 0; t < 20 && !ok; t++) { x = rnd(T + 90, w - T - 90); y = rnd(T + 140, h - T - 90); ok = free(x, y, 40); }
        if (ok) put(pick(['bone', 'skull', 'web_b', 'crate_a']), x, y, 2.2);
      }
  }

  return {
    w, h, biome, kind, walls, doors, decals, props, lamps, lights, dressing,
    free, spawn: { x: w / 2, y: h - 120 },
  };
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
    // melee and build additions
    reach: 1, arc: 1, cleave: 0, meleeVamp: 0, knock: 1,
    shopUp: 1, dark: 0, takeMul: 1, dashCd: 1.6,
  };
}

// A fresh, legal build. Everything that arrives from a client is measured
// against this shape before it is trusted.
function defaultBuild(clsId) {
  const cls = CLASSES[clsId] || CLASSES.grunt;
  return {
    cls: cls.id,
    stats: Object.assign({}, cls.base),
    perks: [],
    look: { body: cls.color, trim: '#e6b450', emblem: 0 },
    level: 1, spent: 0,
  };
}

function makePlayer(id, name) {
  const build = defaultBuild('grunt');
  return {
    id, name, pfp: null, ws: null,
    build, clsId: build.cls, stats: build.stats, perks: [], look: build.look, level: 1,
    x: 0, y: 0, ang: 0,
    hp: 100, maxHp: 100, shield: 50, maxShield: 50, regenT: 0,
    weapon: 'shortblade', ammo: 12, reloadT: 0, fireT: 0, burstT: 0, burstLeft: 0,
    chargeT: 0,
    // melee: one swing is windup -> active -> recovery, with a combo window
    // hanging off the end of the active frames
    swingT: 0, swingPhase: 0, swingStep: 0, comboT: 0, swingAng: 0, swingHit: null,
    downed: false, downT: 0, reviveT: 0, out: false,
    invuln: 0, dashT: 0, dashDX: 0, dashDY: 0, dashCd: 0,
    abCd: 0, ultCharge: 0, ultT: 0, ultKind: null, rebirth: null,
    credits: 0, kills: 0, protocols: {}, choices: null, evq: [],
    pid: null, unlocks: {},
    mods: baseMods(),
    contactCd: 0, flash: 0,
    // run-scoped inventory the new rooms trade in
    keys: 0, tokens: 0, curses: [], shards: {}, chainT: 0, chainId: 0, chainN: 0,
    roomHits: 0, refuseUsed: false, stillT: 0, freeHit: false,
    input: { up: 0, down: 0, left: 0, right: 0, fire: 0, use: 0, ang: 0 },
  };
}

/* --------------------------------------------------------- build validation
   The character file lives on the player's disk, which means it is editable
   with a text editor, which means none of it can be believed. Rather than
   reject a tampered file outright — that punishes people whose save got
   mangled by a bad copy-paste — every field is clamped back into legality and
   the result is what actually gets played. */
function validateBuild(raw, unlocks) {
  const out = { ok: true, warnings: [] };
  const b = (raw && typeof raw === 'object') ? raw : {};

  // class must exist and be owned
  let clsId = typeof b.cls === 'string' && CLASSES[b.cls] ? b.cls : 'grunt';
  if (!classUnlocked({ unlocks }, clsId)) {
    out.warnings.push(`${CLASSES[clsId].name} is not unlocked — fell back to GRUNT.`);
    clsId = FREE_CLASSES[0];
  }
  const cls = CLASSES[clsId];

  // level, and therefore the point budget
  let level = Math.floor(Number(b.level));
  if (!isFinite(level) || level < 1) level = 1;
  if (level > 60) { level = 60; out.warnings.push('Level capped at 60.'); }
  const trained = (unlocks && unlocks.training) || 0;
  const budget = START_POINTS + (level - 1) * POINTS_PER_LEVEL + trained * 2;

  // stats: clamp each to [base, class cap], then trim until the total spend
  // fits the budget. Trimming from the highest stat down keeps the character
  // recognisably the one the player made.
  const stats = {};
  for (const k of STAT_KEYS) {
    const base = cls.base[k];
    const cap = Math.min(STAT_MAX, cls.caps[k]);
    let v = Math.floor(Number(b.stats && b.stats[k]));
    if (!isFinite(v) || v < base) v = base;
    if (v > cap) { v = cap; out.warnings.push(`${STATS[k].name} capped at ${cap} for ${cls.name}.`); }
    stats[k] = v;
  }
  const spend = () => STAT_KEYS.reduce((s, k) => s + (stats[k] - cls.base[k]), 0);
  if (spend() > budget) {
    out.warnings.push('More points spent than this character has earned — trimmed.');
    let guard = 0;
    while (spend() > budget && guard++ < 500) {
      let top = null;
      for (const k of STAT_KEYS) {
        if (stats[k] <= cls.base[k]) continue;
        if (!top || stats[k] > stats[top]) top = k;
      }
      if (!top) break;
      stats[top]--;
    }
  }

  // perks: must exist, must meet their stat requirement, must fit the slots
  const slots = PERK_SLOTS + ((unlocks && unlocks.perkslot) || 0);
  const perks = [];
  for (const id of (Array.isArray(b.perks) ? b.perks : [])) {
    const perk = PERKS[id];
    if (!perk || perks.includes(id)) continue;
    const meets = Object.entries(perk.req).every(([k, v]) => stats[k] >= v);
    if (!meets) { out.warnings.push(`${perk.name} needs more ${Object.keys(perk.req).map(k => STATS[k].short).join('/')} — dropped.`); continue; }
    if (perks.length >= slots) { out.warnings.push('Too many perks — extras dropped.'); break; }
    perks.push(id);
  }

  const hex = v => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : null);
  const look = {
    body: hex(b.look && b.look.body) || cls.color,
    trim: hex(b.look && b.look.trim) || '#e6b450',
    emblem: clamp(Math.floor(Number(b.look && b.look.emblem)) || 0, 0, 7),
  };

  out.build = { cls: clsId, stats, perks, look, level, spent: spend() };
  return out;
}

function classUnlocked(p, clsId) {
  if (FREE_CLASSES.includes(clsId)) return true;
  const entry = UNLOCK_LIST.find(u => u.kind === 'class' && u.cls === clsId);
  if (!entry) return true;
  return !!(p.unlocks && p.unlocks[entry.id]);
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
  // Armoury Access needs to know which family you are carrying, so it is
  // resolved here rather than as a flat table entry.
  if (owned.armoury) {
    const fam = isMelee(p) ? BLADE_LIST : GUN_LIST;
    const t1 = fam.filter(w => w.tier === 1);
    if (t1.length) {
      p.weapon = pick(t1).id;
      p.ammo = magSize(p);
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

/* Turn a build into the numbers the simulation runs on. Order matters and it
   is the same order every time: class base -> stats -> perks -> curses ->
   protocols. Anything that multiplies has to come after everything that adds,
   or a +40 shield bought in a shop would be worth more than one rolled early. */
function applyBuild(p) {
  const cls = CLASSES[p.clsId] || CLASSES.grunt;
  const d = deriveStats(cls, p.stats);
  p.mods = baseMods();
  p.maxHp = Math.round(d.maxHp);
  p.maxShield = Math.round(d.maxShield);
  // Stat scaling is kept separate from the protocol multipliers so a weapon
  // that scales off POWER does not also quietly collect the FINESSE bonus.
  // `mods.dmg` stays at 1 here and is only ever touched by protocols, perks
  // and curses; the stat side is looked up per weapon.
  p.scale = { power: d.dmg, heavy: d.heavyDmg, finesse: 1 + (d.rate - 1) * 0.9 };
  p.mods.rate = d.rate;
  p.mods.crit = d.crit;
  p.mods.reload = d.reload;
  p.mods.shieldRegen = d.shieldRegen;
  p.mods.speed = d.speed;
  p.mods.cd = d.cd;
  p.mods.dashCd = d.dashCd;

  // perks
  p.perkSet = {};
  for (const id of p.perks || []) {
    p.perkSet[id] = 1;
    switch (id) {
      case 'cleave':     p.mods.cleave += 2; break;
      case 'quickdraw':  p.mods.reload *= 0.7; break;
      case 'weakpoint':  p.mods.crit += 0.10; break;
      case 'thickskin':  p.mods.takeMul *= 0.88; break;
      case 'bulwark':    p.mods.shieldRegen *= 2; break;
      case 'lightfoot':  p.mods.speed *= 1.14; break;
      case 'coldcircuit':p.mods.cd *= 0.75; break;
      case 'siphon':     p.mods.meleeVamp += 3; break;
      // the rest are conditional and are read where they apply
      default: break;
    }
  }

  // a blade user has to be in the room to matter, so the frame is tougher
  const W = WEAPONS[p.weapon];
  if (W && W.kind === 'melee') {
    p.maxHp = Math.round(p.maxHp * CFG.MELEE_HP_BONUS);
    p.mods.dashCd *= CFG.MELEE_DASH_MUL;
  }

  for (const c of p.curses || []) {
    const cur = CURSES.find(x => x.id === c);
    if (cur) try { cur.apply(p); } catch (e) { /* a bad curse must not kill the run */ }
  }
  for (const [pid, n] of Object.entries(p.protocols)) {
    const proto = PROTOCOLS.find(x => x.id === pid);
    if (!proto) continue;
    for (let i = 0; i < n; i++) proto.apply(p);
  }
  p.hp = Math.min(p.hp || p.maxHp, p.maxHp);
  p.shield = Math.min(p.shield || p.maxShield, p.maxShield);
}

// Setting a build on a player, from the lobby or from an imported file.
function setBuild(p, raw) {
  const res = validateBuild(raw, p.unlocks);
  p.build = res.build;
  p.clsId = res.build.cls;
  p.stats = res.build.stats;
  p.perks = res.build.perks;
  p.look = res.build.look;
  p.level = res.build.level;
  const cls = CLASSES[p.clsId];
  // pick a starter that suits the class rather than always handing out a gun
  if (!WEAPONS[p.weapon] || !p.weaponChosen) {
    p.weapon = cls.affinity === 'melee' ? STARTER.melee : STARTER.gun;
  }
  p.hp = 0; p.shield = 0;
  applyBuild(p);
  p.hp = p.maxHp; p.shield = p.maxShield;
  return res;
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
      id: p.id, name: p.name, pfp: p.pfp, cls: p.clsId, look: p.look,
      level: p.level, weapon: p.weapon,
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
    const cls = CLASSES[p.clsId] || CLASSES.grunt;
    p.protocols = {}; p.credits = 120;
    p.curses = []; p.keys = 0; p.tokens = 0; p.shards = {};
    p.upgrades = {};                // per-weapon forge tiers, this run only
    p.downed = false; p.out = false; p.ultCharge = 0; p.kills = 0;
    p.refuseUsed = false; p.roomHits = 0;
    p.weapon = cls.affinity === 'melee' ? STARTER.melee : STARTER.gun;
    p.hp = 0; p.shield = 0;
    applyBuild(p);
    p.hp = p.maxHp; p.shield = p.maxShield;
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
  // A door chosen last room decides what this one is. Fixed slots (the first
  // room of a floor, and every boss) ignore it. `forceKind` is the test hook:
  // it outranks the door and survives a fixed slot so a test can ask for a
  // room type and reliably get it on the next slot that can be one.
  const want = room.forceKind || room.nextKind;
  if (!slot.fixed && want && ROOMS[want]) {
    slot.kind = want;
    room.forceKind = null;
  }
  room.nextKind = null;

  const arena = buildArena(room.index, slot.kind, slot.floor);
  room.arena = arena;
  room.kind = slot.kind;
  room.challenge = null; room.chestOpen = false; room.forgeUsed = {}; room.curseOffer = null;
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

  enterRoom(room, slot);

  broadcast(room, {
    t: 'room',
    index: room.index, total: room.layout.length, kind: slot.kind, floor: slot.floor,
    challenge: room.challenge ? { id: room.challenge.id, name: room.challenge.name, blurb: room.challenge.blurb, reward: room.challenge.reward } : null,
    arena: {
      w: arena.w, h: arena.h, biome: arena.biome, kind: arena.kind,
      walls: arena.walls, doors: arena.doors, decals: arena.decals,
      props: arena.props, lamps: arena.lamps, lights: arena.lights,
      dressing: arena.dressing,
    },
  });
}

/* Each room type gets its own opening. The rule the whole set follows: a room
   that costs nothing to walk into has to *say* what it is in one line, and a
   room that can hurt you has to say that before it starts hurting you. */
function enterRoom(room, slot) {
  const floor = slot.floor;
  switch (slot.kind) {
    case 'shop':
      room.phase = 'shop';
      buildShop(room);
      spawnPortals(room);
      banner(room, 'SUPPLY POINT', 'spend your credits — E to buy', 'jade');
      break;

    case 'boss':
      room.phase = 'fight';
      spawnBoss(room, floor);
      banner(room, 'VERITY', 'it is very happy to see you', 'blood');
      break;

    case 'treasure': {
      room.phase = 'clear';
      const a = room.arena;
      // in front of the chest, not inside it
      dropLoot(room, a.w / 2, a.h * 0.46 + 40, rollLoot(room, 2));
      dropLoot(room, a.w / 2 - 90, a.h * 0.46 + 70, 'credits');
      room.stats.rooms++;
      spawnPortals(room);
      banner(room, 'TREASURE', 'take it and go', 'gold');
      break;
    }

    case 'forge':
      room.phase = 'forge';
      buildForge(room);
      spawnPortals(room);
      banner(room, 'THE FORGE', 'stand at the anvil — E to upgrade a weapon', 'ember');
      break;

    case 'rest': {
      room.phase = 'rest';
      for (const p of room.players.values()) {
        if (p.out) continue;
        p.hp = p.maxHp; p.shield = p.maxShield; p.regenT = 0;
      }
      spawnPortals(room);
      banner(room, 'REST', 'patched up — perks are free to move here', 'jade');
      break;
    }

    case 'curse': {
      room.phase = 'curse';
      // offer two, so it is a decision rather than a yes/no
      const pool = CURSES.filter(c => ![...room.players.values()].some(p => (p.curses || []).includes(c.id)));
      const a = pool.length ? pool.slice() : CURSES.slice();
      room.curseOffer = [];
      for (let i = 0; i < 2 && a.length; i++) room.curseOffer.push(a.splice((Math.random() * a.length) | 0, 1)[0]);
      spawnPortals(room);
      banner(room, 'THE BARGAIN', 'stand on a sigil — E to accept. It is permanent.', 'violet');
      break;
    }

    case 'vault': {
      room.phase = 'clear';
      let opened = false;
      for (const p of room.players.values()) {
        if (!p.out && p.keys > 0) { p.keys--; opened = true; break; }
      }
      const a = room.arena;
      if (opened) {
        dropLoot(room, a.w / 2, a.h * 0.46, rollLoot(room, 3));
        dropLoot(room, a.w / 2 - 120, a.h * 0.46 + 60, rollLoot(room, 2));
        dropLoot(room, a.w / 2 + 120, a.h * 0.46 + 60, rollLoot(room, 2));
        banner(room, 'VAULT OPEN', 'the key was worth it', 'gold');
      } else {
        banner(room, 'SEALED', 'no key. nothing here for you.', 'blood');
      }
      room.stats.rooms++;
      spawnPortals(room);
      break;
    }

    case 'challenge': {
      room.phase = 'fight';
      room.challenge = Object.assign({}, pick(CHALLENGES), { failed: false, t: 0 });
      for (const p of room.players.values()) {
        p.roomHits = 0;
        if (room.challenge.id === 'glass') { p.chalHp = p.hp; p.hp = 1; }
      }
      planWaves(room, floor);
      banner(room, room.challenge.name.toUpperCase(), room.challenge.blurb, 'gold');
      break;
    }

    case 'elite':
      room.phase = 'fight';
      planWaves(room, floor);
      room.eliteNext = true;
      banner(room, 'ELITE', 'one of them is much bigger', 'blood');
      break;

    case 'ambush':
      // it reads as a treasure room until the first wave lands
      room.phase = 'fight';
      planWaves(room, floor);
      room.ambush = true;
      room.waveT = 1.9;             // a beat of false calm first
      banner(room, 'TREASURE', 'take it and go', 'gold');
      break;

    default:
      room.phase = 'fight';
      planWaves(room, floor);
      banner(room, `ROOM ${room.index + 1}`, 'clear it', 'gold');
  }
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
      id: p.id, name: p.name, pfp: p.pfp, cls: p.clsId, look: p.look, level: p.level,
      kills: p.kills, credits: p.credits, weapon: p.weapon,
      stats: p.stats, perks: p.perks, curses: p.curses,
      protocols: Object.entries(p.protocols).map(([id, n]) => ({ id, n })),
    })),
  });
}

/* ------------------------------------------------------------------- loot
   Rarity is the whole point: a Treasure room and an Ambush you survived have
   to pay out differently or the door colour was a lie. `floorTier` biases the
   roll up; nothing is ever purely random. */
function rollLoot(room, tier) {
  const bag = [];
  const add = (id, n) => { for (let i = 0; i < n; i++) bag.push(id); };
  add('credits', 4);
  add('health', 3);
  add('shield', 2);
  if (tier >= 1) { add('weapon', 4); add('protocol', 2); }
  if (tier >= 2) { add('protocol', 3); add('shard', 2); add('key', 2); }
  if (tier >= 3) { add('token', 3); add('protocol', 3); add('shard', 2); }
  return pick(bag);
}

function dropLoot(room, x, y, type) {
  const a = room.arena;
  const px = clamp(x, 80, a.w - 80), py = clamp(y, 120, a.h - 80);
  const k = { pid: room.nextPid++, type, x: px, y: py };
  if (type === 'weapon') {
    const tier = Math.min(3, 1 + Math.floor(room.index / 4));
    const pool = WEAPON_LIST.filter(w => w.tier > 0 && w.tier <= tier + 1);
    k.wep = pick(pool).id;
  } else if (type === 'credits') {
    k.type = 'credit';
    k.val = Math.round(rnd(90, 190) * (1 + room.index * 0.08));
  } else if (type === 'health') {
    k.type = 'heal'; k.val = 40;
  } else if (type === 'shard') {
    k.stat = pick(STAT_KEYS);
  }
  room.pickups.push(k);
  return k;
}

/* ------------------------------------------------------------------ forge
   Two offers, both about a weapon you are already carrying, because an
   upgrade to a gun you do not own is just a shop with extra steps. */
const AFFIXES = [
  { id: 'keen',   name: 'Keen',   blurb: '+12% crit chance',      apply: p => { p.mods.crit += 0.12; } },
  { id: 'brutal', name: 'Brutal', blurb: '+20% damage',           apply: p => { p.mods.dmg *= 1.2; } },
  { id: 'swift',  name: 'Swift',  blurb: '+18% attack speed',     apply: p => { p.mods.rate *= 1.18; } },
  { id: 'long',   name: 'Long',   blurb: '+25% reach / pierce +1',apply: p => { p.mods.reach *= 1.25; p.mods.pierce += 1; } },
  { id: 'greedy', name: 'Gilded', blurb: '+40% credits from kills', apply: p => { p.mods.greed *= 1.4; } },
];

function buildForge(room) {
  const a = room.arena;
  const aff = AFFIXES.slice();
  const a1 = aff.splice((Math.random() * aff.length) | 0, 1)[0];
  const a2 = aff.splice((Math.random() * aff.length) | 0, 1)[0];
  room.shop = [
    { i: 0, x: a.w / 2, y: a.h * 0.46 + 24, kind: 'temper', name: 'Temper', blurb: 'Your weapon gains a tier: +18% damage, permanently this run', cost: 0, sold: false },
    { i: 1, x: a.w / 2 - 190, y: a.h * 0.46, kind: 'affix', affix: a1.id, name: a1.name, blurb: a1.blurb, cost: 0, sold: false },
    { i: 2, x: a.w / 2 + 190, y: a.h * 0.46, kind: 'affix', affix: a2.id, name: a2.name, blurb: a2.blurb, cost: 0, sold: false },
  ];
}

// --------------------------------------------------------------- waves
function planWaves(room, floor) {
  const idx = room.index;
  const hard = room.kind === 'elite' || room.kind === 'ambush' || room.kind === 'challenge';
  const budget = (5 + idx * 2.4 + floor * 3) * (hard ? 1.25 : 1);
  const pool = ['grunt', 'rusher', 'drone'];
  if (idx >= 1) pool.push('wisp');
  if (idx >= 2) pool.push('spitter');
  if (idx >= 3) pool.push('cultist');
  if (idx >= 5) pool.push('brute');
  if (idx >= 7) pool.push('revenant');

  room.waves = 2 + (idx > 4 ? 1 : 0);
  room.wave = 0;
  room.spawnQueue = [];
  for (let w = 0; w < room.waves; w++) {
    const list = [];
    let left = Math.round(budget / room.waves) + w;
    const COST = { brute: 3, revenant: 3, spitter: 2, cultist: 2 };
    while (left > 0) {
      const type = pick(pool);
      const cost = COST[type] || 1;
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
    // One elite per Elite room, on the first wave, so the room's whole promise
    // is visible the moment it starts rather than three waves in.
    const elite = !!room.eliteNext;
    if (elite) room.eliteNext = false;
    const hp = Math.round(d.hp * scale * (elite ? ELITE.hpMul : 1));
    room.enemies.push({
      eid: room.nextEid++, type, x, y, ang: 0,
      hp, maxHp: hp,
      r: Math.round(d.r * (elite ? ELITE.rMul : 1)),
      fireT: rnd(0.4, d.fireCd || 1), flash: 0, markT: 0,
      spawnT: 0.55, vx: 0, vy: 0, wob: rnd(0, TAU), scale,
      elite: elite ? 1 : 0,
      dmgMul: elite ? ELITE.dmgMul : 1,
      speedMul: elite ? ELITE.speedMul : 1,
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
  // a melee hit has already rolled its own crit and conditionals, so it
  // arrives pre-multiplied and must not be rolled a second time
  let crit = !!b.crit;
  if (shooter && !b.melee) {
    if (Math.random() < shooter.mods.crit) { dmg *= 2; crit = true; }
    if (shooter.mods.exec && e.hp / e.maxHp < 0.3) dmg *= 1 + shooter.mods.exec;
    if (shooter.perkSet && shooter.perkSet.duelist) {
      let near = 0;
      for (const o of room.enemies) if (d2(o.x, o.y, shooter.x, shooter.y) < 240 * 240) near++;
      if (near <= 1) dmg *= 1.45;
    }
  }
  if (shooter && crit && shooter.mods.vamp) healPlayer(shooter, shooter.mods.vamp);
  if (e.markT > 0) dmg *= 1.3;
  dmg = Math.round(dmg);
  e.hp -= dmg;
  e.flash = 1;
  e.dmgAcc = (e.dmgAcc || 0) + dmg;
  if (crit) e.critAcc = 1;
  if (e.hp <= 0) {
    killEnemy(room, e, shooter);
    // Overkill turns a finishing blow into a small bomb, which is the payoff
    // for a POWER build that has been swinging slowly all room.
    if (shooter && shooter.perkSet && shooter.perkSet.overkill) {
      for (const o of room.enemies) {
        if (o === e || o.spawnT > 0) continue;
        if (d2(o.x, o.y, e.x, e.y) > 110 * 110) continue;
        o.hp -= dmg * 0.4; o.flash = 1; o.dmgAcc = (o.dmgAcc || 0) + dmg * 0.4;
        if (o.hp <= 0) killEnemy(room, o, shooter);
      }
      ev(room, 'boom', { x: Math.round(e.x), y: Math.round(e.y), r: 110 });
      room.enemies = room.enemies.filter(x => x.hp > 0);
    }
  }
}

function hitBoss(room, b) {
  const shooter = room.players.get(b.owner);
  const bs = room.boss;
  let dmg = b.dmg;
  let crit = !!b.crit;
  if (shooter && !b.melee) {
    if (Math.random() < shooter.mods.crit) { dmg *= 2; crit = true; }
    if (shooter.mods.exec && bs.hp / bs.maxHp < 0.3) dmg *= 1 + shooter.mods.exec;
  }
  if (shooter && crit && shooter.mods.vamp) healPlayer(shooter, shooter.mods.vamp);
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
  const worth = e.elite ? ELITE.credits : (d ? d.credits : 8);
  if (killer) {
    killer.kills++;
    killer.credits += Math.round(worth * killer.mods.greed);
    killer.ultCharge = Math.min(ultMax(killer), killer.ultCharge + CFG.ULT_PER_KILL * killer.mods.ult);
    // REAVER's ultimate: kills pay you back and hand the dash straight back
    if (killer.ultKind === 'harvest') { healPlayer(killer, 12); killer.dashCd = 0; }
    if (killer.perkSet && killer.perkSet.phasestep) killer.dashCd = 0;
  }
  // flush the damage that killed it so the number still shows
  if (e.dmgAcc) {
    ev(room, 'dmg', { x: Math.round(e.x), y: Math.round(e.y - e.r), v: Math.round(e.dmgAcc), c: e.critAcc ? 1 : 0 });
    e.dmgAcc = 0; e.critAcc = 0;
  }
  ev(room, 'die', { x: Math.round(e.x), y: Math.round(e.y), c: d ? d.color : '#e6b450', el: e.elite ? 1 : 0 });
  if (e.elite) {
    // an elite is the reason you took the red door, so it always pays
    dropLoot(room, e.x, e.y, rollLoot(room, 2));
    dropLoot(room, e.x + rnd(-50, 50), e.y + rnd(-50, 50), 'credits');
  } else if (Math.random() < 0.14) {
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
    // a hammer's stagger: knocked back, and not doing anything about it
    if (e.stun > 0) {
      e.stun -= dt;
      if (e.kbX || e.kbY) {
        moveCircle(a, e, (e.kbX || 0) * dt, (e.kbY || 0) * dt, e.r);
        e.kbX = (e.kbX || 0) * Math.pow(0.02, dt); e.kbY = (e.kbY || 0) * Math.pow(0.02, dt);
      }
      continue;
    }
    if (e.kbX || e.kbY) {
      moveCircle(a, e, (e.kbX || 0) * dt, (e.kbY || 0) * dt, e.r);
      e.kbX = (e.kbX || 0) * Math.pow(0.02, dt); e.kbY = (e.kbY || 0) * Math.pow(0.02, dt);
      if (Math.abs(e.kbX) < 4) e.kbX = 0;
      if (Math.abs(e.kbY) < 4) e.kbY = 0;
    }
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
    const sp = (e.type === 'grin' ? 130 : d.speed) * (e.speedMul || 1);
    e.vx = (mx / ml) * sp; e.vy = (my / ml) * sp;
    moveCircle(a, e, e.vx * dt, e.vy * dt, e.r);

    // ---- contact damage
    if (d.contact && dist < e.r + CFG.PLAYER_R + 2) {
      if (t.contactCd <= 0 && t.invuln <= 0) {
        damagePlayer(room, t, d.contact * (e.dmgMul || 1), e.x, e.y);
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
            dmg: bl.dmg * (e.dmgMul || 1), team: 1, r: bl.r,
            kind: e.type === 'grin' ? 2 : 1, life: 4,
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
const wep = p => WEAPONS[p.weapon] || WEAPONS[STARTER.gun];
const isMelee = p => wep(p).kind === 'melee';
// A blade has no magazine. Reporting 0 rather than NaN keeps every consumer of
// this — the HUD, the reload path, the tests — on the happy path.
const magSize = p => (isMelee(p) ? 0 : Math.round(wep(p).mag * p.mods.mag));
const klass = p => CLASSES[p.clsId] || CLASSES.grunt;
const ultMax = p => klass(p).ult.charge;
// Which stat a weapon rides on. Heavy melee gets the steeper POWER curve,
// which is what makes a Warhammer build feel different from a Katana one.
function wepScale(p, W) {
  if (!p.scale) return 1;
  if (W.scale === 'power') return W.kind === 'melee' ? p.scale.heavy : p.scale.power;
  return p.scale.finesse;
}
// Forge tempering stacks on top, per weapon, for this run only.
const temper = (p, id) => 1 + 0.18 * ((p.upgrades && p.upgrades[id]) || 0);

function healPlayer(p, v) { p.hp = Math.min(p.maxHp, p.hp + v); }

function damagePlayer(room, p, dmg, sx, sy) {
  if (p.invuln > 0 || p.downed || p.out) return;

  const K = p.perkSet || {};
  // Aegis: at full shield the first hit of a room is simply refused. It reads
  // as a mistake forgiven, which is what a heavy GUARD build is buying.
  if (K.aegis && p.freeHit && p.shield >= p.maxShield) {
    p.freeHit = false;
    p.invuln = Math.max(p.invuln, 0.4);
    ev(room, 'block', { id: p.id, x: Math.round(p.x), y: Math.round(p.y) });
    return;
  }
  if (K.deflect && Math.random() < 0.15) {
    ev(room, 'block', { id: p.id, x: Math.round(p.x), y: Math.round(p.y) });
    return;
  }
  dmg *= p.mods.takeMul;
  if (K.fortress && p.stillT > 1) dmg *= 0.5;

  p.roomHits++;
  if (room.challenge && room.challenge.id === 'untouched') room.challenge.failed = true;

  p.regenT = CFG.SHIELD_DELAY;
  p.flash = 1;
  const hadShield = p.shield;
  let left = dmg;
  if (p.shield > 0) {
    const absorbed = Math.min(p.shield, left);
    p.shield -= absorbed; left -= absorbed;
  }
  if (K.backlash && hadShield > 0 && p.shield <= 0) {
    const base = Math.atan2(p.y - sy, p.x - sx);
    for (let i = 0; i < 8; i++) {
      const ang = base + (i - 3.5) * 0.24;
      spawnBullet(room, {
        x: p.x, y: p.y, vx: Math.cos(ang) * 640, vy: Math.sin(ang) * 640,
        dmg: 12, team: 0, owner: p.id, r: 4, kind: 0, life: 0.9,
      });
    }
  }
  p.hp -= left;
  ev(room, 'phit', { id: p.id, x: Math.round(p.x), y: Math.round(p.y), v: Math.round(dmg) });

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
    if (p.rebirth) {                      // a rebirth ultimate, if one is up
      p.x = p.rebirth.x; p.y = p.rebirth.y;
      p.hp = p.maxHp; p.shield = p.maxShield; p.invuln = 1.6;
      p.rebirth = null;
      ev(room, 'rebirth', { id: p.id, x: Math.round(p.x), y: Math.round(p.y) });
      return;
    }
    // Refuse to Die: once a room, a killing blow leaves you on your feet at 1.
    if (K.refuse && !p.refuseUsed) {
      p.refuseUsed = true;
      p.hp = 1; p.invuln = Math.max(p.invuln, 1.2);
      ev(room, 'refuse', { id: p.id, x: Math.round(p.x), y: Math.round(p.y), name: p.name });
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
    p.dashCd = Math.max(0, p.dashCd - dt);
    if (p.chainT > 0) { p.chainT -= dt; if (p.chainT <= 0) p.chainN = 0; }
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
    // the lunge is a short burst of movement carried by the swing itself
    if (p.lungeT > 0) { vx += p.lungeVX; vy += p.lungeVY; }
    if (p.kbX) { vx += p.kbX; p.kbX *= Math.pow(0.02, dt); if (Math.abs(p.kbX) < 4) p.kbX = 0; }
    if (p.kbY) { vy += p.kbY; p.kbY *= Math.pow(0.02, dt); if (Math.abs(p.kbY) < 4) p.kbY = 0; }
    p.lastVX = vx; p.lastVY = vy;
    p.stillT = (Math.abs(vx) + Math.abs(vy) < 6) ? p.stillT + dt : 0;
    moveCircle(a, p, vx * dt, vy * dt, CFG.PLAYER_R);

    // ---- attacking. A blade and a gun are the same button; which one you are
    // holding decides whether that button starts a swing or pulls a trigger.
    const W = wep(p);
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) { p.ammo = magSize(p); ev(room, 'reloaded', { id: p.id }); }
    }
    p.fireT = Math.max(0, p.fireT - dt);
    if (W.kind === 'melee') {
      // Steel Only forbids the trigger, not the blade, so melee is untouched
      updateMelee(room, p, dt);
    } else {
      const banned = room.challenge && room.challenge.id === 'blades';
      const wantsFire = p.input.fire && (W.auto || !p.firedThisPress) && !banned;
      if (wantsFire && p.reloadT <= 0 && p.fireT <= 0) {
        if (p.ammo <= 0) startReload(room, p);
        else { fire(room, p); p.firedThisPress = true; }
      }
      if (p.input.fire && banned && !p.firedThisPress) {
        p.firedThisPress = true;
        evTo(p, 'nope', { m: 'Steel only in here.' });
      }
      if (!p.input.fire) p.firedThisPress = false;
    }

    // ---- pickups
    for (let i = room.pickups.length - 1; i >= 0; i--) {
      const k = room.pickups[i];
      if (d2(p.x, p.y, k.x, k.y) > 34 * 34) continue;
      if (k.type === 'heal') { healPlayer(p, k.val); ev(room, 'pick', { id: p.id, type: 'heal', v: k.val }); }
      else if (k.type === 'credit') { p.credits += k.val; ev(room, 'pick', { id: p.id, type: 'credit', v: k.val }); }
      else if (k.type === 'shield') { p.shield = p.maxShield; ev(room, 'pick', { id: p.id, type: 'shield' }); }
      else if (k.type === 'key') { p.keys++; ev(room, 'pick', { id: p.id, type: 'key' }); }
      else if (k.type === 'token') { p.tokens++; ev(room, 'pick', { id: p.id, type: 'token' }); }
      else if (k.type === 'protocol') { p.choices = rollProtocols(p); ev(room, 'pick', { id: p.id, type: 'protocol' }); }
      else if (k.type === 'shard') {
        // a run-only stat point: it respects the class cap like everything else
        const cls = klass(p);
        const cap = Math.min(STAT_MAX, cls.caps[k.stat]);
        if (p.stats[k.stat] < cap) {
          p.stats[k.stat]++;
          p.shards[k.stat] = (p.shards[k.stat] || 0) + 1;
          const hp = p.hp, sh = p.shield;
          applyBuild(p);
          p.hp = Math.min(p.maxHp, hp + 9); p.shield = Math.min(p.maxShield, sh);
          ev(room, 'pick', { id: p.id, type: 'shard', s: k.stat });
        } else {
          p.credits += 120;
          evTo(p, 'nope', { m: `${STATS[k.stat].name} is already capped — took credits instead.` });
        }
      } else if (k.type === 'weapon') {
        const old = p.weapon;
        p.weapon = k.wep; p.ammo = magSize(p); p.reloadT = 0;
        p.swingPhase = 0; p.comboT = 0; p.swingStep = 0;
        p.weaponChosen = true;
        const hp = p.hp / Math.max(1, p.maxHp);
        applyBuild(p);                 // the melee health bonus is weapon-shaped
        p.hp = Math.max(1, Math.round(p.maxHp * hp));
        ev(room, 'pick', { id: p.id, type: 'weapon', w: k.wep });
        k.type = 'weapon'; k.wep = old; k.x = p.x + rnd(-40, 40); k.y = p.y + rnd(-40, 40);
        continue;                      // swap: the old one stays on the floor
      }
      room.pickups.splice(i, 1);
    }
  }
}

function startReload(room, p) {
  if (isMelee(p)) return;
  if (p.reloadT > 0 || p.ammo >= magSize(p)) return;
  p.reloadT = wep(p).reload * p.mods.reload;
  ev(room, 'reload', { id: p.id, t: +p.reloadT.toFixed(2) });
}

function fire(room, p) {
  const W = wep(p);
  const blade = p.ultKind === 'blade';
  const rate = (60 / W.rpm) / (p.mods.rate * (blade ? 2 : 1));
  p.fireT = rate;
  p.ammo--;

  const spread = W.spread + p.mods.spread;
  const shots = (W.pellets || 1) + p.mods.extra;
  const dmg = W.dmg * wepScale(p, W) * p.mods.dmg * temper(p, W.id);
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

/* ======================================================== MELEE
   One swing is windup -> active -> recovery, and a combo window hangs off the
   end of the active frames. That shape is what every melee system worth
   copying has in common: the windup is the telegraph, the active frames are
   the promise, and the recovery is the price you pay for missing. Reading a
   fight is only possible because those three are distinct.

   A swing is resolved against the arc every tick it is live, but each target
   can only be caught once per swing, so a slow weapon does not shred someone
   standing still just by overlapping them for longer. */
function startSwing(room, p) {
  const W = wep(p);
  if (p.swingPhase) return;
  const rate = 1 / Math.max(0.2, p.mods.rate);
  const step = (p.comboT > 0 && W.cmb > 0) ? (p.swingStep % W.steps.length) : 0;
  p.swingStep = step;
  p.swingPhase = 1;
  p.swingT = W.wind * rate;
  p.swingAng = p.ang;
  p.swingHit = new Set();
  // the lunge closes the last stretch so a blade user is not permanently one
  // step short of the thing they are trying to hit
  const lunge = (W.lunge || 0) * (step === W.steps.length - 1 ? 1.3 : 1);
  if (lunge > 0) {
    p.lungeVX = Math.cos(p.ang) * lunge / CFG.LUNGE_TIME;
    p.lungeVY = Math.sin(p.ang) * lunge / CFG.LUNGE_TIME;
    p.lungeT = CFG.LUNGE_TIME;
  }
  ev(room, 'swing', {
    id: p.id, x: Math.round(p.x), y: Math.round(p.y), a: +p.ang.toFixed(2),
    w: W.id, st: step, reach: Math.round(W.reach * p.mods.reach),
    arc: +(W.arc * p.mods.arc).toFixed(2), t: +((W.wind + W.act) * rate).toFixed(2),
  });
}

function updateMelee(room, p, dt) {
  const W = wep(p);
  if (W.kind !== 'melee') { p.swingPhase = 0; return; }
  const rate = 1 / Math.max(0.2, p.mods.rate);

  if (p.lungeT > 0) p.lungeT -= dt;
  if (p.comboT > 0) {
    p.comboT -= dt;
    if (p.comboT <= 0) p.swingStep = 0;
  }

  if (p.swingPhase) {
    p.swingT -= dt;
    if (p.swingPhase === 2) resolveSwing(room, p, W);
    if (p.swingT <= 0) {
      if (p.swingPhase === 1) { p.swingPhase = 2; p.swingT = W.act * rate; resolveSwing(room, p, W); }
      else if (p.swingPhase === 2) {
        p.swingPhase = 3;
        p.swingT = W.rec * rate * p.mods.reload;
        // the combo window opens the moment the arc closes
        p.comboT = W.cmb > 0 ? W.cmb * rate : 0;
        p.swingStep = (p.swingStep + 1) % W.steps.length;
      } else { p.swingPhase = 0; p.swingT = 0; }
    }
    return;
  }

  if (p.input.fire && p.reloadT <= 0) startSwing(room, p);
}

function resolveSwing(room, p, W) {
  const reach = W.reach * p.mods.reach + CFG.PLAYER_R;
  const half = (W.arc * p.mods.arc) / 2;
  const stepMul = W.steps[p.swingStep] || 1;
  const base = W.dmg * stepMul * wepScale(p, W) * p.mods.dmg * temper(p, W.id);
  const maxHits = (W.cleave || 1) + p.mods.cleave;
  let hits = 0;

  const inArc = (tx, ty, tr) => {
    const dx = tx - p.x, dy = ty - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist > reach + tr) return false;
    let d = Math.atan2(dy, dx) - p.swingAng;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    // a wide target standing close is inside the arc even off-centre
    const slack = dist > 1 ? Math.atan2(tr, Math.max(1, dist)) : Math.PI;
    return Math.abs(d) <= half + slack;
  };

  for (const e of room.enemies) {
    if (hits >= maxHits) break;
    if (e.spawnT > 0 || p.swingHit.has(e.eid)) continue;
    if (!inArc(e.x, e.y, e.r)) continue;
    p.swingHit.add(e.eid);
    hits++;
    landMelee(room, p, W, e, base, false);
  }
  if (room.boss && hits < maxHits && !p.swingHit.has('boss')) {
    const b = room.boss;
    if (inArc(b.x, b.y, b.r)) {
      p.swingHit.add('boss');
      landMelee(room, p, W, b, base, true);
    }
  }
}

function landMelee(room, p, W, target, base, boss) {
  let dmg = base;

  // --- conditional damage, the stuff that makes a build feel like a build
  if (W.behind) {                       // daggers reward getting round the back
    let d = Math.atan2(p.y - target.y, p.x - target.x) - (target.ang || 0);
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    if (Math.abs(d) < 1.1) dmg *= W.behind;
  }
  if (W.ramp) {                          // katana: consecutive hits ramp up
    const id = boss ? -1 : target.eid;
    if (p.chainId === id && p.chainT > 0) p.chainN = Math.min(6, p.chainN + 1);
    else { p.chainId = id; p.chainN = 0; }
    p.chainT = 1.6;
    dmg *= 1 + W.ramp * p.chainN;
  }
  if (p.perkSet && p.perkSet.ramp) {
    const id = boss ? -1 : target.eid;
    if (p.chainId === id && p.chainT > 0) p.chainN = Math.min(5, p.chainN + 1);
    else { p.chainId = id; p.chainN = 0; }
    p.chainT = 1.6;
    dmg *= 1 + 0.08 * p.chainN;
  }
  if (p.perkSet && p.perkSet.crush && Math.hypot(target.vx || 0, target.vy || 0) < 12) dmg *= 1.25;
  if (p.perkSet && p.perkSet.momentum) {
    const sp = Math.hypot(p.lastVX || 0, p.lastVY || 0);
    dmg *= 1 + 0.30 * clamp(sp / (CFG.BASE_SPEED * p.mods.speed), 0, 1);
  }
  if (p.perkSet && p.perkSet.laststand && p.hp < p.maxHp * 0.3) dmg *= 1.35;
  if (p.mods.exec && target.hp < target.maxHp * 0.3) dmg *= 1 + p.mods.exec;

  const crit = Math.random() < p.mods.crit;
  if (crit) dmg *= 2;

  // a shockwave weapon hits everything nearby, not just the arc
  if (W.shock) {
    ev(room, 'shock', { x: Math.round(p.x), y: Math.round(p.y), r: W.shock });
    for (const e of room.enemies) {
      if (e === target || e.spawnT > 0) continue;
      if (d2(e.x, e.y, p.x, p.y) < W.shock * W.shock) {
        e.hp -= dmg * 0.4;
        e.flash = 1; e.dmgAcc = (e.dmgAcc || 0) + dmg * 0.4;
        if (e.hp <= 0) killEnemy(room, e, p);
      }
    }
    room.enemies = room.enemies.filter(e => e.hp > 0);
  }

  const shot = { dmg, owner: p.id, crit, melee: 1, ignoreShield: W.ignoreShield ? 1 : 0 };
  if (boss) hitBoss(room, shot);
  else hitEnemy(room, target, shot);

  // knockback and stagger
  const kb = (W.knock || 0) * p.mods.knock;
  if (kb && !boss) {
    const a = Math.atan2(target.y - p.y, target.x - p.x);
    target.kbX = (target.kbX || 0) + Math.cos(a) * kb;
    target.kbY = (target.kbY || 0) + Math.sin(a) * kb;
    if (W.stun) target.stun = Math.max(target.stun || 0, W.stun);
  }

  // lifesteal, from the weapon and from perks
  const heal = (W.vamp || 0) + p.mods.meleeVamp + (crit ? p.mods.vamp : 0);
  if (heal > 0) healPlayer(p, heal);

  ev(room, 'melee', {
    id: p.id, x: Math.round(target.x), y: Math.round(target.y),
    a: +p.swingAng.toFixed(2), c: crit ? 1 : 0, w: W.id,
  });
}

// ------------------------------------------------------------- abilities
// Every class gets a movement answer or a survival answer, because a build
// with neither cannot be played. Which one you get is the class's whole pitch.
function useAbility(room, p) {
  if (p.abCd > 0 || p.downed || p.out) return;
  if (room.challenge && room.challenge.id === 'nodash') {
    return evTo(p, 'nope', { m: 'No abilities in here.' });
  }
  const A = klass(p);
  p.abCd = A.ability.cd * p.mods.cd;
  if (p.mods.phase) p.invuln = Math.max(p.invuln, 1.0);

  const aimDash = (time, invuln) => {
    let dx = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
    let dy = (p.input.down ? 1 : 0) - (p.input.up ? 1 : 0);
    if (!dx && !dy) { dx = Math.cos(p.ang); dy = Math.sin(p.ang); }
    const l = Math.hypot(dx, dy) || 1;
    p.dashDX = dx / l; p.dashDY = dy / l;
    p.dashT = time;
    p.invuln = Math.max(p.invuln, invuln);
  };

  switch (p.clsId) {
    case 'swift':
      aimDash(CFG.DASH_TIME, 0.45);
      break;

    case 'grunt':
      // a plate that eats fire from the front, which is the only reason a
      // GRUNT gets to stand in the open at all
      addZone(room, { x: p.x, y: p.y, r: 150, kind: 'ward', t: 4, ang: p.ang, owner: p.id });
      p.shield = Math.min(p.maxShield, p.shield + 30);
      break;

    case 'heavy': {
      addZone(room, { x: p.x, y: p.y, r: 190, kind: 'quake', t: 0.45 });
      for (const e of room.enemies) {
        const q = d2(e.x, e.y, p.x, p.y);
        if (q > 190 * 190) continue;
        const ang = Math.atan2(e.y - p.y, e.x - p.x);
        e.kbX = (e.kbX || 0) + Math.cos(ang) * 420;
        e.kbY = (e.kbY || 0) + Math.sin(ang) * 420;
        e.stun = Math.max(e.stun || 0, 0.8);
        e.hp -= 24 * p.scale.heavy; e.flash = 1;
        e.dmgAcc = (e.dmgAcc || 0) + 24 * p.scale.heavy;
      }
      for (const e of room.enemies.slice()) if (e.hp <= 0) killEnemy(room, e, p);
      ev(room, 'shock', { x: Math.round(p.x), y: Math.round(p.y), r: 190 });
      break;
    }

    case 'scout':
      for (const e of room.enemies) e.markT = 6;
      addZone(room, { x: p.x, y: p.y, r: 520, kind: 'recon', t: 0.6 });
      break;

    case 'warden':
      for (const o of room.players.values()) {
        if (o.out || o.downed) continue;
        if (d2(o.x, o.y, p.x, p.y) < 240 * 240) healPlayer(o, 42);
      }
      addZone(room, { x: p.x, y: p.y, r: 240, kind: 'heal', t: 0.7 });
      break;

    case 'reaver': {
      // dash *through* things and cut everything on the way
      aimDash(CFG.DASH_TIME * 1.35, 0.5);
      const dmg = 34 * p.scale.heavy * p.mods.dmg;
      for (const e of room.enemies) {
        if (d2(e.x, e.y, p.x, p.y) > 260 * 260) continue;
        let d = Math.atan2(e.y - p.y, e.x - p.x) - Math.atan2(p.dashDY, p.dashDX);
        while (d > Math.PI) d -= TAU;
        while (d < -Math.PI) d += TAU;
        if (Math.abs(d) > 0.9) continue;
        hitEnemy(room, e, { dmg, owner: p.id, melee: 1 });
      }
      healPlayer(p, 8);
      break;
    }
  }
  ev(room, 'ability', { id: p.id, cls: p.clsId, x: Math.round(p.x), y: Math.round(p.y), a: +p.ang.toFixed(2) });
}

function useUlt(room, p) {
  if (p.downed || p.out) return;
  if (p.ultCharge < ultMax(p)) return;
  if (room.challenge && room.challenge.id === 'nodash') {
    return evTo(p, 'nope', { m: 'No abilities in here.' });
  }
  p.ultCharge = 0;
  const A = klass(p);

  switch (p.clsId) {
    case 'swift': p.ultKind = 'blade'; p.ultT = 7; break;
    case 'grunt': p.ultKind = 'hold'; p.ultT = 8; p.mods.takeMul *= 0.4; break;
    case 'heavy': p.ultKind = 'overkill'; p.ultT = 8; break;
    case 'reaver': p.ultKind = 'harvest'; p.ultT = 9; break;
    case 'warden': {
      for (const o of room.players.values()) {
        if (o.downed) {
          o.downed = false; o.hp = Math.round(o.maxHp * 0.5); o.invuln = 1.6;
          ev(room, 'revived', { id: o.id, name: o.name, by: p.name });
        }
        if (!o.out) o.shield = o.maxShield;
      }
      break;
    }
    case 'scout': {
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
  }
  ev(room, 'ult', { id: p.id, name: A.ult.name, cls: p.clsId });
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
/* Doors are the choice the run is actually made of, so each one advertises
   exactly what is behind it — a colour and an icon, decided here and read by
   the client. The last slot of a floor always leads to the boss, because a
   boss you can dodge is not a boss. */
function spawnPortals(room) {
  const a = room.arena;
  const next = room.layout[room.index + 1];
  let kinds;
  if (!next) kinds = ['none'];
  else if (next.fixed) kinds = [next.kind];      // boss, or a floor opener
  else kinds = rollDoorKinds(room, 2 + (Math.random() < 0.55 ? 1 : 0));

  // portals sit in the doors cut into the top wall
  const slots = a.doors.slice();
  const chosen = [];
  if (kinds.length === 1) chosen.push(slots[1]);
  else if (kinds.length === 2) chosen.push(slots[0], slots[2]);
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

  // --- challenge payout. The rule was announced on the way in, so the only
  // honest thing to do here is check it and say plainly whether it was met.
  if (room.challenge) {
    const c = room.challenge;
    if (c.id === 'timed' && c.t > c.time) c.failed = true;
    if (c.id === 'untouched' && [...room.players.values()].some(p => p.roomHits > 0)) c.failed = true;
    if (!c.failed) {
      for (const p of room.players.values()) if (!p.out) p.credits += Math.round(c.reward * p.mods.greed);
      dropLoot(room, room.arena.w / 2, room.arena.h * 0.4, rollLoot(room, 2));
      banner(room, 'CHALLENGE MET', `+${c.reward} credits each`, 'gold');
    } else {
      banner(room, 'CHALLENGE FAILED', c.blurb, 'blood');
    }
    // Glass hands your health back either way — it was a rule, not a punishment
    if (c.id === 'glass') {
      for (const p of room.players.values()) if (p.chalHp) { p.hp = Math.max(p.hp, p.chalHp); p.chalHp = 0; }
    }
    room.challenge = null;
  } else if (room.kind === 'ambush') {
    // the room lied to you on the way in, so it pays for it on the way out
    const a = room.arena;
    dropLoot(room, a.w / 2, a.h * 0.46, rollLoot(room, 3));
    dropLoot(room, a.w / 2 - 110, a.h * 0.46 + 50, 'credits');
    banner(room, 'AMBUSH SURVIVED', 'now you can have it', 'gold');
  } else {
    banner(room, 'ROOM CLEAR', 'pick a door', 'jade');
  }

  spawnPortals(room);
  for (const p of room.players.values()) {
    if (p.out) continue;
    p.credits += 30;
    if (p.perkSet && p.perkSet.secondwind) healPlayer(p, 25);
    if (p.downed) { p.downed = false; p.hp = Math.round(p.maxHp * 0.3); ev(room, 'revived', { id: p.id, name: p.name, by: 'the lull' }); }
  }
  ev(room, 'clear', {});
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
  // stock one of each family so a blade build is never shopping at a gun store
  const guns = GUN_LIST.filter(w => w.tier > 0 && w.tier <= tier + 1);
  const blades = BLADE_LIST.filter(w => w.tier > 0 && w.tier <= tier + 1);
  const g1 = pick(guns.length ? guns : GUN_LIST);
  const b1 = pick(blades.length ? blades : BLADE_LIST);
  room.shop = [
    { i: 0, x: a.w * 0.26, y: a.h * 0.45, kind: 'weapon', wep: g1.id, name: g1.name, blurb: g1.blurb, cost: g1.cost, sold: false },
    { i: 1, x: a.w * 0.50, y: a.h * 0.45, kind: 'weapon', wep: b1.id, name: b1.name, blurb: b1.blurb, cost: b1.cost, sold: false },
    { i: 2, x: a.w * 0.74, y: a.h * 0.45, kind: 'protocol', name: 'Protocol Cache', blurb: 'Choose one of three upgrades', cost: 260, sold: false },
    { i: 3, x: a.w * 0.32, y: a.h * 0.70, kind: 'heal', name: 'Med Kit', blurb: 'Full health and shield', cost: 180, sold: false },
    { i: 4, x: a.w * 0.50, y: a.h * 0.70, kind: 'shield', name: 'Plate Carrier', blurb: '+25 max shield, permanent', cost: 300, sold: false },
    { i: 5, x: a.w * 0.68, y: a.h * 0.70, kind: 'key', name: 'Vault Key', blurb: 'Opens one vault door', cost: 340, sold: false },
  ];
}

// E is one verb — "use the thing I am standing next to" — and it means
// something different in every room type. Keeping it one key means players
// never have to learn a second one.
function tryBuy(room, p) {
  if (room.phase === 'curse') return tryCurse(room, p);
  if (room.phase !== 'shop' && room.phase !== 'forge') return;
  for (const s of room.shop) {
    if (s.sold) continue;
    if (d2(p.x, p.y, s.x, s.y) > 74 * 74) continue;

    // ---- the forge trades tokens, not credits
    if (room.phase === 'forge') {
      const W = wep(p);
      if (p.tokens <= 0) {
        const cost = 260;
        if (p.credits < cost) return evTo(p, 'nope', { m: 'Need a forge token or 260 credits' });
        p.credits -= cost;
      } else p.tokens--;

      if (s.kind === 'temper') {
        p.upgrades[W.id] = (p.upgrades[W.id] || 0) + 1;
        ev(room, 'forged', { id: p.id, name: `${W.name} tempered`, w: W.id });
      } else {
        const aff = AFFIXES.find(x => x.id === s.affix);
        if (aff) { aff.apply(p); p.affixes = (p.affixes || []).concat(aff.id); }
        ev(room, 'forged', { id: p.id, name: `${W.name} — ${s.name}`, w: W.id });
      }
      // one forge use per player, not per room, or a rich squad empties it
      room.forgeUsed[p.id] = true;
      s.takenBy = (s.takenBy || []).concat(p.id);
      return;
    }

    const cost = Math.round(s.cost * p.mods.shopUp);
    if (p.credits < cost) { evTo(p, 'nope', { m: 'Not enough credits' }); return; }
    p.credits -= cost;
    s.sold = true;
    if (s.kind === 'weapon') {
      p.weapon = s.wep; p.ammo = magSize(p); p.reloadT = 0;
      p.swingPhase = 0; p.comboT = 0; p.swingStep = 0; p.weaponChosen = true;
      const frac = p.hp / Math.max(1, p.maxHp);
      applyBuild(p);
      p.hp = Math.max(1, Math.round(p.maxHp * frac));
    } else if (s.kind === 'protocol') p.choices = rollProtocols(p);
    else if (s.kind === 'heal') { p.hp = p.maxHp; p.shield = p.maxShield; }
    else if (s.kind === 'shield') { p.maxShield += 25; p.shield = p.maxShield; }
    else if (s.kind === 'key') p.keys++;
    ev(room, 'bought', { id: p.id, name: s.name });
    return;
  }
}

// A curse is permanent for the run and it is taken individually, so one player
// can gamble while the rest of the squad does not.
function tryCurse(room, p) {
  if (!room.curseOffer || !room.curseOffer.length) return;
  const a = room.arena;
  const spots = room.curseOffer.map((c, i) => ({
    c, x: a.w / 2 + (i === 0 ? -200 : 200), y: a.h * 0.46 + 90,
  }));
  for (const s of spots) {
    if (d2(p.x, p.y, s.x, s.y) > 74 * 74) continue;
    if ((p.curses || []).includes(s.c.id)) return evTo(p, 'nope', { m: 'Already carrying that one.' });
    p.curses = (p.curses || []).concat(s.c.id);
    const frac = p.hp / Math.max(1, p.maxHp);
    applyBuild(p);
    p.hp = Math.max(1, Math.round(p.maxHp * frac));
    ev(room, 'cursed', { id: p.id, name: s.c.name, cost: s.c.cost, gain: s.c.gain });
    banner(room, s.c.name.toUpperCase(), `${p.name}: ${s.c.cost} / ${s.c.gain}`, 'violet');
    return;
  }
}

const OPEN_PHASES = { clear: 1, shop: 1, forge: 1, rest: 1, curse: 1 };

function updatePortals(room, dt) {
  if (!OPEN_PHASES[room.phase]) return;
  if (room.countdown > 0) {
    room.countdown -= dt;
    if (room.countdown <= 0) {
      // the door's colour was the promise; this is where it is kept
      room.nextKind = room.chosenPortal && room.chosenPortal !== 'none' ? room.chosenPortal : null;
      nextRoom(room);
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
  // the challenge clock only runs while the room is live
  if (room.challenge && room.phase === 'fight') {
    room.challenge.t += dt;
    if (room.challenge.time && room.challenge.t > room.challenge.time && !room.challenge.failed) {
      room.challenge.failed = true;
      ev(room, 'chalfail', { id: room.challenge.id });
    }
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
    cl: p.clsId, w: p.weapon, ult: p.ultKind ? 1 : 0,
    // the swing the client draws: phase, step and the angle it was thrown at
    sw: p.swingPhase, ss: p.swingStep, sa: +p.swingAng.toFixed(2),
  }));
  const es = room.enemies.map(e => [
    e.eid, e.type, Math.round(e.x), Math.round(e.y), +e.ang.toFixed(2),
    Math.round(e.hp), e.maxHp, +e.flash.toFixed(2), e.markT > 0 ? 1 : 0,
    +Math.max(0, e.spawnT).toFixed(2), e.elite ? 1 : 0,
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
  const pk = room.pickups.map(k => [k.pid, k.type, Math.round(k.x), Math.round(k.y), k.wep || k.stat || 0]);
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
    kd: room.kind || 'fight',
    ps, es, bn, bd, zn, pk, boss,
    po: room.portals.map(x => [Math.round(x.x), Math.round(x.y), x.kind]),
    cd: room.countdown > 0 ? +room.countdown.toFixed(1) : 0,
    sh: room.shop.map(s => [s.i, Math.round(s.x), Math.round(s.y), s.kind, s.name,
      Math.round(s.cost * (s.kind === 'temper' || s.kind === 'affix' ? 0 : 1)),
      s.sold ? 1 : 0, s.blurb, s.wep || 0]),
    // the two sigils in a Curse room, and the live challenge clock
    cu: room.curseOffer ? room.curseOffer.map((c, i) => [
      Math.round(room.arena.w / 2 + (i === 0 ? -200 : 200)), Math.round(room.arena.h * 0.46 + 90),
      c.id, c.name, c.cost, c.gain,
    ]) : 0,
    ch: room.challenge ? [room.challenge.id, room.challenge.name,
      room.challenge.time ? +Math.max(0, room.challenge.time - room.challenge.t).toFixed(1) : 0,
      room.challenge.failed ? 1 : 0] : 0,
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
      ab: +p.abCd.toFixed(1), abm: klass(p).ability.cd * p.mods.cd,
      uc: +p.ultCharge.toFixed(1), um: ultMax(p),
      ch: p.choices, kills: p.kills,
      pr: Object.entries(p.protocols).map(([id, n]) => [id, n]),
      // run inventory the new rooms trade in
      ky: p.keys, tk: p.tokens, cz: p.curses,
      st: p.stats, pk: p.perks,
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
  stats: STATS, statKeys: STAT_KEYS,
  rules: { statMin: STAT_MIN, statMax: STAT_MAX, startPoints: START_POINTS, perLevel: POINTS_PER_LEVEL, perkSlots: PERK_SLOTS },
  classes: Object.fromEntries(Object.entries(CLASSES).map(([k, v]) => [k, {
    id: v.id, name: v.name, color: v.color, sprite: v.sprite,
    hp: v.hp, shield: v.shield, speed: v.speed,
    base: v.base, caps: v.caps, affinity: v.affinity,
    ability: v.ability, ult: v.ult, blurb: v.blurb,
  }])),
  perks: PERK_LIST.map(p => ({ id: p.id, name: p.name, tier: p.tier, req: p.req, blurb: p.blurb })),
  weapons: WEAPONS,
  rooms: ROOMS,
  curses: CURSES.map(c => ({ id: c.id, name: c.name, cost: c.cost, gain: c.gain })),
  challenges: CHALLENGES.map(c => ({ id: c.id, name: c.name, blurb: c.blurb, reward: c.reward })),
  drops: DROPS, rarity: RARITY,
  protocols: PROTOCOLS.map(p => ({ id: p.id, name: p.name, blurb: p.blurb, rarity: p.rarity })),
  unlocks: UNLOCK_LIST.map(u => ({
    id: u.id, kind: u.kind, cls: u.cls || null, name: u.name,
    blurb: u.blurb, costs: u.costs,
  })),
  freeClasses: FREE_CLASSES,
};

wss.on('connection', (ws) => {
  let room = null, player = null, pendingPid = null;

  function bindProfile(p, pid) {
    const id = pid || pendingPid;
    if (!id) return;
    p.pid = id;
    const prof = Profiles.get(id);
    p.unlocks = prof.unlocks;
    // the point budget depends on what has been unlocked, so re-validate the
    // build now that we know who this is
    setBuild(p, p.build);
    send(p.ws, { t: 'profile', p: Profiles.view(prof) });
    send(p.ws, { t: 'build', b: p.build, warnings: [] });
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
      // The whole character arrives as one object, whether it came from the
      // creator UI or off the player's disk. Either way it is validated, and
      // the validated version — not the one that was sent — is what is kept.
      case 'build': {
        if (!player) return;
        if (room && room.state === 'run') return fail('Not during a run.');
        const res = setBuild(player, m.b);
        send(ws, { t: 'build', b: player.build, warnings: res.warnings });
        broadcast(room, roster(room));
        break;
      }
      case 'weapon': {
        // family preference in the lobby: gun or blade to start with
        if (!player || room.state === 'run') return;
        const W = WEAPONS[m.id];
        if (!W || W.tier !== 0) return;
        player.weapon = W.id;
        player.weaponChosen = true;
        applyBuild(player);
        player.hp = player.maxHp; player.shield = player.maxShield;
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
        if (m.keys != null) player.keys = Number(m.keys);
        if (m.tokens != null) player.tokens = Number(m.tokens);
        if (m.wep && WEAPONS[m.wep]) {
          player.weapon = m.wep; player.weaponChosen = true;
          player.ammo = magSize(player);
          player.swingPhase = 0; player.comboT = 0; player.swingStep = 0;
          applyBuild(player);
          player.hp = player.maxHp; player.shield = player.maxShield;
        }
        if (m.nextkind && ROOMS[m.nextkind]) room.forceKind = m.nextkind;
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
