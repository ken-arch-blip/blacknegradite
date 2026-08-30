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

  // --- the world itself: a floor is a map now, so photograph it as one
  const goRoom = async (kind) => {
    await host.evaluate(k => sendMsg({ t: 'tp', nextkind: k, hp: 9999 }), kind);
    await wait(500);
    const at = await host.evaluate(k => {
      const R = S.arena.rooms.find(r => r.kind === k && !r.cleared) || S.arena.rooms.find(r => r.kind === k);
      return R ? [Math.round(R.x + R.w / 2), Math.round(R.y + R.h / 2)] : null;
    }, kind);
    if (!at) throw new Error('no ' + kind + ' room on this floor');
    for (const p of [host, guest]) await p.evaluate(xy => sendMsg({ t: 'tp', x: xy[0], y: xy[1], hp: 9999 }), at);
    await wait(900);
    return host.evaluate(() => (S.arena.rooms[S.me.rid] || {}).kind);
  };
  const clearRoom = async () => {
    for (let i = 0; i < 10; i++) {
      await host.evaluate(() => { sendMsg({ t: 'tp', killall: 1, hp: 9999 }); if (S.snap.boss) sendMsg({ t: 'tp', killboss: 1 }); });
      await wait(450);
      const done = await host.evaluate(() => !S.snap.es.length && !S.snap.boss);
      if (done) break;
    }
    await wait(400);
  };
  // clear any protocol picker so it does not cover later screenshots
  const takeProtocol = async () => {
    for (const p of [host, guest]) {
      await p.evaluate(() => { if (S.me && S.me.ch) sendMsg({ t: 'choose', id: S.me.ch[0].id }); });
    }
    await wait(350);
  };

  // you start in a quiet room now, so walk into a fight before shooting at it
  const fightKind = await goRoom('fight');
  console.log('walked into:', fightKind);
  await wait(900);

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
    hp: S.snap.ps.find(p => p.id === S.id).hp,
    floor: S.floorIdx, rooms: S.arena.rooms.length, room: S.me.rid, phase: S.phase,
  }));
  console.log('fight state:', state);
  if (!state.arena) throw new Error('no arena');
  if (state.ents !== 2) throw new Error('both agents should be visible: ' + state.ents);
  if (state.enemies === 0) throw new Error('no enemies spawned');
  await host.screenshot({ path: 'shot-fight.png' }); log('fight shot done');

  const sealed = await host.evaluate(() => S.snap.dr.filter(Boolean).length);
  console.log('doors sealed mid-fight:', sealed);
  if (!sealed) throw new Error('a live room should have shut its doors');
  await host.screenshot({ path: 'shot-doors.png' }); log('sealed-door shot done');

  // the parry, mid-swing, with a shot coming in to catch
  await host.evaluate(() => {
    sendMsg({ t: 'i', k: 0, a: Math.PI });
    sendMsg({ t: 'pa' });
    sendMsg({ t: 'tp', hp: 9999, shotat: 0, shotdist: 85, shotspeed: 300 });
  });
  await wait(90);
  await host.screenshot({ path: 'shot-parry.png' }); log('parry shot done');

  await clearRoom();
  await takeProtocol();

  // a chest and someone to talk to
  const treasure = await goRoom('treasure');
  console.log('treasure room:', treasure);
  await host.evaluate(() => {
    const c = S.snap.sp.find(s => s[1] === 'chest' && s[7] === S.me.rid);
    if (c) sendMsg({ t: 'tp', x: c[2], y: c[3] + 60 });
  });
  await wait(700);
  await host.screenshot({ path: 'shot-chest.png' }); log('chest shot done');

  await goRoom('shop');
  await host.evaluate(() => {
    const n = S.snap.sp.find(s => s[1] === 'npc' && s[7] === S.me.rid);
    if (n) sendMsg({ t: 'tp', x: n[2], y: n[3] + 70 });
    sendMsg({ t: 'buy' });
  });
  await wait(700);
  await host.screenshot({ path: 'shot-npc.png' }); log('npc shot done');

  // the whole floor, drawn from the minimap data, so the map itself is checked
  const floorShape = await host.evaluate(() => ({
    w: S.arena.w, h: S.arena.h, rooms: S.arena.rooms.length,
    doors: S.arena.doors.length, kinds: S.arena.rooms.map(r => r.kind),
  }));
  console.log('floor:', floorShape);
  if (floorShape.rooms < 6) throw new Error('floor is not a world: ' + floorShape.rooms);

  // --- and on to VERITY, which sits at the far end of the floor
  const bossAt = await host.evaluate(() => {
    const R = S.arena.rooms.find(r => r.kind === 'boss');
    return [Math.round(R.x + R.w / 2), Math.round(R.y + R.h / 2)];
  });
  for (let i = 0; i < 8; i++) {
    for (const p of [host, guest]) await p.evaluate(xy => sendMsg({ t: 'tp', x: xy[0], y: xy[1], hp: 9999 }), bossAt);
    await wait(600);
    if (await host.evaluate(() => !!(S.snap && S.snap.boss))) break;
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
