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

  const hop = async (kind) => {
    await p.evaluate(k => sendMsg({ t: 'tp', nextkind: k, hp: 9999, keys: 2, tokens: 2, credits: 6000 }), kind);
    for (let i = 0; i < 4; i++) {
      await p.evaluate(() => { sendMsg({ t: 'tp', killall: 1 }); if (S.snap.boss) sendMsg({ t: 'tp', killboss: 1 }); });
      await wait(500);
      const po = await p.evaluate(() => S.snap.po[0] || null);
      if (!po) break;
      const before = await p.evaluate(() => S.roomIdx);
      for (let j = 0; j < 25; j++) {
        await p.evaluate(([x,y]) => sendMsg({ t: 'tp', x, y }), [po[0], po[1]]);
        await wait(280);
        if ((await p.evaluate(() => S.roomIdx)) !== before) break;
      }
      await wait(600);
      if ((await p.evaluate(() => S.snap.kd)) === kind) break;
      await p.evaluate(k => sendMsg({ t: 'tp', nextkind: k, hp: 9999 }), kind);
    }
    return p.evaluate(() => S.snap.kd);
  };

  for (const kind of ['treasure', 'forge', 'curse', 'vault', 'shop', 'rest']) {
    const got = await hop(kind);
    // stand in the middle so the dressing is in frame
    await p.evaluate(() => sendMsg({ t: 'tp', x: S.arena.w / 2, y: S.arena.h * 0.66, hp: 9999 }));
    await wait(700);
    await p.screenshot({ path: `shot-room-${kind}.png` });
    console.log(`${kind} -> ${got}`);
  }

  // and a doorway shot: three coloured doors side by side
  await p.evaluate(() => { sendMsg({ t: 'tp', killall: 1 }); });
  await wait(700);
  await p.evaluate(() => sendMsg({ t: 'tp', x: S.arena.w / 2, y: 260, hp: 9999 }));
  await wait(700);
  await p.screenshot({ path: 'shot-doors.png' });
  console.log('doors:', await p.evaluate(() => S.snap.po.map(x => x[2])));
  console.log('errors:', errs.slice(0, 6));
  await b.close();
  process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
