/* Headless two-player smoke test. Run the server first, then: node test.js */
'use strict';
const { chromium } = require('playwright');

const URL = process.env.URL || 'http://localhost:3000';
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}
  );
  const errs = [];
  const mk = async (name) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
    page.on('console', m => { if (m.type() === 'error') errs.push(`[${name}] ${m.text()}`); });
    page.on('pageerror', e => errs.push(`[${name}] PAGEERROR ${e.message}`));
    await page.goto(URL);
    await page.fill('#nameInput', name);
    return page;
  };

  const host = await mk('Vex');
  const guest = await mk('Kai');

  await host.click('#btnCreate');
  await host.waitForSelector('#screen-lobby.active', { timeout: 5000 });
  const code = (await host.textContent('#lobbyCode')).trim();
  console.log('lobby code:', code);

  await guest.fill('#codeInput', code);
  await guest.click('#joinForm button');
  await guest.waitForSelector('#screen-lobby.active', { timeout: 5000 });

  const cards = await host.$$eval('.rcard', els => els.length);
  console.log('roster cards on host:', cards);
  if (cards !== 2) throw new Error('roster did not show both players');

  await host.click('#btnStart');
  await host.waitForSelector('#screen-game.active', { timeout: 5000 });
  await guest.waitForSelector('#screen-game.active', { timeout: 5000 });
  console.log('match started on both clients');

  // move host around and swing
  await host.mouse.move(900, 300);
  await host.keyboard.down('KeyD');
  await host.keyboard.down('KeyS');
  const p0 = await host.evaluate(() => { const e = S.ents.get(S.id); return e ? [e.x, e.y] : null; });
  await wait(1200);
  await host.keyboard.up('KeyD');
  await host.keyboard.up('KeyS');
  const p1 = await host.evaluate(() => { const e = S.ents.get(S.id); return [e.x, e.y]; });
  const moved = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  console.log('host moved', Math.round(moved), 'px');
  if (moved < 40) throw new Error('player did not move');

  // stand the two of them next to a crate so the screenshot shows a real scene
  await host.evaluate(() => {
    const l = S.snap.lt[0];
    S.ws.send(JSON.stringify({ t: 'tp', x: l[1] - 60, y: l[2] + 30, ang: 0, immune: 0 }));
  });
  await wait(300);
  const hp = await host.evaluate(() => { const e = S.ents.get(S.id); return [e.x, e.y]; });
  await guest.evaluate(([x, y]) => {
    S.ws.send(JSON.stringify({ t: 'tp', x: x + 95, y: y - 20, ang: 3.14, immune: 0 }));
  }, hp);
  await wait(500);

  await host.mouse.move(900, 340);
  await wait(120);
  await host.mouse.click(900, 340);
  await wait(180);

  // hold E somewhere (may or may not be on loot, just exercising the path)
  await host.keyboard.down('KeyE');
  await wait(600);
  await host.keyboard.up('KeyE');

  const state = await host.evaluate(() => ({
    hasWorld: !!S.world,
    ents: S.ents.size,
    loot: S.loot.size,
    hp: S.me.hp,
    tl: S.timeLeft,
    banked: S.me.banked,
  }));
  console.log('host state:', state);
  if (!state.hasWorld) throw new Error('no world');
  if (state.loot === 0) throw new Error('no loot spawned');
  if (state.tl <= 0 || state.tl > 620) throw new Error('bad round timer: ' + state.tl);
  if (state.ents < 2) throw new Error('players cannot see each other');

  const gstate = await guest.evaluate(() => ({ ents: S.ents.size, loot: S.loot.size }));
  console.log('guest state:', gstate);

  await host.screenshot({ path: 'shot-game.png' });
  await guest.screenshot({ path: 'shot-game-2.png' });

  // lobby + menu shots for reference
  const solo = await mk('Ash');
  await solo.screenshot({ path: 'shot-menu.png' });
  await solo.click('#btnCreate');
  await solo.waitForSelector('#screen-lobby.active');
  await solo.screenshot({ path: 'shot-lobby.png' });

  await browser.close();

  if (errs.length) {
    console.log('\nCONSOLE ERRORS:');
    errs.forEach(e => console.log(' ', e));
    process.exit(1);
  }
  console.log('\nALL CHECKS PASSED');
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
