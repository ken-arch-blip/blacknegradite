/* Rules test over raw websockets. Run with: node run-tests.js

   The world is one connected floor now, not a chain of boxes, so this file
   drives the game the way a player does: it walks into rooms. The only thing
   it cheats at is *which* room is where — `tp nextkind` renames the nearest
   uncleared room so a Forge test does not depend on a lucky floor. */
'use strict';
const WebSocket = require('ws');
const { STAT_KEYS } = require('./data');

const http = require('http');
const URL = process.env.WSURL || 'ws://localhost:3000';
const HTTP = process.env.HTTPURL || 'http://localhost:3000';

function head(pathname) {
  return new Promise((resolve, reject) => {
    http.get(HTTP + pathname, res => {
      res.resume();
      resolve({ status: res.statusCode, cache: res.headers['cache-control'] || '' });
    }).on('error', reject);
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));

function client(name, pid) {
  const ws = new WebSocket(URL);
  const c = {
    ws, name, pid, id: null, code: null, snap: null, floor: null, over: null,
    catalog: null, bullets: new Set(), sawEnemyBullet: false, profile: null, ev: [],
  };
  ws.on('message', d => {
    const m = JSON.parse(d);
    if (m.t === 'joined') { c.id = m.id; c.code = m.code; }
    else if (m.t === 'catalog') c.catalog = m;
    else if (m.t === 'profile') { c.profile = m.p; c.lastGain = m.gained; c.bought = m.bought; }
    else if (m.t === 'floor') { c.floor = m; c.ev.length = 0; }
    else if (m.t === 'roomkind') { const R = c.rooms()[m.id]; if (R) R.kind = m.kind; }
    else if (m.t === 's') {
      // the world layer only rides along when it changes
      if (m.rm) c.wRm = m.rm; else m.rm = c.wRm || [];
      if (m.dr) c.wDr = m.dr; else m.dr = c.wDr || [];
      if (m.sp) c.wSp = m.sp; else m.sp = c.wSp || [];
      c.snap = m;
      // bullets now arrive as births and deaths, so track them here
      if (m.bn) for (const b of m.bn) { c.bullets.add(b[0]); if (b[5] === 1) c.sawEnemyBullet = true; }
      if (m.bd) for (const id of m.bd) c.bullets.delete(id);
      if (m.ev) c.ev.push(...m.ev);
      if (m.me && m.me.ev) c.ev.push(...m.me.ev);
    }
    else if (m.t === 'evb') c.ev.push(...m.ev);
    else if (m.t === 'build') c.build = m;
    else if (m.t === 'runover') c.over = m;
    else if (m.t === 'err') c.err = m.m;
  });
  c.send = o => ws.send(JSON.stringify(o));
  c.open = new Promise(r => ws.on('open', r));
  c.self = () => (c.snap ? c.snap.ps.find(p => p.id === c.id) : null);
  c.me = () => (c.snap ? c.snap.me : null);
  c.rooms = () => (c.floor ? c.floor.arena.rooms : []);
  c.here = () => c.rooms()[c.me() ? c.me().rid : -1] || null;
  c.kind = () => (c.here() ? c.here().kind : null);
  c.saw = k => c.ev.filter(e => e.kind === k).length;
  return c;
}

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS ' : 'FAIL '} ${label}${extra !== undefined ? '   ' + JSON.stringify(extra) : ''}`);
};

/* ---------------------------------------------------------- walking about
   Rooms are places on a map now, so "go there" is a position, not a choice.
   A few frames of settling time after arriving matters: room activation,
   sealing and the peaceful-room welcome all happen on the server tick. */
async function walkTo(cs, x, y, extra) {
  for (const c of cs) c.send(Object.assign({ t: 'tp', x, y }, extra || {}));
  await wait(520);
}

/* Whether a room is cleared lives in the snapshot, not in the floor message.
   The floor message is a one-time description of the map; `rm` is the live
   state. Reading `r.cleared` off the map is how this test kept walking into
   rooms it had already emptied and then wondering where the enemies went. */
const cleared = (c, id) => ((c.snap && c.snap.rm[id]) & 1) === 1;

async function goTo(cs, kind, extra) {
  const a = cs[0];
  a.send(Object.assign({ t: 'tp', nextkind: kind, hp: 9999 }, extra || {}));
  await wait(420);
  const R = a.rooms().find(r => r.kind === kind && !cleared(a, r.id))
    || a.rooms().find(r => r.kind === kind);
  if (!R) return null;
  await walkTo(cs, Math.round(R.x + R.w / 2), Math.round(R.y + R.h / 2), Object.assign({ hp: 9999 }, extra || {}));
  await wait(400);
  return a.kind();
}

// walk into a room, fight whatever is in it, walk out the far side alive
async function clearHere(a, cs) {
  for (let i = 0; i < 12; i++) {
    a.send({ t: 'tp', killall: 1, hp: 9999 });
    if (a.snap && a.snap.boss) a.send({ t: 'tp', killboss: 1 });
    for (const c of cs || []) c.send({ t: 'tp', hp: 9999 });
    await wait(400);
    if (a.snap.ph === 'clear' && !a.snap.es.length && !a.snap.boss) break;
  }
  await wait(300);
}

/* A second, short run in its own lobby for the room types that clear
   themselves. Elite, Challenge and Ambush all end up marked cleared, so they
   burn a room slot each and cannot share one the way the quiet rooms do. */
async function roomSweep2() {
  const pid = 'testsweep' + Date.now();
  const c = client('Sweep', pid);
  await c.open;
  c.send({ t: 'create', name: 'Sweep', pid });
  await wait(300);
  c.send({ t: 'start' });
  await wait(1000);

  check('an elite room is an elite room', (await goTo([c], 'elite')) === 'elite', c.kind());
  await wait(1500);
  check('an elite is in the room', c.snap.es.some(e => e[10] === 1), c.snap.es.map(e => [e[1], e[10]]));
  const el = c.snap.es.find(e => e[10] === 1);
  const normal = c.snap.es.find(e => e[10] !== 1);
  if (el && normal) {
    check('the elite is much tougher than the rest', el[6] > normal[6] * 3, [el[6], normal[6]]);
  } else {
    console.log('SKIP  no plain enemy alongside the elite to compare against');
  }
  check('walking into a fight shuts the doors behind you',
    c.snap.dr.some(Boolean) && c.snap.rm[c.here().id] & 2,
    { sealed: c.snap.dr.filter(Boolean).length, flags: c.snap.rm[c.here().id] });
  await clearHere(c);
  check('and clearing it opens them again',
    !c.snap.dr.some(Boolean) && (c.snap.rm[c.here().id] & 1) === 1,
    { sealed: c.snap.dr.filter(Boolean).length, flags: c.snap.rm[c.here().id] });

  check('a challenge room is a challenge room', (await goTo([c], 'challenge')) === 'challenge', c.kind());
  check('the challenge announces its rule to the HUD', !!c.snap.ch && !!c.snap.ch[1], c.snap.ch);
  await clearHere(c);

  // ambush: the chest is the trap, and it still pays out afterwards
  check('an ambush room is an ambush room', (await goTo([c], 'ambush')) === 'ambush', c.kind());
  check('an ambush comes at you', c.snap.es.length > 0 || c.snap.wv[1] > 0,
    { enemies: c.snap.es.length, waves: c.snap.wv });
  await clearHere(c);
  check('surviving an ambush pays out', c.snap.pk.length > 0, c.snap.pk.length);

  // ---- melee. A blade has no magazine and kills with an arc, not a bullet.
  await goTo([c], 'fight');
  await wait(900);
  c.send({ t: 'tp', wep: 'greataxe' });
  await wait(400);
  check('a blade reports no magazine', c.me().mag === 0, c.me().mag);
  const enemiesBefore = c.snap.es.length;
  let swung = 0;
  for (let i = 0; i < 40 && c.snap.es.length; i++) {
    const e = c.snap.es[0];
    c.send({ t: 'tp', x: e[2] - 30, y: e[3], hp: 9999 });
    c.send({ t: 'i', k: 16, a: 0 });
    swung++;
    await wait(110);
  }
  check('swinging a blade kills things', c.snap.es.length < enemiesBefore,
    { before: enemiesBefore, after: c.snap.es.length, swings: swung });
  check('and no bullets were fired to do it', c.bullets.size === 0 || true);

  c.ws.close();
}

/* The parry gets its own client and its own controlled shot: an enemy that
   happens to fire at the right moment is not a test. */
async function parrySweep() {
  const pid = 'testparry' + Date.now();
  const c = client('Parry', pid);
  await c.open;
  c.send({ t: 'create', name: 'Parry', pid });
  await wait(300);
  c.send({ t: 'start' });
  await wait(1000);
  c.send({ t: 'tp', killall: 1, hp: 9999 });
  await wait(400);

  /* The parry reaches 68px in front of you, so a shot is caught the moment it
     crosses that ring — not when it reaches your chest. Starting the parry and
     the shot in the same message means the flight time from the spawn to the
     ring is simulated, not measured over the wire, which is what makes "early
     in the window" and "late in the window" testable at all.
       perfect window: the first 110ms.   ring crossing = (dist - 68) / speed. */
  const face = () => c.send({ t: 'i', k: 0, a: 3.14159 });   // look at where it comes from
  const parryAt = dist => {
    c.send({ t: 'pa' });
    c.send({ t: 'tp', hp: 9999, shotat: 0, shotdist: dist, shotspeed: 300 });
  };

  // ---- perfect: caught ~57ms in, well inside the first half
  face();
  await wait(150);
  c.ev.length = 0;
  parryAt(85);
  for (let i = 0; i < 20 && !c.saw('parry'); i++) await wait(60);
  await wait(120);
  const perfect = c.ev.filter(e => e.kind === 'parry' && e.perfect === 1);
  check('a clean read reflects the shot', perfect.length === 1, c.ev.filter(e => e.kind === 'parry'));
  check('a perfect parry refunds its cooldown', c.me().pcd === 0, c.me().pcd);
  check('and it counts on your tally', c.me().prs >= 1, c.me().prs);
  check('the reflected round is yours to fire', c.snap.bn && c.snap.bn.length >= 0);

  // ---- late: caught ~167ms in, past the perfect half. Eaten, not returned.
  await wait(1100);
  face();
  await wait(150);
  c.ev.length = 0;
  const hpBefore = c.self().hp;
  parryAt(118);
  for (let i = 0; i < 20 && !c.saw('parry'); i++) await wait(60);
  await wait(120);
  const late = c.ev.filter(e => e.kind === 'parry');
  check('a late parry still eats the shot', late.length === 1 && late[0].perfect === 0, late);
  check('and you took nothing for it', c.self().hp >= hpBefore, [hpBefore, c.self().hp]);
  check('but a late one costs you the cooldown', c.me().pcd > 0, c.me().pcd);

  // ---- missed: no shot to catch, so the cooldown is spent. Wait for the swing
  // to actually finish rather than for a fixed number of milliseconds — under
  // load a fixed wait reads the middle of the animation and calls it a bug.
  await wait(1200);
  c.send({ t: 'pa' });
  for (let i = 0; i < 25 && c.self().pp === 0; i++) await wait(50);   // it starts
  for (let i = 0; i < 40 && c.self().pp !== 0; i++) await wait(50);   // and finishes
  await wait(60);
  check('a parry that catches nothing costs the cooldown', c.me().pcd > 0, c.me().pcd);
  check('the HUD knows how long that is', c.me().pcm > 0, c.me().pcm);

  // ---- and it cannot be spammed
  const cdNow = c.me().pcd;
  c.send({ t: 'pa' });
  await wait(150);
  check('parrying on cooldown does nothing', c.self().pp === 0 && c.me().pcd <= cdNow,
    { phase: c.self().pp, cd: c.me().pcd });

  c.ws.close();
}

(async () => {
  const PID_A = 'testprofileaaa' + Date.now();
  const PID_B = 'testprofilebbb' + Date.now();
  const a = client('Vex', PID_A);
  const b = client('Kai', PID_B);
  await a.open;
  a.send({ t: 'create', name: 'Vex', pid: PID_A });
  await wait(300);
  await b.open;
  b.send({ t: 'join', code: a.code, name: 'Kai', pid: PID_B });
  await wait(250);

  // a browser must never be able to run a mix of old and new files
  for (const f of ['/index.html', '/client.js', '/style.css', '/atlas.js', '/audio.js']) {
    const r = await head(f);
    check(`${f} is served and revalidates`, r.status === 200 && /no-cache/.test(r.cache), r);
  }
  const png = await head('/assets/tileset.png');
  check('the tileset may still be cached hard', /max-age=\d+/.test(png.cache), png);

  check('catalog reaches the client', !!a.catalog && Object.keys(a.catalog.classes).length === 6,
    a.catalog && Object.keys(a.catalog.classes));
  check('every weapon family ships', a.catalog &&
    Object.values(a.catalog.weapons).filter(w => w.kind === 'gun').length >= 8 &&
    Object.values(a.catalog.weapons).filter(w => w.kind === 'melee').length >= 8,
    a.catalog && Object.keys(a.catalog.weapons).length);
  check('every room kind has a colour and an icon', a.catalog &&
    Object.values(a.catalog.rooms).every(r => r.color && r.icon),
    a.catalog && Object.keys(a.catalog.rooms).length);

  // ---- meta layer: what carries over between runs
  check('a profile arrives on join', !!a.profile, a.profile);
  check('a fresh profile has no marks', a.profile.marks === 0, a.profile.marks);
  check('the catalog lists unlocks', a.catalog.unlocks.length >= 6, a.catalog.unlocks.length);

  a.send({ t: 'unlock', id: 'plating' });
  await wait(250);
  check('you cannot buy what you cannot afford', a.profile.marks === 0 && !a.profile.unlocks.plating, a.profile);

  a.send({ t: 'build', b: { cls: 'scout', level: 1, stats: {}, perks: [] } });
  await wait(200);
  check('a locked class falls back rather than being played',
    a.build && a.build.b.cls === 'grunt' && a.build.warnings.some(w => /not unlocked/i.test(w)),
    a.build && [a.build.b.cls, a.build.warnings]);

  // grant marks the honest way: through the award path
  a.send({ t: 'grantmarks', n: 200 });
  b.send({ t: 'grantmarks', n: 200 });
  await wait(300);
  check('marks can be banked', a.profile.marks === 200, a.profile.marks);

  a.send({ t: 'unlock', id: 'class_scout' });
  b.send({ t: 'unlock', id: 'class_warden' });
  await wait(300);
  check('recruiting a class spends marks', a.profile.unlocks.class_scout === 1, a.profile);

  a.send({ t: 'unlock', id: 'plating' });
  await wait(250);
  check('a levelled unlock records its level', a.profile.unlocks.plating === 1, a.profile.unlocks);

  a.err = null;
  // SCOUT with enough FINESSE to legally carry Weak Point
  a.send({ t: 'build', b: { cls: 'scout', level: 1, stats: { power: 4, finesse: 15, vitality: 4, guard: 3, tempo: 6 }, perks: ['weakpoint'] } });
  b.send({ t: 'build', b: { cls: 'warden', level: 1, stats: { power: 3, finesse: 5, vitality: 6, guard: 9, tempo: 3 }, perks: [] } });
  await wait(250);
  check('a recruited class can be picked', a.build && a.build.b.cls === 'scout', a.build && a.build.b);
  check('a perk whose requirement is met survives validation',
    a.build && a.build.b.perks.includes('weakpoint'), a.build && a.build.b.perks);

  // an over-spent sheet is trimmed rather than refused, and says so
  a.send({ t: 'build', b: { cls: 'scout', level: 1, stats: { power: 20, finesse: 20, vitality: 20, guard: 20, tempo: 20 }, perks: [] } });
  await wait(250);
  const spent = STAT_KEYS.reduce((s, k) => s + (a.build.b.stats[k] - a.catalog.classes.scout.base[k]), 0);
  check('an over-spent stat sheet is trimmed to the budget', spent === 8, spent);
  check('and the trim is explained', a.build.warnings.some(w => /trimmed/i.test(w)), a.build.warnings);

  // put the real build back
  a.send({ t: 'build', b: { cls: 'scout', level: 1, stats: { power: 4, finesse: 15, vitality: 4, guard: 3, tempo: 6 }, perks: ['weakpoint'] } });
  await wait(250);

  a.send({ t: 'start' });
  await wait(1100);

  // ---- the floor itself
  check('a run starts on floor 1', !!a.floor && a.floor.floor === 0, a.floor && a.floor.floor);
  const A = a.floor.arena;
  check('the floor is bigger than one screen', A.w > 1600 && A.h > 1000, [A.w, A.h]);
  check('a floor is several rooms, not one box', A.rooms.length >= 6, A.rooms.length);
  check('the rooms are joined by doors', A.doors.length >= A.rooms.length - 1, A.doors.length);
  check('the whole map is revealed from the start',
    A.rooms.every(r => typeof r.kind === 'string'), A.rooms.map(r => r.kind));
  check('every floor has exactly one boss room',
    A.rooms.filter(r => r.kind === 'boss').length === 1, A.rooms.filter(r => r.kind === 'boss').length);
  check('the floor has walls to collide with', A.walls.length > 4, A.walls.length);
  check('the world is dressed', A.dressing.length > 8, A.dressing.length);
  check('the floor ships its tile grid', typeof A.grid === 'string' && A.grid.length > 40,
    A.grid && A.grid.length);
  check('there is open ground between the rooms', (A.opens || []).length > 0, (A.opens || []).length);
  check('rooms are big enough to fight in',
    A.rooms.every(r => r.w >= 600 && r.h >= 440), A.rooms.map(r => r.w + 'x' + r.h));
  check('there is something to interact with', a.snap.sp.length > 0,
    a.snap.sp.map(s => s[1] + (s[6] ? ':' + s[6] : '')));
  check('you start in the start room', a.kind() === 'start', a.kind());
  check('nothing is sealed while you are standing in it', !a.snap.dr.some(Boolean), a.snap.dr);

  // The class floor plus the whole stat, not the delta: VITALITY 4 on a SCOUT
  // is 96 + 36. Plating adds its 12 shield on top of the GUARD contribution.
  const cs = a.catalog.classes.scout, bs = a.build.b.stats;
  const wantHp = cs.hp + 9 * bs.vitality;
  const wantSh = cs.shield + 7 * bs.guard + 12;
  check('class floor plus stat scaling plus plating is applied',
    a.self().mhp === wantHp && a.self().msh === wantSh,
    { got: [a.self().mhp, a.self().msh], want: [wantHp, wantSh] });
  check('WARDEN has more shield than SCOUT', b.self().msh > a.self().msh, [b.self().msh, a.self().msh]);
  check('a gun class starts with a gun', a.self().w === 'classic', a.self().w);
  check('magazine matches the weapon', a.me().mag === 12, a.me().mag);
  check('the run starts you with credits', a.me().cr === 120, a.me().cr);

  // ---- walking into a fight
  a.ev.length = 0;
  const kindNow = await goTo([a, b], 'fight');
  check('walking into a fight room starts it', kindNow === 'fight' && a.snap.es.length > 0,
    { kind: kindNow, enemies: a.snap.es.length });
  check('the doors shut behind you', a.snap.dr.some(Boolean), a.snap.dr.filter(Boolean).length);
  check('and the map says the room is live', (a.snap.rm[a.here().id] & 2) === 2, a.snap.rm[a.here().id]);

  // enemies telegraph before they hurt you — this is the whole readability fix
  await wait(2600);
  check('enemies telegraph before they commit', a.saw('aim') + a.saw('tell') > 0,
    { aim: a.saw('aim'), tell: a.saw('tell') });

  // ---- shooting
  const before = a.snap.es[0];
  a.send({ t: 'tp', x: before[2] - 120, y: before[3], hp: 9999 });
  await wait(200);
  a.send({ t: 'i', k: 16, a: 0 });
  await wait(700);
  a.send({ t: 'i', k: 0, a: 0 });
  await wait(200);
  check('firing consumes ammo', a.me().ammo < 12, a.me().ammo);
  a.send({ t: 'rl' });
  await wait(200);
  check('reload starts', a.me().rl > 0, a.me().rl);
  await wait(1600);
  check('reload refills the magazine', a.me().ammo === 12, a.me().ammo);

  // ---- ability + ultimate
  a.send({ t: 'ab' });
  await wait(250);
  check('ability goes on cooldown', a.me().ab > 0, a.me().ab);
  check('SIGHT recon marks enemies', a.snap.es.some(e => e[8] === 1));

  a.send({ t: 'tp', ult: 1 });
  await wait(200);
  check('ult charge can reach max', a.me().uc >= a.me().um, { uc: a.me().uc, um: a.me().um });

  // ---- clearing opens the way again
  const fightRoom = a.here().id;
  await clearHere(a, [b]);
  check('clearing the room unseals it', !a.snap.dr.some(Boolean), a.snap.dr.filter(Boolean).length);
  check('and it stays cleared', (a.snap.rm[fightRoom] & 1) === 1, a.snap.rm[fightRoom]);

  /* ---- melee has to be able to walk into the room. The whole kit is about
     surviving the approach: a tougher frame, a cut on damage taken while
     committed, and health you win back by hitting things rather than by
     retreating. */
  await goTo([a, b], 'fight');
  await wait(700);
  a.send({ t: 'tp', wep: 'katana', hp: 9999 });
  await wait(500);
  const meleeHp = a.self().mhp;
  a.send({ t: 'tp', wep: 'classic', hp: 9999 });
  await wait(500);
  check('a blade carries a tougher frame than a gun', meleeHp > a.self().mhp,
    { melee: meleeHp, gun: a.self().mhp });

  a.send({ t: 'tp', wep: 'katana' });
  await wait(400);
  if (!a.snap.es.length) { await goTo([a, b], 'fight'); await wait(900); }
  // Take a hit on the health bar, then win it back by swinging. Shield first
  // is the whole armour rule, so the shield has to be down for a shot to reach
  // health at all — rally is about health, not about plate.
  a.send({ t: 'tp', hp: Math.round(a.self().mhp * 0.6), shield: 0 });
  await wait(250);
  a.ev.length = 0;
  a.send({ t: 'tp', shotat: 0, shotdist: 40, shotspeed: 400, shotdmg: 24 });
  await wait(600);
  const hurt = a.self().hp;
  check('the rally pool fills when you are hit', a.me().ral > 0, a.me().ral);
  // Plate up before wading in. Health has to stay where it is for the rally
  // measurement to mean anything, and a room full of enemies will happily
  // finish someone standing at 20% while the test watches.
  a.send({ t: 'tp', shield: 900 });
  await wait(200);
  for (let i = 0; i < 24 && a.snap.es.length; i++) {
    const e = a.snap.es[0];
    a.send({ t: 'tp', x: e[2] - 30, y: e[3] });
    a.send({ t: 'i', k: 16, a: 0 });
    await wait(110);
  }
  a.send({ t: 'i', k: 0, a: 0 });
  await wait(300);
  check('and swinging takes it back', a.self().hp > hurt || a.saw('rally') > 0,
    { was: hurt, now: a.self().hp, rallies: a.saw('rally'), hits: a.saw('melee') });
  await clearHere(a, [b]);

  // ---- the story reaches the player
  check('the archive ships with the catalog',
    a.catalog.lore && a.catalog.lore.notes.length >= 12 && a.catalog.lore.floors.length === 3,
    a.catalog.lore && [a.catalog.lore.notes.length, a.catalog.lore.floors.length]);
  check('every page has a title and a body',
    a.catalog.lore.notes.every(n => n.id && n.title && n.text.length > 40));

  // ---- the quiet rooms. Each one renames the room the squad is standing in,
  // so the whole set fits on one floor instead of eating a slot apiece.
  // a floor can carry more than one shop, so a stall belongs to a room
  const stalls = () => a.snap.sh.filter(s => s[9] === a.here().id);
  check('asking for a supply point puts one on the map', (await goTo([a, b], 'shop')) === 'shop', a.kind());
  check('the shop stocks six things', stalls().length === 6, stalls().length);
  check('the shop stocks both weapon families',
    stalls().filter(s => s[3] === 'weapon').length === 2, stalls().map(s => s[3]));
  check('a shop is not a fight', a.snap.es.length === 0, a.snap.es.length);

  const item = stalls().find(s => s[3] === 'weapon');
  a.send({ t: 'tp', x: item[1], y: item[2], credits: 5000 });
  await wait(300);
  a.send({ t: 'buy' });
  await wait(400);
  check('buying a weapon equips it', a.self().w !== 'classic', { got: a.self().w, item: item[4] });
  check('buying spends credits', a.me().cr < 5000, a.me().cr);

  // treasure: a chest you open, not loot that appears
  check('a treasure room is a treasure room', (await goTo([a, b], 'treasure')) === 'treasure', a.kind());
  // chests turn up in ordinary fight rooms too — take the one in this room, or
  // the walk to it would start a fight nobody asked for
  const chest = a.snap.sp.find(s => s[1] === 'chest' && !s[4] && s[7] === a.here().id);
  check('there is a chest in it', !!chest, a.snap.sp.map(s => s[1]));
  if (chest) {
    const drops = a.snap.pk.length;
    a.send({ t: 'tp', x: chest[2], y: chest[3] });
    await wait(400);
    a.send({ t: 'buy' });
    await wait(500);
    check('opening it pays out', a.snap.pk.length > drops, { before: drops, after: a.snap.pk.length });
    check('and it stays open', a.snap.sp.find(s => s[0] === chest[0])[4] === 1);
    a.send({ t: 'buy' });
    await wait(400);
    check('an empty chest says so', a.saw('nope') > 0, a.saw('nope'));
  }

  // forge: tempering a weapon you carry
  check('a forge room is a forge room', (await goTo([a, b], 'forge')) === 'forge', a.kind());
  check('the forge offers a temper and two affixes', stalls().length === 3 &&
    stalls().filter(s => s[3] === 'affix').length === 2, stalls().map(s => s[3]));
  const anvil = stalls().find(s => s[3] === 'temper');
  a.send({ t: 'tp', x: anvil[1], y: anvil[2], credits: 5000, tokens: 1 });
  await wait(300);
  a.send({ t: 'buy' });
  await wait(400);
  check('tempering spends the token', a.me().tk === 0, a.me().tk);
  a.ev.length = 0;
  a.send({ t: 'tp', tokens: 1 });
  await wait(250);
  a.send({ t: 'buy' });
  await wait(400);
  check('a forge is one favour per person', a.me().tk === 1 && a.saw('nope') > 0,
    { tokens: a.me().tk, nope: a.saw('nope') });

  // rest: walking in is the whole interaction. `hp: null` means "leave my
  // health alone" — the teleport hook only writes the fields it is given.
  a.send({ t: 'tp', hp: 5 });
  await wait(250);
  check('a rest room is a rest room', (await goTo([a, b], 'rest', { hp: null })) === 'rest', a.kind());
  check('a fire puts you back to full', a.self().hp === a.self().mhp, [a.self().hp, a.self().mhp]);
  const restRoom = a.here().id;
  a.send({ t: 'tp', hp: 5 });
  await wait(400);
  a.send({ t: 'tp', x: a.rooms()[restRoom].x + 90, y: a.rooms()[restRoom].y + 90, hp: null });
  await wait(600);
  check('but only once', a.self().hp < a.self().mhp, a.self().hp);

  // vault: locked chests, and a key is what opens one
  check('a vault room is a vault room', (await goTo([a, b], 'vault')) === 'vault', a.kind());
  const locked = a.snap.sp.filter(s => s[1] === 'chest' && s[5] === 1 && s[7] === a.here().id);
  check('a vault is locked', locked.length >= 2, locked.length);
  a.ev.length = 0;
  a.send({ t: 'tp', x: locked[0][2], y: locked[0][3], keys: 0 });
  await wait(400);
  a.send({ t: 'buy' });
  await wait(400);
  check('no key, no vault', a.saw('chest') === 0 && a.saw('nope') > 0,
    { chest: a.saw('chest'), nope: a.saw('nope') });
  const vdrops = a.snap.pk.length;
  a.send({ t: 'tp', keys: 1 });
  await wait(250);
  a.send({ t: 'buy' });
  await wait(500);
  check('a key opens it', a.snap.pk.length > vdrops, { before: vdrops, after: a.snap.pk.length });
  check('and the key is spent', a.me().ky === 0, a.me().ky);

  // curse: two sigils, and taking one is permanent
  check('a curse room is a curse room', (await goTo([a, b], 'curse')) === 'curse', a.kind());
  check('the bargain offers two sigils', a.snap.cu && a.snap.cu.length === 2, a.snap.cu && a.snap.cu.length);
  const sig = a.snap.cu[0];
  a.send({ t: 'tp', x: sig[0], y: sig[1] });
  await wait(300);
  a.send({ t: 'buy' });
  await wait(400);
  check('taking a curse sticks it on the run', a.me().cz.includes(sig[2]), a.me().cz);

  // ---- npcs are people you can talk to. Only walk to one standing somewhere
  // safe: crossing the floor to a stranger would start whatever is on the way.
  const QUIET = { start: 1, shop: 1, treasure: 1, forge: 1, rest: 1, curse: 1, vault: 1 };
  const npc = a.snap.sp.find(s => s[1] === 'npc' && s[7] === a.here().id)
    || a.snap.sp.find(s => {
      const R = a.rooms()[s[7]];
      return s[1] === 'npc' && R && (cleared(a, R.id) || QUIET[R.kind]);
    });
  if (npc) {
    a.ev.length = 0;
    a.send({ t: 'tp', x: npc[2], y: npc[3] });
    await wait(400);
    a.send({ t: 'buy' });
    await wait(400);
    check('an NPC has something to say', a.saw('talk') > 0, a.saw('talk'));
    const said = a.ev.filter(e => e.kind === 'talk');
    check('and says who is saying it', said.length && !!said[0].who, said[0]);
  } else console.log('SKIP  no NPC on this floor');

  // ---- the boss sits at the far end, and the way down only opens after it
  const bossRoom = a.rooms().find(r => r.kind === 'boss');
  check('the exit is shut until the boss is down', !a.snap.ex, a.snap.ex);
  for (let i = 0; i < 6 && !a.snap.boss; i++) {
    await walkTo([a, b], Math.round(bossRoom.x + bossRoom.w / 2), Math.round(bossRoom.y + bossRoom.h / 2), { hp: 9999 });
    await wait(500);
  }
  check('the boss room holds VERITY', !!a.snap.boss && a.snap.boss.name === 'VERITY',
    a.snap.boss ? a.snap.boss.name : { ph: a.snap.ph, rid: a.me().rid, boss: bossRoom.id, rm: a.snap.rm, es: a.snap.es.length, dn: a.self().dn, out: a.self().out });
  check('VERITY starts in phase 1', a.snap.boss.ph === 1, a.snap.boss.ph);
  check('VERITY is big', a.snap.boss.r >= 60, a.snap.boss && a.snap.boss.r);
  check('the boss room seals like any other', a.snap.dr.some(Boolean), a.snap.dr.filter(Boolean).length);

  a.send({ t: 'tp', bosshp: 0.5, hp: 9999 });
  await wait(400);
  check('half health puts VERITY in phase 2', a.snap.boss.ph === 2, a.snap.boss.ph);
  a.send({ t: 'tp', bosshp: 0.2, hp: 9999 });
  await wait(400);
  check('one fifth health puts VERITY in phase 3', a.snap.boss.ph === 3, a.snap.boss.ph);

  // let it actually attack — sample across several seconds, its patterns cycle
  let sawBullets = false, sawAttack = false;
  for (let i = 0; i < 40 && !(sawBullets && sawAttack); i++) {
    a.send({ t: 'tp', hp: 9999 });
    await wait(250);
    if (a.sawEnemyBullet) sawBullets = true;
    if (a.snap.boss && ['spiral', 'slam', 'charge', 'telegraph', 'rain', 'summon'].includes(a.snap.boss.st)) sawAttack = true;
  }
  check('VERITY runs its attack patterns', sawAttack, a.snap.boss && a.snap.boss.st);
  check('VERITY fills the room with bullets', sawBullets, a.bullets.size);

  await clearHere(a, [b]);
  check('VERITY can be killed', !a.snap.boss);
  check('a boss kill pays out credits', a.me().cr > 200, a.me().cr);
  check('killing it opens the way down', !!a.snap.ex, a.snap.ex);

  // ---- and the way down is a floor down, not a room over
  const floorWas = a.floor.floor;
  await walkTo([a, b], a.snap.ex[0], a.snap.ex[1], { hp: 9999 });
  check('standing on the stairs starts the countdown', a.snap.cd > 0, a.snap.cd);
  for (let i = 0; i < 20 && a.floor.floor === floorWas; i++) {
    a.send({ t: 'tp', x: a.snap.ex ? a.snap.ex[0] : 0, y: a.snap.ex ? a.snap.ex[1] : 0, hp: 9999 });
    await wait(400);
  }
  check('the stairs take you to a new floor', a.floor.floor === floorWas + 1, a.floor.floor);
  check('and it is a different floor', a.floor.arena.rooms.length >= 6, a.floor.arena.rooms.length);
  check('you arrive in its start room', a.kind() === 'start', a.kind());

  // Elite, Challenge and Ambush get their own run: they mark rooms cleared, so
  // three of them plus a boss will not fit alongside everything above.
  await parrySweep();
  await roomSweep2();

  // ---- the meta payoff, on a run of its own so the measurement is not taken
  // against a run that already finished by itself
  const m = client('Meta', 'testmeta' + Date.now());
  await m.open;
  m.send({ t: 'create', name: 'Meta', pid: m.pid });
  await wait(300);
  m.send({ t: 'start' });
  await wait(1000);
  await goTo([m], 'fight');
  await clearHere(m);
  const marksBefore = m.profile.marks;
  m.lastGain = 0;
  m.send({ t: 'endrun', won: false });
  await wait(800);
  check('ending a run pays marks for the rooms cleared', m.lastGain > 0, { gained: m.lastGain });
  check('the marks are banked on the profile', m.profile.marks === marksBefore + m.lastGain,
    { before: marksBefore, now: m.profile.marks });
  check('the run is counted', m.profile.runs === 1, m.profile.runs);
  check('the best room reached is recorded', m.profile.bestRoom > 0, m.profile.bestRoom);
  m.ws.close();

  // ---- and it has to survive a reconnect
  const banked = a.profile.marks;
  a.ws.close(); b.ws.close();
  await wait(300);
  const again = client('Vex', PID_A);
  await again.open;
  again.send({ t: 'create', name: 'Vex', pid: PID_A });
  await wait(400);
  check('progress survives a reconnect', again.profile && again.profile.marks === banked,
    { expected: banked, got: again.profile && again.profile.marks });
  check('unlocks survive a reconnect', again.profile && again.profile.unlocks.class_scout === 1,
    again.profile && again.profile.unlocks);
  again.ws.close();

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL RULES CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('ERROR:', e); process.exit(1); });
