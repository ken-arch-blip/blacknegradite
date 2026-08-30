/* Regressions for the polish pass: hit stop, camera punch, music states and
   the audio mixer. Run with: node run-polish.js */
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
  const page = await browser.newPage({ viewport: { width: 1360, height: 800 } });
  page.on('console', m => {
    const s = m.text();
    // the sandbox has no route to Google Fonts; the page has fallbacks
    if (m.type() === 'error' && !s.includes('404 (Not Found)') && !s.includes('ERR_TUNNEL')) errs.push(s);
  });
  page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForSelector('#nameInput');

  // ------------------------------------------------------------- the mixer
  // The audio study this pass came from found "no volume control" was itself
  // a complaint, so the dock has to be reachable before the run even starts.
  await page.click('#mixBtn');
  await wait(200);
  check('mixer opens from the menu', await page.isVisible('#mixPanel.open'));
  await page.$eval('#vol_music', el => {
    el.value = '20';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(150);
  const vols = await page.evaluate(() => Sfx.volumes);
  check('music slider moves the music bus', Math.abs(vols.music - 0.2) < 0.02, vols);
  const persisted = await page.evaluate(() => localStorage.getItem('bm_vol_music'));
  check('the level is remembered', persisted === '0.2', persisted);
  await page.$eval('#vol_music', el => {
    el.value = '50';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.mouse.click(400, 600);            // outside click closes it
  await wait(200);
  check('mixer closes on an outside click', !(await page.isVisible('#mixPanel.open')));

  // --------------------------------------------------------------- the run
  await page.fill('#nameInput', 'Vex');
  await page.click('#btnCreate');
  await page.waitForSelector('#screen-lobby.active');
  await page.waitForSelector('.acard');
  await page.click('#btnStart');
  await page.waitForSelector('#screen-game.active');
  await wait(1200);

  // A run starts in a quiet room now, so walk into a fight before asking what
  // the music is doing.
  await page.evaluate(() => sendMsg({ t: 'tp', nextkind: 'fight', hp: 9999 }));
  await wait(600);
  await page.evaluate(() => {
    const R = S.arena.rooms.find(r => r.kind === 'fight' && !r.cleared);
    if (R) sendMsg({ t: 'tp', x: R.x + R.w / 2, y: R.y + R.h / 2, hp: 9999 });
  });
  await wait(1600);
  check('music follows you into a fight', await page.evaluate(() => Sfx.music.state) === 'combat',
    await page.evaluate(() => Sfx.music.state));

  // ------------------------------------------------------------- hit stop
  // A freeze that outlives its window, or one that a busy room can chain into
  // permanent slow motion, is worse than no freeze at all.
  const stop = await page.evaluate(async () => {
    const seen = [];
    for (let i = 0; i < 60; i++) {          // sixty kills back to back
      onEvent({ kind: 'die', x: 300, y: 300 });
      onEvent({ kind: 'dmg', x: 300, y: 300, v: 40, c: 1 });
      await new Promise(r => setTimeout(r, 30));
      seen.push(S.hitstop);
    }
    const peak = Math.max(...seen);
    const t0 = S.t;
    await new Promise(r => setTimeout(r, 700));
    return { peak, advanced: S.t - t0, resting: S.hitstop };
  });
  check('hit stop stays inside its window', stop.peak > 0 && stop.peak <= 0.26, stop.peak);
  check('a stream of kills cannot chain into slow motion', stop.advanced > 0.55, stop.advanced);
  check('hit stop clears itself', stop.resting <= 0, stop.resting);

  const big = await page.evaluate(async () => {
    onEvent({ kind: 'bossdead', x: 400, y: 400 });
    const at = S.hitstop;
    await new Promise(r => setTimeout(r, 900));
    return { at, after: S.hitstop };
  });
  check('a boss death freezes longer than a grunt', big.at > 0.15, big.at);
  check('and still lets go', big.after <= 0, big.after);

  // --------------------------------------------------------------- camera
  // These checks watch the camera settle over several seconds, so nothing may
  // shoot the tester in the meantime — a stray hit re-arms the camera punch,
  // and a death would end the run underneath the measurement.
  const keepAlive = setInterval(() => {
    page.evaluate(() => { sendMsg({ t: 'tp', hp: 9999, killall: 1 }); }).catch(() => {});
  }, 500);
  await wait(900);

  /* The camera follows you across a floor now instead of framing one room, so
     the invariant changed with it: the view may never show anything outside
     the world. A punch that zoomed *out* past the map edge, or a lead that
     panned off it, would put a band of nothing where the floor should be —
     the same class of bug as before, in the new camera's terms. */
  const cam = await page.evaluate(async () => {
    const A = S.arena;
    const box = () => {
      const v = S.view;
      return { z: S.zoom, l: -v.ox / v.z, t: -v.oy / v.z, r: (VW - v.ox) / v.z, b: (VH - v.oy) / v.z };
    };
    for (let i = 0; i < 400 && S.zoom !== 1; i++) await new Promise(r => requestAnimationFrame(r));
    const rest = box();
    const frames = [];
    onEvent({ kind: 'bossin', name: 'VERITY', x: 400, y: 400 });
    for (let i = 0; i < 90; i++) {
      await new Promise(r => requestAnimationFrame(r));
      frames.push(box());
    }
    return { rest, frames, world: { w: A.w, h: A.h }, zoomed: Math.max(...frames.map(f => f.z)) };
  });
  check('a boss entrance punches the camera in', cam.zoomed > 1.02, cam.zoomed);
  const off = cam.frames.find(f =>
    f.l < -0.5 || f.t < -0.5 || f.r > cam.world.w + 0.5 || f.b > cam.world.h + 0.5);
  check('the camera never looks off the edge of the world', !off, off && { off, world: cam.world });
  check('zoom stays sane', cam.frames.every(f => f.z >= 1 && f.z <= 1.25));

  await wait(3600);
  const settled = await page.evaluate(() => S.zoom);
  check('the camera settles back out of the punch', settled === 1, settled);

  // ------------------------------------------------------- music crossfade
  // Never a cut. Both tracks have to be audible at once mid-fade — that is the
  // whole point, since an abrupt switch was the loudest complaint in the study
  // this pass came from.
  const before = await page.evaluate(() => Sfx.music.debug);
  check('the sequencer is actually running', before.running && before.steps > 20, before);

  const fade = await page.evaluate(async () => {
    Sfx.music.set('shop', 2.0);
    await new Promise(r => setTimeout(r, 700));
    const mid = Sfx.music.debug;            // 700ms into a 2s fade
    await new Promise(r => setTimeout(r, 1800));
    return { mid, done: Sfx.music.debug };
  });
  check('a shop switches the music', fade.done.state === 'shop', fade.done.state);
  const lvl = Object.fromEntries(fade.mid.levels);
  const outgoing = Object.fromEntries(before.levels);
  const prev = Object.keys(outgoing).find(k => outgoing[k] > 0.5);
  check('the old track is still audible mid-fade (no hard cut)',
    lvl[prev] > 0.15 && lvl.shop > 0.15, { prev, mid: fade.mid.levels });
  const done = Object.fromEntries(fade.done.levels);
  check('the fade completes to one track',
    done.shop > 0.95 && Object.entries(done).every(([k, v]) => k === 'shop' || v < 0.05),
    fade.done.levels);
  check('the clock never stalls', fade.done.steps > before.steps + 10,
    { before: before.steps, after: fade.done.steps });
  // Three room changes must produce exactly three fades. Re-triggering an
  // in-flight fade from its current value is how the outgoing track used to
  // get stranded at a third of its volume, halving forever without arriving.
  check('a settled fade is not re-triggered', fade.done.sets === before.sets + 1,
    { before: before.sets, after: fade.done.sets });

  clearInterval(keepAlive);
  await page.screenshot({ path: 'shot-mixer.png' });
  check('no page errors', errs.length === 0, errs.slice(0, 5));

  await browser.close();
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nPOLISH CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
