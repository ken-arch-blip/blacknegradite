/* Screenshots of each new room type, so the dressing and the door colours can
   be looked at rather than assumed. Run with: node run-rooms.js */
'use strict';
const { chromium } = require('playwright');
const wait = ms => new Promise(r => setTimeout(r, ms));
const URL = process.env.URL || 'http://localhost:3000';

(async () => {
  const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const p = await b.newPage({ viewport: { width: 1360, height: 820 } });
  const errs = [];
  p.on('console', m => { const s = m.text(); if (m.type()==='error' && !s.includes('ERR_TUNNEL') && !s.includes('404')) errs.push(s); });
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  await p.goto(URL, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#nameInput');
  await p.fill('#nameInput', 'Vex');
  await p.click('#btnCreate');
  await p.waitForSelector('.acard');
  await wait(500);
  await p.evaluate(() => sendMsg({ t: 'grantmarks', n: 600 }));
  await wait(300);
  for (const id of ['class_heavy','class_reaver']) await p.evaluate(i => sendMsg({t:'unlock',id:i}), id);
  await wait(400);
  await p.evaluate(() => {
    sendMsg({ t: 'build', b: { cls: 'reaver', level: 1, stats: { power: 12, finesse: 6, vitality: 4, guard: 1, tempo: 7 }, perks: ['cleave'] } });
    sendMsg({ t: 'weapon', id: 'shortblade' });
  });
  await wait(400);
  await p.click('#btnStart');
  await p.waitForSelector('#screen-game.active');
  await wait(1200);

  /* Rooms are places on a map now: name the kind, then walk there. The test
     hook renames the nearest uncleared room, which is the only way to get a
     Vault and a Forge on the same floor reliably. */
  const goRoom = async (kind) => {
    await p.evaluate(k => sendMsg({ t: 'tp', nextkind: k, hp: 9999, keys: 2, tokens: 2, credits: 6000 }), kind);
    await wait(500);
    const at = await p.evaluate(k => {
      const R = S.arena.rooms.find(r => r.kind === k && !r.cleared) || S.arena.rooms.find(r => r.kind === k);
      return R ? [Math.round(R.x + R.w / 2), Math.round(R.y + R.h / 2)] : null;
    }, kind);
    if (!at) return null;
    await p.evaluate(xy => sendMsg({ t: 'tp', x: xy[0], y: xy[1], hp: 9999 }), at);
    await wait(900);
    return p.evaluate(() => (S.arena.rooms[S.me.rid] || {}).kind);
  };

  for (const kind of ['treasure', 'forge', 'curse', 'vault', 'shop', 'rest']) {
    const got = await goRoom(kind);
    await wait(500);
    await p.screenshot({ path: `shot-room-${kind}.png` });
    console.log(`${kind} -> ${got}`);
  }

  // and the map itself: stand in a fight room so the doors are shut behind you
  await goRoom('fight');
  await wait(800);
  await p.screenshot({ path: 'shot-room-sealed.png' });
  console.log('sealed doors:', await p.evaluate(() => S.snap.dr.filter(Boolean).length),
    '| rooms:', await p.evaluate(() => S.arena.rooms.map(r => r.kind).join(',')));
  console.log('errors:', errs.slice(0, 6));
  await b.close();
  process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
