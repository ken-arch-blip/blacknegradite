/* Rules test over raw websockets. Run with: node run-tests.js */
'use strict';
const WebSocket = require('ws');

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
  const c = { ws, name, id: null, code: null, snap: null, events: [], room: null, over: null, catalog: null, bullets: new Set(), sawEnemyBullet: false, profile: null, pid };
  ws.on('message', d => {
    const m = JSON.parse(d);
    if (m.t === 'joined') { c.id = m.id; c.code = m.code; }
    else if (m.t === 'catalog') c.catalog = m;
    else if (m.t === 'profile') { c.profile = m.p; c.lastGain = m.gained; c.bought = m.bought; }
    else if (m.t === 'room') c.room = m;
    else if (m.t === 's') {
      c.snap = m;
      // bullets now arrive as births and deaths, so track them here
      if (m.bn) for (const b of m.bn) { c.bullets.add(b[0]); if (b[5] === 1) c.sawEnemyBullet = true; }
      if (m.bd) for (const id of m.bd) c.bullets.delete(id);
    }
    else if (m.t === 'ev') c.events.push(m);
    else if (m.t === 'runover') c.over = m;
    else if (m.t === 'err') c.err = m.m;
  });
  c.send = o => ws.send(JSON.stringify(o));
  c.open = new Promise(r => ws.on('open', r));
  c.self = () => (c.snap ? c.snap.ps.find(p => p.id === c.id) : null);
  c.me = () => (c.snap ? c.snap.me : null);
  return c;
}

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS ' : 'FAIL '} ${label}${extra !== undefined ? '   ' + JSON.stringify(extra) : ''}`);
};

// clear the current room and walk through a door, preferring a reward kind
async function advance(a, b, prefer) {
  a.send({ t: 'tp', killall: 1 });
  if (a.snap && a.snap.boss) a.send({ t: 'tp', killboss: 1 });
  await wait(500);
  const portals = a.snap.po;
  if (!portals.length) return null;
  let target = portals.find(p => p[2] === prefer) || portals[0];
  const before = a.room ? a.room.index : -1;
  a.send({ t: 'tp', x: target[0], y: target[1] });
  b.send({ t: 'tp', x: target[0], y: target[1] });
  await wait(600);
  for (let i = 0; i < 30 && a.room.index === before; i++) {
    a.send({ t: 'tp', x: target[0], y: target[1] });
    await wait(300);
  }
  await wait(400);   // let a snapshot from the new room land before asserting
  return target[2];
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

  check('catalog reaches the client', !!a.catalog && Object.keys(a.catalog.agents).length === 4,
    a.catalog && Object.keys(a.catalog.agents));

  // ---- meta layer: what carries over between runs
  check('a profile arrives on join', !!a.profile, a.profile);
  check('a fresh profile has no marks', a.profile.marks === 0, a.profile.marks);
  check('the catalog lists unlocks', a.catalog.unlocks.length >= 6, a.catalog.unlocks.length);

  a.send({ t: 'unlock', id: 'plating' });
  await wait(250);
  check('you cannot buy what you cannot afford', a.profile.marks === 0 && !a.profile.unlocks.plating, a.profile);

  a.send({ t: 'agent', id: 'sova' });
  await wait(200);
  check('a locked agent is refused', a.err && /locked/i.test(a.err), a.err);

  // grant marks the honest way: through the award path
  a.send({ t: 'grantmarks', n: 200 });
  b.send({ t: 'grantmarks', n: 200 });
  await wait(300);
  check('marks can be banked', a.profile.marks === 200, a.profile.marks);

  a.send({ t: 'unlock', id: 'agent_sova' });
  b.send({ t: 'unlock', id: 'agent_sage' });
  await wait(300);
  check('recruiting an agent spends marks', a.profile.marks === 165 && a.profile.unlocks.agent_sova === 1, a.profile);

  a.send({ t: 'unlock', id: 'plating' });
  await wait(250);
  check('a levelled unlock records its level', a.profile.unlocks.plating === 1, a.profile.unlocks);

  a.err = null;
  a.send({ t: 'agent', id: 'sova' });
  b.send({ t: 'agent', id: 'sage' });
  await wait(200);
  check('a recruited agent can be picked', !a.err, a.err);
  a.send({ t: 'start' });
  await wait(900);

  check('run starts and room 1 is sent', !!a.room && a.room.index === 0, a.room && a.room.index);
  check('arena has walls', a.room.arena.walls.length > 4, a.room.arena.walls.length);
  check('agent stats applied plus one level of plating (SIGHT: 105hp / 62 shield)',
    a.self().mhp === 105 && a.self().msh === 62, a.self() && { hp: a.self().mhp, sh: a.self().msh });
  check('WARDEN has more health than SIGHT', b.self().mhp === 130, b.self() && b.self().mhp);
  check('enemies spawn in a fight room', a.snap.es.length > 0, a.snap.es.length);
  check('starting weapon is the Classic', a.self().w === 'classic', a.self().w);
  check('magazine matches the weapon', a.me().mag === 12, a.me().mag);
  check('the run starts you with credits', a.me().cr === 120, a.me().cr);

  // ---- shooting
  const before = a.snap.es[0];
  a.send({ t: 'tp', x: before[2] - 120, y: before[3] });
  await wait(200);
  const ang = 0;
  a.send({ t: 'i', k: 16, a: ang });
  await wait(700);
  a.send({ t: 'i', k: 0, a: ang });
  await wait(200);
  check('firing consumes ammo', a.me().ammo < 12, a.me().ammo);
  a.send({ t: 'rl' });
  await wait(200);
  check('reload starts', a.me().rl > 0, a.me().rl);
  await wait(1600);
  check('reload refills the magazine', a.me().ammo === 12, a.me().ammo);

  // ---- ability + ultimate
  const cd0 = a.me().ab;
  a.send({ t: 'ab' });
  await wait(250);
  check('ability goes on cooldown', a.me().ab > 0, a.me().ab);
  const marked = a.snap.es.some(e => e[8] === 1);
  check('SIGHT recon marks enemies', marked);

  a.send({ t: 'tp', ult: 1 });
  await wait(200);
  check('ult charge can reach max', a.me().uc >= a.me().um, { uc: a.me().uc, um: a.me().um });

  // ---- clearing and doors
  a.send({ t: 'tp', killall: 1 });
  await wait(600);
  check('clearing the room opens doors', a.snap.ph === 'clear' && a.snap.po.length >= 2,
    { ph: a.snap.ph, doors: a.snap.po.length });

  const took = await advance(a, b, 'protocol');
  check('walking into a door moves the squad on', a.room.index === 1, a.room.index);
  if (took === 'protocol') {
    check('the protocol door offers three upgrades', !!a.me().ch && a.me().ch.length === 3, a.me().ch && a.me().ch.length);
  }
  if (took === 'protocol' && a.me().ch) {
    const pick = a.me().ch[0];
    a.send({ t: 'choose', id: pick.id });
    await wait(300);
    check('choosing a protocol banks it', a.me().pr.some(p => p[0] === pick.id), a.me().pr);
    check('the picker closes after choosing', !a.me().ch);
  } else {
    console.log('SKIP  no protocol door offered this seed');
  }

  // ---- march to the boss (room index 3)
  for (let i = a.room.index; i < 3; i++) await advance(a, b);
  await wait(500);
  check('room 4 is the boss room', a.room.kind === 'boss', a.room.kind);
  check('VERITY is present', !!a.snap.boss && a.snap.boss.name === 'VERITY', a.snap.boss && a.snap.boss.name);
  check('VERITY starts in phase 1', a.snap.boss.ph === 1, a.snap.boss.ph);
  check('VERITY is big', a.snap.boss.r >= 60, a.snap.boss && a.snap.boss.r);

  a.send({ t: 'tp', bosshp: 0.5 });
  await wait(400);
  check('half health puts VERITY in phase 2', a.snap.boss.ph === 2, a.snap.boss.ph);
  a.send({ t: 'tp', bosshp: 0.2 });
  await wait(400);
  check('one fifth health puts VERITY in phase 3', a.snap.boss.ph === 3, a.snap.boss.ph);

  // let it actually attack — sample across several seconds, its patterns cycle
  a.events.length = 0;
  let sawBullets = false, sawAttack = false;
  for (let i = 0; i < 40 && !(sawBullets && sawAttack); i++) {
    await wait(250);
    if (a.sawEnemyBullet) sawBullets = true;
    if (['spiral', 'slam', 'charge', 'telegraph', 'rain', 'summon'].includes(a.snap.boss.st)) sawAttack = true;
  }
  check('VERITY runs its attack patterns', sawAttack, a.snap.boss && a.snap.boss.st);
  check('VERITY fills the room with bullets', sawBullets, a.bullets.size);

  a.send({ t: 'tp', killboss: 1 });
  await wait(500);
  check('VERITY can be killed', !a.snap.boss);
  a.send({ t: 'tp', killall: 1 });     // it may have left minions behind
  await wait(600);
  check('the boss room clears once nothing is left', a.snap.ph === 'clear', a.snap.ph);
  check('a boss kill pays out credits', a.me().cr > 200, a.me().cr);

  // ---- shop
  await advance(a, b);
  await wait(400);
  check('a supply point follows the boss', a.room.kind === 'shop', a.room.kind);
  check('the shop stocks five things', a.snap.sh.length === 5, a.snap.sh.length);

  const item = a.snap.sh.find(s => s[3] === 'weapon');
  a.send({ t: 'tp', x: item[1], y: item[2], credits: 5000 });
  await wait(300);
  a.send({ t: 'buy' });
  await wait(400);
  check('buying a gun equips it', a.self().w === item[4].toLowerCase() || a.self().w !== 'classic',
    { got: a.self().w, item: item[4] });
  check('buying spends credits', a.me().cr < 5000, a.me().cr);

  // ---- downing
  b.send({ t: 'tp', hp: 1, x: 300, y: 300 });
  a.send({ t: 'tp', x: 1000, y: 800 });
  await wait(300);
  const bossless = a.snap.sh.length;
  b.send({ t: 'tp', hp: 1 });
  await wait(200);
  check('shop room has no enemies', a.snap.es.length === 0, a.snap.es.length);

  // ---- the meta payoff: a finished run has to bank something
  const marksBefore = a.profile.marks;
  const roomsCleared = a.snap.idx;
  a.lastGain = 0;
  a.send({ t: 'endrun', won: false });
  await wait(600);
  check('ending a run pays marks for the rooms cleared', a.lastGain > 0, { gained: a.lastGain, rooms: roomsCleared });
  check('the marks are banked on the profile', a.profile.marks === marksBefore + a.lastGain,
    { before: marksBefore, now: a.profile.marks });
  check('the run is counted', a.profile.runs === 1, a.profile.runs);
  check('the best room reached is recorded', a.profile.bestRoom > 0, a.profile.bestRoom);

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
  check('unlocks survive a reconnect', again.profile && again.profile.unlocks.agent_sova === 1,
    again.profile && again.profile.unlocks);
  again.ws.close();

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL RULES CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('ERROR:', e); process.exit(1); });
