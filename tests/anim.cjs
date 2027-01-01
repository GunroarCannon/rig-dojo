// "Bouncing ball" with real input, then the Lofi posing lesson.
const { launch, shot, vpBox } = require('./lib.cjs');
const URL = (process.env.URL || 'http://localhost:5312/');
(async () => {
  const { browser, page, errors } = await launch(URL + '?lesson=bounce');
  const R = (f, a) => page.evaluate(f, a);
  const st = () => R(() => window.__rigdojo.lessonState());
  const wait = (ms = 250) => page.waitForTimeout(ms);
  const log = async (label) => console.log(label.padEnd(24), JSON.stringify(await st()));
  await wait(800);
  const b = await vpBox(page); const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  await page.mouse.move(cx, cy);
  await page.keyboard.press('i'); await wait(); await log('key f1');
  for (let i = 0; i < 11; i++) await page.keyboard.press('ArrowRight');
  await wait(); await log('frame 12');
  await page.keyboard.press('g'); await page.keyboard.press('z'); await page.keyboard.press('-'); await page.keyboard.type('2.5'); await page.keyboard.press('Enter');
  await page.keyboard.press('i'); await wait(); await log('key f12');
  await page.keyboard.press('Shift+ArrowRight'); await wait(100);
  console.log('frame now', await R(() => window.__rigdojo.app.frame));
  await page.keyboard.press('g'); await page.keyboard.press('z'); await page.keyboard.type('2.5'); await page.keyboard.press('Enter');
  await page.keyboard.press('i'); await wait(); await log('key f24');
  await page.keyboard.press(' '); await wait(700); await page.keyboard.press(' '); await wait(); await log('played');
  await shot(page, 'e1-timeline');
  await page.selectOption('#editor-type', 'graph'); await wait(); await log('graph');
  await shot(page, 'e2-graph');
  // click the first key point in the graph editor
  const kp = async (f) => R((f) => { const d = window.__rigdojo; const o = d.app.objects.find(x => x.name === 'Ball'); const fc = o.action.fcurves.find(c => c.prop === 'loc' && c.index === 2); return fc.keys.find(k => Math.abs(k.f - f) < .5); }, f);
  // convert key to editor canvas position using the view: click then press T via menu
  const clickKey = async (f) => {
    const pos = await R((f) => { const cv = document.getElementById('ed-canvas'); const r = cv.getBoundingClientRect(); return { r: { x: r.left, y: r.top, w: r.width, h: r.height } }; }, f);
    // binary search: scan the canvas row by row is overkill; use the editor's own mapping exposed below
    return pos;
  };
  const keyPos = async (f) => R((f) => window.__rigdojo.edKeyPos('Ball', 'loc', 2, f), f);
  let kpos = await keyPos(1);
  await page.mouse.click(kpos.x, kpos.y); await wait();
  await page.mouse.move(kpos.x + 40, kpos.y + 10); await page.keyboard.press('t'); await wait(200);
  await page.click('.popup .pi:has-text("Quad")'); await wait(); await log('quad f1');
  kpos = await keyPos(12);
  await page.mouse.click(kpos.x, kpos.y); await wait();
  await page.mouse.move(kpos.x + 40, kpos.y - 20); await page.keyboard.press('t'); await wait(200);
  await page.click('.popup .pi:has-text("Quad")'); await wait();
  await page.mouse.move(kpos.x + 40, kpos.y - 20); await page.keyboard.press('Control+e'); await wait(200);
  await page.click('.popup .pi:has-text("Ease Out")'); await wait(); await log('ease out f12');
  await shot(page, 'e3-graph-bounce');
  await page.mouse.move(cx, cy); await page.keyboard.press(' '); await wait(500); await page.keyboard.press(' '); await wait(); await log('played again');
  // ---- Lofi
  await R(() => window.__rigdojo.startLesson('pose'));
  await page.waitForFunction(() => window.__rigdojo.lessonState()?.id === 'pose', null, { timeout: 60000 }); await wait(800); await log('pose start');
  await shot(page, 'e4-lofi');
  await page.mouse.move(cx, cy); await page.keyboard.press('Control+Tab'); await wait(); await log('pose mode');
  let p = await R(() => window.__rigdojo.screenOf('LofiRig', 'LeftArm', 0.5));
  await page.mouse.click(p.x, p.y); await wait(); await log('click LeftArm');
  console.log('active bone', await R(() => window.__rigdojo.app.objects.find(o => o.name === 'LofiRig').activeBone));
  await page.mouse.move(p.x + 80, p.y + 30); await page.keyboard.press('r'); await page.keyboard.press('y'); await page.keyboard.type('70'); await page.keyboard.press('Enter'); await wait(); await log('rotate arm');
  await shot(page, 'e5-lofi-arm');
  await page.keyboard.press('i'); await wait(); await log('key');
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight');
  p = await R(() => window.__rigdojo.screenOf('LofiRig', 'LeftForeArm', 0.5));
  await page.mouse.click(p.x, p.y); await page.keyboard.down('Shift'); const q = await R(() => window.__rigdojo.screenOf('LofiRig', 'LeftArm', 0.5)); await page.mouse.click(q.x, q.y); await page.keyboard.up('Shift');
  // make foreArm active again: keep both selected
  await page.mouse.move(p.x + 50, p.y); await page.keyboard.press('r'); for (let i = 0; i < 6; i++) await page.mouse.move(p.x + 50, p.y + i * 10); await page.mouse.click(p.x + 50, p.y + 60);
  await page.keyboard.press('i'); await wait(); await log('key f10');
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
  await page.mouse.move(p.x + 50, p.y); await page.keyboard.press('r'); for (let i = 0; i < 6; i++) await page.mouse.move(p.x + 50, p.y - i * 12); await page.mouse.click(p.x + 50, p.y - 72);
  await page.keyboard.press('i'); await wait(); await log('key f20');
  await R(() => { window.__rigdojo.app.frameEnd = 20; });
  await page.mouse.move(cx, cy); await page.keyboard.press(' '); await wait(900); await shot(page, 'e6-wave'); await page.keyboard.press(' '); await wait(); await log('played');
  await page.mouse.move(cx, cy); await page.keyboard.press('Control+c'); await page.keyboard.press('Control+Shift+V'); await wait(); await log('paste flipped');
  await shot(page, 'e7-flipped');
  console.log('errors:', errors.join('\n') || 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
