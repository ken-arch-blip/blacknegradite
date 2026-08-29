/* Combat / loot / bounty rules test over raw websockets.
   Start the server with BM_TEST=1 first, then: node combat-test.js */
'use strict';
const WebSocket = require('ws');

const URL = process.env.WSURL || 'ws://localhost:3000';
const wait = ms => new Promise(r => setTimeout(r, ms));

function client(name) {
  const ws = new WebSocket(URL);
  const c = { ws, name, id: null, code: null, snap: null, events: [], world: null };
  ws.on('message', d => {
    const m = JSON.parse(d);
    if (m.t === 'joined') { c.id = m.id; c.code = m.code; }
    else if (m.t === 'start') c.world = m.world;
    else if (m.t === 's') c.snap = m;
    else if (m.t === 'ev') c.events.push(m);
    else if (m.t === 'err') c.err = m.m;
  });
  c.send = o => ws.send(JSON.stringify(o));
  c.open = new Promise(r => ws.on('open', r));
  c.row = () => (c.snap ? c.snap.ps.find(p => p[0] === c.id) : null);
  c.me = () => (c.snap ? c.snap.me : null);
  return c;
}

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS ' : 'FAIL '} ${label}${extra !== undefined ? '   ' + JSON.stringify(extra) : ''}`);
};

(async () => {
  const a = client('Vex');   // attacker
  const b = client('Kai');   // victim
  await a.open;
  a.send({ t: 'create', name: 'Vex' });
  await wait(300);
  await b.open;
  b.send({ t: 'join', code: a.code, name: 'Kai' });
  await wait(300);
  a.send({ t: 'start' });
  await wait(600);

  check('match starts for both clients', !!a.world && !!b.world);
  check('loot spawned on the map', a.snap && a.snap.lt.length > 0, a.snap && a.snap.lt.length);
  check('extraction pads exist', a.world.zones.length === 3, a.world.zones.length);

  // ---------------------------------------------------------- 1. looting
  const crate = a.snap.lt[0];               // [id,x,y,val]
  b.send({ t: 'tp', x: crate[1], y: crate[2], immune: 0 });
  await wait(200);
  b.send({ t: 'i', k: 16, a: 0 });          // hold E
  await wait(1400);
  b.send({ t: 'i', k: 0, a: 0 });
  await wait(200);
  const bCarry = b.me().carry;
  check('holding E over a crate banks its value into carry', bCarry === crate[3], { got: bCarry, want: crate[3] });

  // ------------------------------------------------- 2. vision + backstab
  const cx = crate[1], cy = crate[2];
  b.send({ t: 'tp', x: cx, y: cy, ang: 0, immune: 0 });
  a.send({ t: 'tp', x: cx - 45, y: cy, ang: 0, immune: 0 });
  await wait(300);
  check('players within view distance see each other', a.snap.ps.length === 2, a.snap.ps.length);

  const aCarryBefore = a.me().carry;
  a.events.length = 0;
  a.send({ t: 'atk', a: 0 });               // swing into Kai's back
  await wait(400);
  const killEv = a.events.find(e => e.kind === 'kill');
  check('a hit from behind is a one-shot kill', !!killEv && killEv.back === 1, killEv && { back: killEv.back });
  check('the killer takes the victim\'s carried loot',
    a.me().carry === aCarryBefore + bCarry, { got: a.me().carry, want: aCarryBefore + bCarry });
  check('the victim drops to 0 carried', b.me().carry === 0, b.me().carry);
  check('the victim is dead and respawning', b.me().alive === 0 && b.me().rs > 0, { alive: b.me().alive, rs: b.me().rs });

  // ------------------------------------------------------ 3. frontal hit
  console.log('   (waiting out the 12s respawn…)');
  await wait(13000);
  check('victim respawned', b.me().alive === 1);

  b.send({ t: 'tp', x: cx, y: cy, ang: Math.PI, immune: 0 });   // facing back at the attacker
  a.send({ t: 'tp', x: cx - 45, y: cy, ang: 0, immune: 0 });
  await wait(350);
  a.events.length = 0;
  a.send({ t: 'atk', a: 0 });
  await wait(400);
  const hitEv = a.events.find(e => e.kind === 'hit');
  check('a frontal hit lands but does not kill', !!hitEv && hitEv.back === 0 && b.me().hp > 0,
    hitEv && { dmg: hitEv.dmg, back: hitEv.back, hp: b.me().hp });
  check('frontal damage is the base value', hitEv && hitEv.dmg === 42, hitEv && hitEv.dmg);

  // --------------------------------------------------- 4. walls block hits
  const slab = a.world.walls.find(w => w.w <= 40 && w.h > 120 && w.x > 100);
  if (slab) {
    const wy = slab.y + slab.h / 2;
    b.send({ t: 'tp', x: slab.x + slab.w + 30, y: wy, ang: 0, immune: 0 });
    a.send({ t: 'tp', x: slab.x - 30, y: wy, ang: 0, immune: 0 });
    await wait(350);
    const hpBefore = b.me().hp;
    a.events.length = 0;
    a.send({ t: 'atk', a: 0 });
    await wait(400);
    check('a wall between you blocks the swing', b.me().hp === hpBefore, { before: hpBefore, after: b.me().hp });
  } else {
    console.log('SKIP  no thin slab in this map seed to test wall blocking');
  }

  // ------------------------------------------------------- 5. extraction
  // wait for a pad to open, then stand in it
  console.log('   (waiting for the first extraction pad…)');
  let guard = 0;
  while (a.snap.zi < 0 && guard++ < 200) await wait(1000);
  check('an extraction pad opened', a.snap.zi >= 0, a.snap.zi);
  if (a.snap.zi >= 0) {
    const z = a.world.zones[a.snap.zi];
    const carried = a.me().carry;
    for (let i = 0; i < 12; i++) { a.send({ t: 'tp', x: z.x, y: z.y, immune: 0 }); await wait(500); }
    check('standing on the pad extracts you', a.me().ext === 1, a.me().ext);
    check('extracting banks what you carried', a.me().banked >= carried, { banked: a.me().banked, carried });
  }

  a.ws.close(); b.ws.close();
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL COMBAT CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('ERROR:', e); process.exit(1); });
