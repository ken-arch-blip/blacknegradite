/* Stress test: four clients spamming abilities, ultimates and sustained fire.
   Watches for server exceptions and measures bandwidth + message rate.
   Run with: node run-stress.js */
'use strict';
const WebSocket = require('ws');

const URL = process.env.WSURL || 'ws://localhost:3000';
const wait = ms => new Promise(r => setTimeout(r, ms));
const CLASSES = ['grunt', 'swift', 'heavy', 'reaver'];
// two of the four swing steel, so the stress covers both weapon paths
const WEAPONS = ['classic', 'shortblade', 'classic', 'shortblade'];

function client(name, cls, wep) {
  const ws = new WebSocket(URL);
  const c = {
    ws, name, cls, wep, id: null, code: null, snap: null, room: null, over: null,
    bytes: 0, msgs: 0, evs: 0, errors: [], pid: 'stress' + name + Date.now(),
  };
  ws.on('message', d => {
    c.bytes += d.length; c.msgs++;
    let m; try { m = JSON.parse(d); } catch (e) { c.errors.push('bad json'); return; }
    if (m.t === 'joined') { c.id = m.id; c.code = m.code; }
    else if (m.t === 'room') c.room = m;
    else if (m.t === 's') { c.snap = m; if (m.ev) c.evs += m.ev.length; }
    else if (m.t === 'ev') c.evs++;
    else if (m.t === 'runover') c.over = m;
    else if (m.t === 'err') c.errors.push(m.m);
  });
  ws.on('error', e => c.errors.push('ws error: ' + e.message));
  c.send = o => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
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

(async () => {
  const cs = [];
  for (let i = 0; i < 4; i++) cs.push(client('P' + i, CLASSES[i], WEAPONS[i]));
  const [a] = cs;
  await a.open;
  a.send({ t: 'create', name: 'P0', pid: a.pid });
  await wait(300);
  for (let i = 1; i < 4; i++) {
    await cs[i].open;
    cs[i].send({ t: 'join', code: a.code, name: 'P' + i, pid: cs[i].pid });
  }
  await wait(300);
  // classes are unlocked with marks now, so buy them before picking
  cs.forEach(c => c.send({ t: 'grantmarks', n: 400 }));
  await wait(300);
  for (const c of cs) {
    for (const id of ['class_heavy', 'class_scout', 'class_warden', 'class_reaver']) c.send({ t: 'unlock', id });
  }
  await wait(400);
  cs.forEach(c => c.send({ t: 'build', b: { cls: c.cls, level: 1, stats: {}, perks: [] } }));
  await wait(250);
  cs.forEach(c => c.send({ t: 'weapon', id: c.wep }));
  await wait(300);
  check('four clients joined', cs.every(c => c.id), cs.map(c => c.id));

  a.send({ t: 'start' });
  await wait(900);
  check('run started', !!a.room);

  // --- everyone holds fire, spams Q and F, and wanders
  let ticking = true;
  const spam = setInterval(() => {
    if (!ticking) return;
    for (const c of cs) {
      const ang = Math.random() * Math.PI * 2;
      c.send({ t: 'i', k: 16 | (1 << ((Math.random() * 4) | 0)), a: ang });
      if (Math.random() < 0.35) c.send({ t: 'ab' });
      if (Math.random() < 0.2) { c.send({ t: 'tp', ult: 1 }); c.send({ t: 'ult' }); }
      if (Math.random() < 0.1) c.send({ t: 'rl' });
    }
  }, 60);

  const t0 = Date.now();
  const bytes0 = cs.reduce((s, c) => s + c.bytes, 0);

  // ride through several rooms including the boss
  for (let room = 0; room < 5; room++) {
    const deadline = Date.now() + 9000;
    while (Date.now() < deadline) {
      await wait(700);
      if (a.snap && a.snap.ph !== 'fight') break;
    }
    // heal everyone so the run does not end early, then move on
    cs.forEach(c => c.send({ t: 'tp', hp: 200 }));
    a.send({ t: 'tp', killall: 1 });
    if (a.snap && a.snap.boss) a.send({ t: 'tp', killboss: 1 });
    await wait(700);
    a.send({ t: 'tp', killall: 1 });
    await wait(600);
    const po = a.snap && a.snap.po[0];
    if (!po) break;
    for (const c of cs) c.send({ t: 'tp', x: po[0], y: po[1] });
    await wait(1200);
    for (const c of cs) if (c.me() && c.me().ch) c.send({ t: 'choose', id: c.me().ch[0].id });
    await wait(300);
  }

  const secs = (Date.now() - t0) / 1000;
  const bytes = cs.reduce((s, c) => s + c.bytes, 0) - bytes0;
  const msgs = cs.reduce((s, c) => s + c.msgs, 0);
  const evs = cs.reduce((s, c) => s + c.evs, 0);

  ticking = false;
  clearInterval(spam);
  await wait(500);

  console.log('\n--- traffic ---');
  console.log(`duration        ${secs.toFixed(1)}s`);
  console.log(`total bytes     ${(bytes / 1024).toFixed(0)} KB across 4 clients`);
  console.log(`per client      ${(bytes / 4 / secs / 1024).toFixed(1)} KB/s`);
  console.log(`messages        ${msgs} (${(msgs / secs).toFixed(0)}/s across 4)`);
  console.log(`of which events ${evs}`);

  const alive = cs.filter(c => c.ws.readyState === 1).length;
  check('server still up, all sockets alive', alive === 4, alive);
  check('no client errors', cs.every(c => c.errors.length === 0), cs.flatMap(c => c.errors).slice(0, 5));
  check('snapshots still arriving', !!a.snap && a.snap.ps.length === 4, a.snap && a.snap.ps.length);
  check('bandwidth under 60 KB/s per client', bytes / 4 / secs / 1024 < 60, +(bytes / 4 / secs / 1024).toFixed(1));

  cs.forEach(c => c.ws.close());
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nSTRESS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('ERROR:', e); process.exit(1); });
