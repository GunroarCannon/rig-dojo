// "Your first bones" with real input.
const { launch, shot, vpBox } = require('./lib.cjs');
const URL = (process.env.URL || 'http://localhost:5312/');
(async () => {
  const { browser, page, errors } = await launch(URL + '?lesson=bones');
  const st = () => page.evaluate(() => window.__rigdojo.lessonState());
  const wait = (ms = 250) => page.waitForTimeout(ms);
  const log = async (label) => console.log(label.padEnd(24), JSON.stringify(await st()));
  await wait(800);
  const b = await vpBox(page); const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  await page.mouse.move(cx, cy); await page.keyboard.press('Shift+A'); await wait(200);
  await page.click('.popup .pi:has-text("Armature")'); await wait(); await log('add armature');
  await page.click('#btn-infront'); await wait(); await log('in front');
  await page.mouse.move(cx, cy); await page.keyboard.press('Tab'); await wait(); await log('tab');
  let t = await page.evaluate(() => window.__rigdojo.screenOf('Armature', 'Bone', 1));
  await page.mouse.click(t.x, t.y); await wait(); await log('click tail');
  await shot(page, 'c1-tail');
  for (let n = 0; n < 3; n++) {
    t = await page.evaluate(() => { const a = window.__rigdojo.app.objects.find(o => o.type === 'armature'); const last = a.bones.at(-1); return window.__rigdojo.screenOf('Armature', last.name, 1); });
    await page.mouse.move(t.x, t.y); await page.keyboard.press('e'); await page.keyboard.press('z');
    for (let i = 0; i < 8; i++) await page.mouse.move(t.x, t.y - i * 8);
    await page.mouse.click(t.x, t.y - 64); await wait(); await log('extrude ' + (n + 1));
  }
  await shot(page, 'c2-chain');
  const top = await page.evaluate(() => { const a = window.__rigdojo.app.objects.find(o => o.type === 'armature'); return [a.bones.at(-1).name, a.bones.map(b => b.name + ':' + b.parent + ':' + b.connected + ':' + b.tail.map(v => v.toFixed(2)))]; });
  console.log('bones', JSON.stringify(top[1]));
  t = await page.evaluate((n) => window.__rigdojo.screenOf('Armature', n, 0.4), top[0]);
  await page.mouse.click(t.x, t.y); await wait();
  await page.keyboard.press('F2'); await wait(200);
  await page.keyboard.press('Control+a'); await page.keyboard.type('Head'); await page.keyboard.press('Enter'); await wait(); await log('rename');
  await page.mouse.move(cx, cy); await page.keyboard.press('Tab'); await wait(); await log('tab out');
  await shot(page, 'c3-done');
  console.log('errors:', errors.join('\n') || 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
