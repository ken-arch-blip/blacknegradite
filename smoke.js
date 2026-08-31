/* Quick end-to-end poke at the world build: walk a floor, seal a room, parry a
   shot, open a chest. Run with: node run-smoke.js */
'use strict';
const WebSocket = require('ws');
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const ws = new WebSocket('ws://localhost:3000');
  const st = { errs: [], ev: [] };
  ws.on('message', d => {
    const m = JSON.parse(d);
    if (m.t === 'joined') st.id = m.id;
    else if (m.t === 'catalog') st.cat = m;
    else if (m.t === 'floor') st.floor = m;
    else if (m.t === 's') {
      if (m.rm) st.wRm = m.rm; else m.rm = st.wRm || [];
      if (m.dr) st.wDr = m.dr; else m.dr = st.wDr || [];
      if (m.sp) st.wSp = m.sp; else m.sp = st.wSp || [];
      st.snap = m; if (m.ev) st.ev.push(...m.ev.map(e => e.kind)); if (m.me && m.me.ev) st.ev.push(...m.me.ev.map(e => e.kind)); }
    else if (m.t === 'err') st.errs.push(m.m);
  });
  await new Promise(r => ws.on('open', r));
  const send = o => ws.send(JSON.stringify(o));
  send({ t: 'create', name: 'Smoke', pid: 'smoke' + Date.now() });
  await wait(400);
  send({ t: 'start' });
  await wait(1200);

  const F = st.floor;
  console.log('floor', F.floor, F.arena.w + 'x' + F.arena.h,
    '| rooms', F.arena.rooms.length, '| walls', F.arena.walls.length,
    '| doors', F.arena.doors.length, '| dressing', F.arena.dressing.length);
  console.log('  kinds:', F.arena.rooms.map(r => r.kind).join(', '));
  console.log('  spots:', st.snap.sp.map(x => x[1] + (x[6] ? ':' + x[6] : '')).join(', '));

  const me = () => st.snap.ps.find(p => p.id === st.id);
  console.log('  start room:', st.snap.me.rid, '| pos', Math.round(me().x), Math.round(me().y));

  // walk into the nearest combat room and check it seals
  const combat = F.arena.rooms.find(r => !['start', 'shop', 'treasure', 'forge', 'rest', 'curse', 'vault', 'boss'].includes(r.kind));
  send({ t: 'tp', x: combat.x + combat.w / 2, y: combat.y + combat.h / 2, hp: 9999 });
  await wait(1400);
  const sealed = st.snap.dr.filter(Boolean).length;
  console.log('  walked into', combat.kind, '-> enemies', st.snap.es.length,
    '| sealed doors', sealed, '| active flag', st.snap.rm[combat.id]);

  // let an enemy wind up, then look for the aim telegraph
  await wait(2500);
  const aims = st.ev.filter(k => k === 'aim').length;
  const tells = st.ev.filter(k => k === 'tell').length;
  console.log('  telegraphs seen: aim', aims, '| tell', tells);

  // parry spam while under fire
  let parries = 0;
  for (let i = 0; i < 40; i++) {
    send({ t: 'tp', hp: 9999 });
    send({ t: 'i', k: 64, a: Math.random() * 6.28 });
    await wait(120);
    send({ t: 'i', k: 0, a: 0 });
    await wait(60);
  }
  parries = st.ev.filter(k => k === 'parry').length;
  console.log('  parries landed:', parries, '| parry starts', st.ev.filter(k => k === 'parrystart').length);

  // clear it and confirm the doors reopen
  send({ t: 'tp', killall: 1 });
  await wait(900);
  console.log('  after clear -> sealed doors', st.snap.dr.filter(Boolean).length,
    '| cleared flag', st.snap.rm[combat.id]);

  // open a chest
  const chest = st.snap.sp.find(x => x[1] === 'chest');
  if (chest) {
    const before = st.snap.pk.length;
    send({ t: 'tp', x: chest[2], y: chest[3], keys: 2 });
    await wait(500);
    send({ t: 'buy' });
    await wait(600);
    console.log('  chest opened -> drops', before, '->', st.snap.pk.length);
  } else console.log('  no chest on this floor');

  // talk to an npc
  const npc = st.snap.sp.find(x => x[1] === 'npc');
  if (npc) {
    send({ t: 'tp', x: npc[2], y: npc[3] });
    await wait(500);
    send({ t: 'buy' });
    await wait(500);
    console.log('  talked to', npc[6], '->', st.ev.filter(k => k === 'talk').length, 'lines');
  }

  console.log('  errors:', st.errs);
  ws.close();
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
