/* Frame-cost bisect: walks to the boss, floods the room, then measures fps
   with each draw stage disabled in turn. Run with: node run-profile.js */
'use strict';
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:3000';
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const page = await browser.newPage({ viewport: { width: 1360, height: 800 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#nameInput');
  await page.fill('#nameInput', 'Prof');
  await page.click('#btnCreate');
  await page.waitForSelector('.acard');
  await page.evaluate(() => {
    sendMsg({ t: 'build', b: { cls: 'grunt', level: 1, stats: {}, perks: [] } });
    sendMsg({ t: 'weapon', id: 'classic' });
  });
  await page.click('#btnStart');
  await page.waitForSelector('#screen-game.active');
  await wait(1200);

  await page.evaluate(() => {
    window.__frames = 0;
    const t = () => { window.__frames++; requestAnimationFrame(t); };
    requestAnimationFrame(t);
  });

  // walk to VERITY. The boss sits in a room at the far end of the floor, so
  // this is a position to walk to rather than a chain of doors to open.
  const bossAt = await page.evaluate(() => {
    const R = S.arena.rooms.find(r => r.kind === 'boss');
    return [Math.round(R.x + R.w / 2), Math.round(R.y + R.h / 2)];
  });
  for (let i = 0; i < 10; i++) {
    await page.evaluate(xy => sendMsg({ t: 'tp', x: xy[0], y: xy[1], hp: 99999 }), bossAt);
    await page.evaluate(() => { if (S.me && S.me.ch) sendMsg({ t: 'choose', id: S.me.ch[0].id }); });
    await wait(500);
    if (await page.evaluate(() => !!(S.snap && S.snap.boss))) break;
  }
  if (!(await page.evaluate(() => !!(S.snap && S.snap.boss)))) throw new Error('never reached VERITY');
  await wait(1200);

  await page.evaluate(() => sendMsg({ t: 'tp', bosshp: 0.25, hp: 99999 }));
  await page.mouse.move(700, 300);
  await page.mouse.down();

  const measure = async (label, skip) => {
    await page.evaluate((s) => { window.__DBG.skip = s; }, skip);
    // Keep the room full of bullets — and keep VERITY alive while doing it, or
    // the profile ends up measuring an empty room and calling it a frame rate.
    const spin = setInterval(() => page.evaluate(() => {
      sendMsg({ t: 'tp', bossstate: 'spiral', bosshp: 0.25, hp: 99999 });
    }).catch(() => {}), 300);
    await wait(700);
    const r = await page.evaluate(async () => {
      const t0 = performance.now(); const f0 = window.__frames;
      await new Promise(r2 => setTimeout(r2, 2200));
      return {
        fps: Math.round((window.__frames - f0) / ((performance.now() - t0) / 1000)),
        bullets: S.bullets.size,
        floaters: S.floaters.length, particles: S.particles.length,
        enemies: S.enemies.size,
      };
    });
    clearInterval(spin);
    console.log(`${label.padEnd(22)} fps=${String(r.fps).padStart(3)}  bullets=${String(r.bullets).padStart(3)}  floaters=${String(r.floaters).padStart(3)}  particles=${String(r.particles).padStart(3)}  enemies=${r.enemies}`);
    return r.fps;
  };

  const base = await measure('baseline', {});
  const stages = ['floor', 'walls', 'motes', 'zones', 'bullets', 'enemies', 'boss', 'players', 'particles', 'floaters', 'vignette'];
  const costs = {};
  for (const st of stages) costs[st] = await measure('without ' + st, { [st]: true });
  await measure('nothing but clear', Object.fromEntries(stages.map(s => [s, true])));

  console.log('\nbaseline fps:', base);
  console.log('biggest wins if removed:');
  Object.entries(costs).sort((a, b) => b[1] - a[1]).slice(0, 5)
    .forEach(([k, v]) => console.log(`  ${k.padEnd(12)} ${v} fps (+${v - base})`));

  await page.mouse.up();
  await browser.close();
  process.exit(0);
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
