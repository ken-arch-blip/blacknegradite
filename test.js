/* Headless browser test + screenshots. Run with: node run-visual.js */
'use strict';
const { chromium } = require('playwright');

const URL = process.env.URL || 'http://localhost:3000';
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const t0 = Date.now();
  const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  log('browser up');
  const errs = [];
  const mk = async (name) => {
    const page = await browser.newPage({ viewport: { width: 1360, height: 800 } });
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('ERR_TUNNEL') && !m.text().includes('404 (Not Found)')) errs.push(`[${name}] ${m.text()}`); });
    page.on('pageerror', e => errs.push(`[${name}] PAGEERROR ${e.message}`));
    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForSelector('#nameInput', { timeout: 10000 });
    await page.fill('#nameInput', name);
    log('page ready:', name);
    return page;
  };

  const host = await mk('Vex');
  const guest = await mk('Kai');
  await host.screenshot({ path: 'shot-menu.png' });

  await host.click('#btnCreate');
  await host.waitForSelector('#screen-lobby.active', { timeout: 5000 });
  const code = (await host.textContent('#lobbyCode')).trim();
  console.log('squad code:', code);

  await host.waitForSelector('.acard', { timeout: 5000 });
  await host.evaluate(() => sendMsg({ t: 'grantmarks', n: 600 }));
  await wait(300);
  for (const id of ['class_heavy', 'class_scout', 'class_warden', 'class_reaver', 'plating']) {
    await host.evaluate(i => sendMsg({ t: 'unlock', id: i }), id);
  }
  await wait(500);
  // SCOUT with a gun; the beam ultimate is the one worth photographing
  await host.evaluate(() => {
    sendMsg({ t: 'build', b: { cls: 'scout', level: 1, stats: { power: 4, finesse: 14, vitality: 4, guard: 3, tempo: 6 }, perks: ['weakpoint'] } });
    sendMsg({ t: 'weapon', id: 'classic' });
  });
  await guest.fill('#codeInput', code);
  await guest.click('#joinForm button');
  await guest.waitForSelector('#screen-lobby.active', { timeout: 5000 });
  await guest.waitForSelector('.acard', { timeout: 5000 });
  await guest.evaluate(() => sendMsg({ t: 'grantmarks', n: 400 }));
  await wait(300);
  await guest.evaluate(() => sendMsg({ t: 'unlock', id: 'class_reaver' }));
  await wait(400);
  // REAVER with a katana, so the screenshots show the melee path too
  await guest.evaluate(() => {
    sendMsg({ t: 'build', b: { cls: 'reaver', level: 1, stats: { power: 12, finesse: 6, vitality: 4, guard: 1, tempo: 7 }, perks: ['cleave'] } });
    sendMsg({ t: 'weapon', id: 'shortblade' });
  });
  await wait(500);
  await host.screenshot({ path: 'shot-lobby.png' });
  const armoury = await host.$$eval('.ucard', e => e.length);
  if (armoury < 6) throw new Error('armoury did not render: ' + armoury);
  const perks = await host.$$eval('.pkcard', e => e.length);
  if (perks < 20) throw new Error('perk grid did not render: ' + perks);
  const stats = await host.$$eval('.srow', e => e.length);
  if (stats !== 5) throw new Error('stat rows did not render: ' + stats);
  console.log('builder: ' + perks + ' perks, ' + stats + ' stats');
  const marks = await host.textContent('#marksCount');
  console.log('armoury cards:', armoury, '| marks:', marks);

  const cards = await host.$$eval('.rcard', e => e.length);
  if (cards !== 2) throw new Error('roster did not show both runners');

  await host.click('#btnStart');
  await host.waitForSelector('#screen-game.active', { timeout: 5000 });
  await guest.waitForSelector('#screen-game.active', { timeout: 5000 });
  await wait(1200);

  // move + shoot so the fight screenshot has something happening
  await host.mouse.move(900, 400);
  await host.keyboard.down('KeyD');
  await host.mouse.down();
  await wait(900);
  await host.mouse.up();
  await host.keyboard.up('KeyD');
  await wait(200);

  const state = await host.evaluate(() => ({
    arena: !!S.arena, ents: S.ents.size, enemies: S.enemies.size,
    hp: S.snap.ps.find(p => p.id === S.id).hp, room: S.roomIdx, phase: S.phase,
  }));
  console.log('fight state:', state);
  if (!state.arena) throw new Error('no arena');
  if (state.ents !== 2) throw new Error('both agents should be visible: ' + state.ents);
  if (state.enemies === 0) throw new Error('no enemies spawned');
  await host.screenshot({ path: 'shot-fight.png' }); log('fight shot done');

  // --- walk the squad to the boss room
  const advance = async () => {
    const idx = await host.evaluate(() => S.roomIdx);
    await host.evaluate(() => sendMsg({ t: 'tp', killall: 1 }));
    await wait(500);
    const target = await host.evaluate(() => (S.snap.po[0] || null));
    if (!target) throw new Error('no doors after clearing');
    for (const p of [host, guest]) {
      await p.evaluate(([x, y]) => sendMsg({ t: 'tp', x, y }), [target[0], target[1]]);
    }
    for (let i = 0; i < 30; i++) {
      const now = await host.evaluate(() => S.roomIdx);
      if (now !== idx) return;
      await host.evaluate(([x, y]) => sendMsg({ t: 'tp', x, y }), [target[0], target[1]]);
      await wait(300);
    }
    throw new Error('failed to advance a room');
  };
  // clear any protocol picker so it does not cover later screenshots
  const takeProtocol = async () => {
    for (const p of [host, guest]) {
      await p.evaluate(() => { if (S.me && S.me.ch) sendMsg({ t: 'choose', id: S.me.ch[0].id }); });
    }
    await wait(350);
  };
  // four slots to a floor now, so the boss is at index 4 — walk until VERITY
  // is actually in the room rather than counting doors
  let guard = 0;
  while (!(await host.evaluate(() => !!(S.snap && S.snap.boss)))) {
    log('advancing from room', await host.evaluate(() => S.roomIdx));
    await advance(); await takeProtocol();
    if (++guard > 8) throw new Error('never reached the boss');
  }
  await wait(1400);

  const boss = await host.evaluate(() => (S.snap.boss ? { name: S.snap.boss.name, ph: S.snap.boss.ph, r: S.snap.boss.r } : null));
  console.log('boss:', boss);
  if (!boss) throw new Error('VERITY did not spawn');

  // park the two agents in front of it for the portrait
  await host.evaluate(() => {
    const b = S.snap.boss;
    sendMsg({ t: 'tp', x: b.x - 190, y: b.y + 300 });
  });
  await guest.evaluate(() => {
    const b = S.snap.boss;
    sendMsg({ t: 'tp', x: b.x + 170, y: b.y + 320 });
  });
  await wait(900);
  await host.screenshot({ path: 'shot-verity-p1.png' });

  await host.evaluate(() => sendMsg({ t: 'tp', bosshp: 0.55 }));
  await wait(1500);
  await host.screenshot({ path: 'shot-verity-p2.png' });

  await host.evaluate(() => sendMsg({ t: 'tp', bosshp: 0.18 }));
  await wait(2200);
  const ph = await host.evaluate(() => S.snap.boss.ph);
  console.log('phase after damage:', ph);
  await host.screenshot({ path: 'shot-verity-p3.png' });

  // charge telegraph
  await host.evaluate(() => sendMsg({ t: 'tp', bossstate: 'telegraph' }));
  await wait(350);
  await host.screenshot({ path: 'shot-verity-charge.png' });

  // protocol picker — drop the socket first so an incoming snapshot does not
  // immediately close the overlay again
  await host.evaluate(() => {
    S.ws.close();
    S.me.ch = [
      { id: 'crit', name: 'Weak Point', blurb: '+12% crit chance (crits deal double)', rarity: 2 },
      { id: 'double', name: 'Twin Barrel', blurb: 'Fire one extra round per shot, wider spread', rarity: 3 },
      { id: 'boots', name: 'Light Frame', blurb: '+12% move speed', rarity: 1 },
    ];
    openChoices(S.me.ch);
  });
  await wait(600);
  await host.screenshot({ path: 'shot-protocol.png' });

  // results screen
  await host.evaluate(() => {
    renderResults({
      won: true, rooms: 14, kills: 212, time: 902,
      players: [
        { id: 1, name: 'Vex', pfp: null, cls: 'scout', level: 4, look: { body: '#e6b450', trim: '#e6b450', emblem: 2 }, curses: [], kills: 121, credits: 1400, weapon: 'vandal',
          protocols: [{ id: 'crit', n: 3 }, { id: 'rapid', n: 2 }, { id: 'pierce', n: 1 }] },
        { id: 2, name: 'Kai', pfp: null, cls: 'reaver', level: 3, look: { body: '#c05ad0', trim: '#e6b450', emblem: 5 }, curses: ['brittle'], kills: 91, credits: 900, weapon: 'katana',
          protocols: [{ id: 'plate', n: 4 }, { id: 'vamp', n: 2 }] },
      ],
    });
    show('results');
  });
  await wait(600);
  await host.screenshot({ path: 'shot-results.png' });

  await browser.close();
  if (errs.length) {
    console.log('\nCONSOLE ERRORS:');
    errs.forEach(e => console.log(' ', e));
    process.exit(1);
  }
  console.log('\nALL VISUAL CHECKS PASSED');
  process.exit(0);
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
