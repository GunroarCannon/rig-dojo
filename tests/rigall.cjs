// "Challenge: rig Noodle from scratch" with real input, start to finish.
const { launch, shot, vpBox } = require('./lib.cjs');
const URL = (process.env.URL || 'http://localhost:5312/');
(async () => {
  const { browser, page, errors } = await launch(URL + '?lesson=rigall');
  const R = (f, a) => page.evaluate(f, a);
  const st = () => R(() => window.__rigdojo.lessonState());
  const wait = (ms = 250) => page.waitForTimeout(ms);
  const log = async (label) => console.log(label.padEnd(24), JSON.stringify(await st()));
  await wait(800);
  const b = await vpBox(page); const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  await page.mouse.move(cx, cy); await page.keyboard.press('Shift+A'); await wait(200);
  await page.click('.popup .pi:has-text("Armature")'); await wait();
  await page.click('#btn-infront'); await wait();
  await page.mouse.move(cx, cy); await page.keyboard.press('Tab'); await wait();
  let t = await R(() => window.__rigdojo.screenOf('Armature', 'Bone', 1));
  await page.mouse.click(t.x, t.y); await wait();
  for (let n = 0; n < 2; n++) {
    t = await R(() => { const a = window.__rigdojo.app.objects.find(o => o.type === 'armature'); return window.__rigdojo.screenOf('Armature', a.bones.at(-1).name, 1); });
    await page.mouse.move(t.x, t.y); await page.keyboard.press('e'); await page.keyboard.press('z');
    for (let i = 0; i < 8; i++) await page.mouse.move(t.x, t.y - i * 6);
    await page.mouse.click(t.x, t.y - 48); await wait();
  }
  await log('3 bones');
  await page.mouse.move(cx, cy); await page.keyboard.press('Tab'); await wait();
  let p = await R(() => window.__rigdojo.screenOf('Noodle'));
  await page.mouse.click(p.x + 18, p.y + 40); await wait();
  console.log('picked', await R(() => window.__rigdojo.app.objects.find(o => o.id === window.__rigdojo.app.activeId)?.name));
  p = await R(() => window.__rigdojo.screenOf('Armature', 'Bone.001', 0.5));
  await page.keyboard.down('Shift'); await page.mouse.click(p.x, p.y); await page.keyboard.up('Shift'); await wait();
  await page.mouse.move(cx, cy); await page.keyboard.press('Control+p'); await wait(200);
  await page.click('.popup .pi:has-text("With Automatic Weights")'); await wait(); await log('bound');
  await page.keyboard.press('Control+Tab'); await wait();
  await page.mouse.move(cx, cy); await page.keyboard.press('a'); await page.keyboard.press('i'); await wait();
  await page.keyboard.press('Control+c'); await wait();
  for (let i = 0; i < 23; i++) await page.keyboard.press('ArrowRight');
  const q = await R(() => window.__rigdojo.screenOf('Armature', 'Bone.002', 0.5));
  await page.mouse.click(q.x, q.y); await page.mouse.move(q.x + 60, q.y); await page.keyboard.press('r'); await page.keyboard.type('35'); await page.keyboard.press('Enter');
  await page.keyboard.press('i'); await wait();
  await page.keyboard.press('Shift+ArrowRight'); await wait();
  await page.mouse.move(cx, cy); await page.keyboard.press('a'); await page.keyboard.press('Control+v'); await page.keyboard.press('i'); await wait(); await log('3 keys, loop');
  console.log('frames', await R(() => { const a = window.__rigdojo.app.objects.find(o => o.type === 'armature'); return [...new Set(a.action.fcurves.flatMap(fc => fc.keys.map(k => k.f)))]; }));
  await page.keyboard.press('Shift+ArrowLeft'); await page.keyboard.press(' '); await wait(900); await shot(page, 'r1-dance'); await page.keyboard.press(' '); await wait(); await log('played');
  console.log('errors:', errors.join('\n') || 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
