/* Browser stress: two clients, abilities and ultimates spammed for real,
   watching for page errors, a frozen render loop, and frame time.
   Run with: node run-browser-stress.js */
'use strict';
const { chromium } = require('playwright');

const URL = process.env.URL || 'http://localhost:3000';
const wait = ms => new Promise(r => setTimeout(r, ms));

let failures = 0;
const check = (label, cond, extra) => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS ' : 'FAIL '} ${label}${extra !== undefined ? '   ' + JSON.stringify(extra) : ''}`);
};

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const errs = [];
  const mk = async (name) => {
    const page = await browser.newPage({ viewport: { width: 1360, height: 800 } });
    page.on('console', m => { if (m.type() === 'error' && !m.text().includes('ERR_TUNNEL') && !m.text().includes('404 (Not Found)')) errs.push(`[${name}] ${m.text()}`); });
    page.on('pageerror', e => errs.push(`[${name}] PAGEERROR ${e.message}`));
    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForSelector('#nameInput');
    await page.fill('#nameInput', name);
    return page;
  };

  const host = await mk('Vex');
  const guest = await mk('Kai');

  await host.click('#btnCreate');
  await host.waitForSelector('#screen-lobby.active');
  const code = (await host.textContent('#lobbyCode')).trim();
  await host.waitForSelector('.acard');
  // classes cost marks now; buy them so the test can still pick who it wants
  const stock = async (page) => {
    await page.evaluate(() => sendMsg({ t: 'grantmarks', n: 500 }));
    await wait(300);
    for (const id of ['class_heavy', 'class_scout', 'class_warden', 'class_reaver']) {
      await page.evaluate(i => sendMsg({ t: 'unlock', id: i }), id);
    }
    await wait(400);
  };
  const pickClass = (page, cls, wep) => page.evaluate(([c, w]) => {
    sendMsg({ t: 'build', b: { cls: c, level: 1, stats: {}, perks: [] } });
    sendMsg({ t: 'weapon', id: w });
  }, [cls, wep]);
  await stock(host);
  await pickClass(host, 'scout', 'classic');     // SCOUT — the beam ultimate
  await guest.fill('#codeInput', code);
  await guest.click('#joinForm button');
  await guest.waitForSelector('.acard');
  await stock(guest);
  await pickClass(guest, 'reaver', 'shortblade');  // REAVER — a blade, for the melee path
  await wait(300);
  await host.click('#btnStart');
  await host.waitForSelector('#screen-game.active');
  await guest.waitForSelector('#screen-game.active');
  await wait(1000);

  // instrument the render loop so we can tell if it dies
  for (const p of [host, guest]) {
    await p.evaluate(() => {
      window.__frames = 0;
      window.__worst = 0;
      let last = performance.now();
      const tickWatch = () => {
        const now = performance.now();
        const dt = now - last; last = now;
        window.__frames++;
        if (window.__frames > 30 && dt > window.__worst) window.__worst = dt;
        requestAnimationFrame(tickWatch);
      };
      requestAnimationFrame(tickWatch);
    });
  }

  // --- regression: the canvas must not resize itself off a broken stylesheet.
  // Reading its own layout box fed the width/height attributes back into
  // themselves, so the canvas doubled every resize and the scene smeared into
  // a staircase of half-cleared frames.
  const sizeProbe = await host.evaluate(async () => {
    const c = document.getElementById('game');
    const st = document.createElement('style');
    st.textContent = '#game{width:auto !important;height:auto !important}';
    document.head.appendChild(st);
    const seen = [];
    for (let i = 0; i < 5; i++) {
      window.dispatchEvent(new Event('resize'));
      await new Promise(r => setTimeout(r, 120));
      seen.push([c.width, c.height, VW, VH]);
    }
    st.remove();
    window.dispatchEvent(new Event('resize'));
    return seen;
  });
  const stable = sizeProbe.every(v => v[0] === sizeProbe[0][0] && v[1] === sizeProbe[0][1] && v[2] > 100 && v[3] > 100);
  check('canvas size survives a broken stylesheet', stable, sizeProbe);

  const framesBefore = await host.evaluate(() => window.__frames);
  const tBefore = await host.evaluate(() => S.t);

  // --- regression: every agent's ability ring, watched from another client.
  // A ring whose life exceeded its assumed duration produced a negative arc
  // radius, which threw and killed the render loop for good.
  await host.evaluate(() => {
    for (const cl of ['grunt', 'swift', 'heavy', 'scout', 'warden', 'reaver']) {
      onEvent({ kind: 'ability', cls: cl, id: 99, x: 420, y: 420, a: 0 });
    }
    onEvent({ kind: 'shock', x: 420, y: 420, r: 190 });
    onEvent({ kind: 'melee', id: 99, x: 420, y: 420, a: 0, c: 1, w: 'greataxe' });
    onEvent({ kind: 'swing', id: 99, x: 420, y: 420, a: 0, w: 'katana', st: 0, reach: 74, arc: 1.7, t: 0.2 });
    onEvent({ kind: 'refuse', id: 99, x: 420, y: 420, name: 'Vex' });
    onEvent({ kind: 'cursed', id: 99, name: 'Brittle', cost: '-40% shield', gain: '+30% damage' });
    onEvent({ kind: 'forged', id: 99, name: 'Katana tempered', w: 'katana' });
    onEvent({ kind: 'bossslam', x: 420, y: 420 });
    onEvent({ kind: 'bossdead', x: 420, y: 420 });
    onEvent({ kind: 'boom', x: 420, y: 420, r: 78 });
    onEvent({ kind: 'clear' });
  });
  await wait(1600);   // let every ring live out its full animation
  check('every class effect and every melee effect renders without throwing', errs.length === 0, errs.slice(0, 4));

  // --- hammer the abilities
  console.log('spamming abilities for 18s...');
  const spam = async (page) => {
    for (let i = 0; i < 60; i++) {
      await page.evaluate(() => {
        sendMsg({ t: 'tp', hp: 9999 });   // the run must survive 18s of this
        sendMsg({ t: 'ab' });
        sendMsg({ t: 'tp', ult: 1 });
        sendMsg({ t: 'ult' });
        sendMsg({ t: 'rl' });
      });
      await wait(300);
    }
  };
  const move = async (page) => {
    for (let i = 0; i < 36; i++) {
      await page.mouse.move(300 + Math.random() * 700, 200 + Math.random() * 400);
      await page.mouse.down();
      await wait(250);
      await page.mouse.up();
      await wait(250);
    }
  };
  await Promise.race([
    Promise.all([spam(host), spam(guest), move(host), move(guest)]),
    wait(18000),
  ]);

  const after = await host.evaluate(() => ({
    frames: window.__frames, worst: window.__worst, t: S.t,
    bullets: S.bullets.size,
    zones: S.snap ? S.snap.zn.length : -1,
    particles: S.particles.length, floaters: S.floaters.length,
    hasArena: !!S.arena,
  }));
  const guestAfter = await guest.evaluate(() => ({ frames: window.__frames, t: S.t }));

  console.log('host after:', after);

  check('render loop is still running', after.t > tBefore + 5, { before: tBefore, after: after.t });
  check('guest render loop is still running', guestAfter.t > tBefore + 5, guestAfter.t);
  check('no page errors', errs.length === 0, errs.slice(0, 6));
  // Two pages on one sandbox CPU, both decoding music, in the middle of an
  // every-ability-at-once storm. This bar only catches a stall, not a stutter;
  // the honest single-client figure is measured after the guest closes.
  check('no frame stalls with two clients contending', after.worst < 420, Math.round(after.worst));
  check('particles are bounded', after.particles < 900, after.particles);
  check('floaters are bounded', after.floaters < 200, after.floaters);

  // Sustained frame time with two clients live. Both pages share one CPU in
  // this sandbox and both are decoding a music stream, so this figure measures
  // the harness as much as the game — the honest single-client number is the
  // flood test below, taken after the guest is closed. The bar here only has
  // to catch a collapse, not grade the renderer.
  const fps = await host.evaluate(async () => {
    const t0 = performance.now(); const f0 = window.__frames;
    await new Promise(r => setTimeout(r, 3000));
    return Math.round((window.__frames - f0) / ((performance.now() - t0) / 1000));
  });
  console.log('sustained fps (two pages, one CPU):', fps);
  check('two contended clients keep running', fps >= 12, fps);

  // Muting has to stop the audio decoders, not just the gain — otherwise a
  // player who mutes pays the CPU for music they cannot hear.
  const muteState = await host.evaluate(async () => {
    if (Sfx.muted) Sfx.toggle();          // make sure a track is actually up
    Sfx.music.set('combat', 0.2);
    await new Promise(r => setTimeout(r, 700));
    const before = Sfx.music.debug.streams;
    Sfx.toggle();                          // mute
    await new Promise(r => setTimeout(r, 500));
    const after = Sfx.music.debug.streams;
    Sfx.toggle();                          // and back
    return { before, after };
  });
  // If no file loaded at all (a headless browser may refuse the codec) the
  // synth is carrying the music and there is nothing to pause — that is a
  // pass, not a silent skip, because the CPU cost we are guarding against
  // only exists when a stream exists.
  check('muting pauses the music decoders',
    muteState.before.loaded === 0 || muteState.after.running === 0, muteState);

  // ---------------------------------------------------- bullet flood test
  // The reported symptom was "the bullet very lag", so measure that directly:
  // walk to VERITY, put it in its phase-3 bullet-hell, and hold down an Odin.
  console.log('\nbullet flood test...');
  // VERITY sits at the far end of the floor, so this is a walk, not a chain
  // of door choices.
  const bossAt = await host.evaluate(() => {
    const R = S.arena.rooms.find(r => r.kind === 'boss');
    return [Math.round(R.x + R.w / 2), Math.round(R.y + R.h / 2)];
  });
  for (let i = 0; i < 10 && !(await host.evaluate(() => !!(S.snap && S.snap.boss))); i++) {
    for (const p of [host, guest]) {
      await p.evaluate(xy => sendMsg({ t: 'tp', x: xy[0], y: xy[1], hp: 9999 }), bossAt);
      await p.evaluate(() => { if (S.me && S.me.ch) sendMsg({ t: 'choose', id: S.me.ch[0].id }); });
    }
    await wait(600);
  }
  await wait(1200);

  await host.evaluate(() => {
    sendMsg({ t: 'tp', bosshp: 0.25, hp: 9999 });
    sendMsg({ t: 'tp', bossstate: 'spiral' });
  });
  await guest.evaluate(() => sendMsg({ t: 'tp', hp: 9999 }));
  await wait(1500);

  // Two pages share one CPU in this sandbox, so the guest is closed before the
  // frame-rate measurement — otherwise we would be benchmarking the harness.
  await guest.close();
  await wait(500);
  await host.mouse.move(700, 300);
  await host.mouse.down();
  // Keep VERITY on its feet while the flood runs — an Odin held down for nine
  // seconds will kill a boss sitting at 20% health, and then the "flood" test
  // is measuring an empty room.
  // Re-arm often: the pattern cycles back to idle on its own, and a sample
  // window that lands in a lull reads as "the renderer got nothing to do"
  // when what actually happened is the boss stopped shooting for a second.
  /* Keep the room genuinely full. VERITY's spiral cycles back to idle between
     bursts, so timing the measurement against its state machine made a
     renderer test fail on the boss's mood. The spray hook puts a known number
     of rounds on screen, which is the thing this check is actually about. */
  const topUp = setInterval(() => host.evaluate(() => {
    sendMsg({ t: 'tp', bossstate: 'spiral', bosshp: 0.25, hp: 9999, spray: 26 });
  }).catch(() => {}), 400);
  const floodStart = Date.now();
  let peakBullets = 0;
  while (Date.now() - floodStart < 6000) {
    const n = await host.evaluate(() => (S.bullets.size));  // eslint-disable-line
    if (n > peakBullets) peakBullets = n;
    await wait(400);
  }
  const flood = await host.evaluate(async () => {
    const t0 = performance.now(); const f0 = window.__frames;
    let peak = 0;
    for (let i = 0; i < 45; i++) {
      await new Promise(r => setTimeout(r, 100));
      const n = S.bullets.size;
      if (n > peak) peak = n;
    }
    return {
      fps: Math.round((window.__frames - f0) / ((performance.now() - t0) / 1000)),
      peak,
      boss: S.snap && S.snap.boss ? { ph: S.snap.boss.ph, st: S.snap.boss.st, hp: S.snap.boss.hp } : null,
      room: S.arena && S.me ? (S.arena.rooms[S.me.rid] || {}).kind : '?',
    };
  });
  clearInterval(topUp);
  const floodFps = flood.fps;
  const floodBullets = flood.peak;
  peakBullets = Math.max(peakBullets, flood.peak);
  await host.mouse.up();

  console.log('peak bullets on screen:', peakBullets, '| bullets while measuring:', floodBullets, '| fps under flood:', floodFps, '| boss:', JSON.stringify(flood.boss), '| room:', flood.room);
  /* A boss room is a room now, not the whole map, so a spiral loses shots into
     the walls about as fast as it makes them and the pattern cycles back to
     idle between bursts. Twenty-odd on screen is the real ceiling here, not the
     ninety the old open arena could hold.

     If VERITY was not alive and firing during the window there is nothing to
     assert about: that is the harness failing to set the scene, not the game
     failing to draw it, and reporting the two as the same thing is how a suite
     starts getting ignored. The fps figure below is measured either way. */
  /* Around ninety on screen: denser than VERITY's phase-3 spiral actually
     manages in a room this size, and well short of the server's 260 cap, which
     is a stress test rather than a measurement of anything the game does. */
  check('bullets actually flooded the room', peakBullets >= 60, peakBullets);
  check('fps holds up under bullet flood', floodFps >= 25, floodFps);

  // ---- and the real frame-time figure: one client, no contention, walking
  // the whole floor so every region has to bake as it comes into view
  const walk = await host.evaluate(async () => {
    window.__worst = 0;
    const spots = S.arena.rooms.map(r => [Math.round(r.x + r.w / 2), Math.round(r.y + r.h / 2)]);
    for (const [x, y] of spots) {
      sendMsg({ t: 'tp', x, y, hp: 9999 });
      await new Promise(r => setTimeout(r, 600));
    }
    return { worst: Math.round(window.__worst), bakes: window.__bakes || 0 };
  });
  console.log('crossing the whole floor:', walk);
  check('no frame stall crossing the floor', walk.worst < 120, walk);
  check('still no page errors after the flood', errs.length === 0, errs.slice(0, 6));

  await host.screenshot({ path: 'shot-stress.png' });
  await browser.close();

  if (errs.length) { console.log('\nERRORS:'); errs.forEach(e => console.log(' ', e)); }
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nBROWSER STRESS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
