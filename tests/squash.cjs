// "Squash and stretch" with real input: S Z, keying one field with I, Alt+S, Shift+Z plane scaling.
const { launch, shot, vpBox } = require('./lib.cjs');
const URL = (process.env.URL || 'http://localhost:5312/');
(async () => {
  const { browser, page, errors } = await launch(URL + '?lesson=squash');
  const R = (f, a) => page.evaluate(f, a);
  const st = () => R(() => window.__rigdojo.lessonState());
  const wait = (ms = 250) => page.waitForTimeout(ms);
  const log = async (label) => console.log(label.padEnd(24), JSON.stringify(await st()));
  await wait(800);
  const b = await vpBox(page); const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const scaleZ = async () => { const r = await R(() => { const row = [...document.querySelectorAll('#props .row')].find(r => r.querySelector('label')?.textContent === 'Scale'); const f = row.querySelectorAll('.field')[2].getBoundingClientRect(); return { x: f.left + f.width / 2, y: f.top + f.height / 2 }; }); return r; };
  const keyScaleZ = async () => { const f = await scaleZ(); await page.mouse.move(f.x, f.y); await wait(100); await page.keyboard.press('i'); await wait(); };
  const sz = async (v) => { await page.mouse.move(cx + 80, cy); await page.keyboard.press('s'); await page.keyboard.press('z'); await page.keyboard.type(v); await page.keyboard.press('Enter'); await wait(); };
  await sz('0.6'); await log('squash');
  await keyScaleZ(); await log('key scale z');
  console.log('keys', await R(() => window.__rigdojo.app.objects.find(o => o.name === 'Ball').action.fcurves.map(fc => fc.prop + fc.index + ':' + fc.keys.map(k => k.f + '=' + k.v.toFixed(2)).join(',')).join('  ')));
  await page.mouse.move(cx, cy); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Alt+s'); await sz('1.2'); await keyScaleZ(); await log('frame 10');
  await page.mouse.move(cx, cy); for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight'); await page.keyboard.press('Alt+s'); await sz('1.2'); await keyScaleZ(); await log('frame 14');
  for (const f of [5, 20]) { await R((f) => window.__rigdojo.ops.setFrame(f), f); await page.mouse.move(cx, cy); await page.keyboard.press('Alt+s'); await wait(); await keyScaleZ(); }
  await log('round at top');
  // Shift+Z plane scale on frame 12 (the bonus)
  await R(() => window.__rigdojo.ops.setFrame(12)); await page.mouse.move(cx + 80, cy); await page.keyboard.press('s'); await page.keyboard.press('Shift+Z'); await page.keyboard.type('1.3'); await page.keyboard.press('Enter'); await wait();
  console.log('plane scale', await R(() => window.__rigdojo.app.objects.find(o => o.name === 'Ball').scl.map(v => v.toFixed(2)).join(',')));
  await page.mouse.move(cx, cy); await page.keyboard.press(' '); await wait(600); await shot(page, 's1-squash'); await page.keyboard.press(' '); await wait(); await log('played');
  await R(() => window.__rigdojo.ops.setFrame(12)); await wait(); await shot(page, 's2-hit');
  console.log('errors:', errors.join('\n') || 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
