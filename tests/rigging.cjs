// "Skin it" and "Weight painting" lessons with real input.
const { launch, shot, vpBox } = require('./lib.cjs');
const URL = (process.env.URL || 'http://localhost:5312/');
(async () => {
  const { browser, page, errors } = await launch(URL + '?lesson=skin');
  const R = (f, a) => page.evaluate(f, a);
  const st = () => R(() => window.__rigdojo.lessonState());
  const wait = (ms = 250) => page.waitForTimeout(ms);
  const log = async (label) => console.log(label.padEnd(24), JSON.stringify(await st()));
  await wait(800);
  const b = await vpBox(page); const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  let p = await R(() => window.__rigdojo.screenOf('Noodle'));
  // click the noodle body away from the bone line
  await page.mouse.click(p.x + 18, p.y + 40); await wait(); await log('click noodle');
  p = await R(() => window.__rigdojo.screenOf('Armature', 'Bone.001', 0.5));
  await page.keyboard.down('Shift'); await page.mouse.click(p.x, p.y); await page.keyboard.up('Shift'); await wait(); await log('shift-click bone');
  await page.mouse.move(cx, cy); await page.keyboard.press('Control+p'); await wait(200);
  await shot(page, 'd1-parentmenu');
  await page.click('.popup .pi:has-text("With Automatic Weights")'); await wait(); await log('ctrl+p auto');
  await page.keyboard.press('Control+Tab'); await wait(); await log('pose mode');
  const bend = async (name, dy) => {
    const q = await R((n) => window.__rigdojo.screenOf('Armature', n, 0.5), name);
    await page.mouse.click(q.x, q.y); await wait(100);
    await page.mouse.move(q.x + 60, q.y); await page.keyboard.press('r');
    for (let i = 0; i < 8; i++) await page.mouse.move(q.x + 60, q.y + i * dy);
    await page.mouse.click(q.x + 60, q.y + 8 * dy); await wait(150);
  };
  await bend('Bone.003', 7); await log('bend top');
  await bend('Bone.002', -7); await bend('Bone.001', 7); await log('bend 3');
  await shot(page, 'd2-bent');
  await page.mouse.move(cx, cy); await page.keyboard.press('a'); await page.keyboard.press('Alt+r'); await wait(); await log('alt+r');
  // ---- weights lesson
  await R(() => window.__rigdojo.startLesson('weights')); await wait(900); await log('weights start');
  await shot(page, 'd3-broken');
  await page.mouse.move(cx, cy); await page.keyboard.press('Control+Tab'); await wait(); await log('weight mode');
  p = await R(() => window.__rigdojo.screenOf('Armature', 'Head', 0.6));
  await page.keyboard.down('Control'); await page.mouse.click(p.x, p.y); await page.keyboard.up('Control'); await wait(); await log('ctrl-click head');
  await shot(page, 'd4-heatmap');
  // paint over each eye: find where the eye vertices are on screen right now
  const eyes = await R(() => window.__rigdojo.app._lessonData.eyes);
  const pts = await R((e) => window.__rigdojo.vertsScreen('Noodle', e), eyes);
  const left = pts.filter((q, i) => i % 1 === 0);
  const cxs = [...pts].sort((a, b) => a.x - b.x);
  const groups = [cxs.slice(0, cxs.length >> 1), cxs.slice(cxs.length >> 1)];
  for (const g of groups) {
    const mx = g.reduce((s, q) => s + q.x, 0) / g.length, my = g.reduce((s, q) => s + q.y, 0) / g.length;
    for (let pass = 0; pass < 3; pass++) {
      await page.mouse.move(mx - 25, my - 15); await page.mouse.down();
      for (let i = 0; i <= 12; i++) await page.mouse.move(mx - 25 + i * 4, my - 15 + (i % 4) * 10);
      await page.mouse.up(); await wait(80);
    }
  }
  console.log('eye avg Head weight:', (await R((e) => window.__rigdojo.groupAvg('Noodle', 'Head', e), eyes)).toFixed(3));
  await log('painted');
  const avg = await R(() => { const d = window.__rigdojo; return null; });
  await shot(page, 'd5-painted');
  await page.mouse.move(cx, cy); await page.keyboard.press('f'); await page.mouse.move(cx + 40, cy); await page.mouse.click(cx + 40, cy); await wait(); await log('F resize');
  await page.click('[data-tool="blur"]'); await wait();
  const h2 = await R(() => window.__rigdojo.screenOf('Armature', 'Head', 0.1));
  await page.mouse.move(h2.x - 30, h2.y); await page.mouse.down(); for (let i = 0; i < 15; i++) await page.mouse.move(h2.x - 30 + i * 4, h2.y); await page.mouse.up(); await wait(); await log('blur');
  await page.mouse.move(cx, cy); await page.keyboard.press('r'); for (let i = 0; i < 6; i++) await page.mouse.move(cx, cy + i * 10); await page.mouse.click(cx, cy + 60); await wait(); await log('R test');
  await shot(page, 'd6-fixed');
  console.log('errors:', errors.join('\n') || 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
