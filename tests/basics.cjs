// Plays the "Find your way around" lesson with real mouse and keyboard input.
const { launch, shot, vpBox } = require('./lib.cjs');
const URL = (process.env.URL || 'http://localhost:5312/');
(async () => {
  const { browser, page, errors } = await launch(URL + '?lesson=basics');
  const st = () => page.evaluate(() => window.__rigdojo.lessonState());
  const wait = (ms = 250) => page.waitForTimeout(ms);
  const log = async (label) => console.log(label.padEnd(28), JSON.stringify(await st()));
  await wait(800);
  const b = await vpBox(page); const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  // orbit with MMB
  await page.mouse.move(cx, cy); await page.mouse.down({ button: 'middle' });
  for (let i = 0; i < 20; i++) await page.mouse.move(cx + i * 8, cy + i * 2);
  await page.mouse.up({ button: 'middle' }); await wait(); await log('orbit');
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, i < 2 ? -120 : 120); await wait(60); }
  await wait(); await log('zoom');
  await page.keyboard.down('Shift'); await page.mouse.move(cx, cy); await page.mouse.down({ button: 'middle' });
  for (let i = 0; i < 10; i++) await page.mouse.move(cx + i * 10, cy);
  await page.mouse.up({ button: 'middle' }); await page.keyboard.up('Shift'); await wait(); await log('pan');
  await page.keyboard.press('Numpad1'); await wait(400); await log('front view');
  await shot(page, 'b1-front');
  // click the cube
  let p = await page.evaluate(() => window.__rigdojo.screenOf('Cube'));
  await page.evaluate(() => { window.__rigdojo.app.selected.clear(); window.__rigdojo.app.activeId = null; });
  await page.mouse.click(p.x, p.y); await wait(); await log('select cube');
  // G move
  await page.mouse.move(p.x, p.y); await page.keyboard.press('g');
  for (let i = 0; i < 10; i++) await page.mouse.move(p.x + i * 12, p.y);
  console.log('hud during G:', await page.evaluate(() => document.getElementById('hud').textContent.slice(0, 40)));
  await page.mouse.click(p.x + 120, p.y); await wait(); await log('G');
  // G Z 2
  await page.keyboard.press('g'); await page.keyboard.press('z'); await page.keyboard.press('2');
  await shot(page, 'b2-gz2');
  await page.keyboard.press('Enter'); await wait(); await log('G Z 2');
  const loc = await page.evaluate(() => window.__rigdojo.app.objects.find(o => o.name === 'Cube').loc);
  console.log('cube loc after G Z 2', loc.map(v => v.toFixed(2)).join(','));
  // R then S
  p = await page.evaluate(() => window.__rigdojo.screenOf('Cube'));
  await page.mouse.move(p.x + 80, p.y); await page.keyboard.press('r');
  for (let i = 0; i < 10; i++) await page.mouse.move(p.x + 80, p.y - i * 8);
  await page.mouse.click(p.x + 80, p.y - 80); await wait();
  await page.keyboard.press('r'); await page.keyboard.press('z'); await page.keyboard.type('45'); await page.keyboard.press('Enter'); await wait();
  const rot = await page.evaluate(() => window.__rigdojo.app.objects.find(o => o.name === 'Cube').rot[2] * 180 / Math.PI);
  console.log('rot z after R Z 45 (after a free rotate):', rot.toFixed(1));
  await page.mouse.move(p.x + 60, p.y); await page.keyboard.press('s');
  for (let i = 0; i < 6; i++) await page.mouse.move(p.x + 60 + i * 10, p.y);
  await page.mouse.click(p.x + 120, p.y); await wait(); await log('R + S');
  await page.keyboard.press('Control+z'); await wait(); await log('undo');
  // Shift+A > Noodle
  await page.mouse.move(cx - 100, cy + 50); await page.keyboard.press('Shift+A'); await wait(300);
  await shot(page, 'b3-addmenu');
  await page.click('.popup .pi:has-text("Noodle")'); await wait(); await log('add noodle');
  // select cube & Alt+G
  p = await page.evaluate(() => window.__rigdojo.screenOf('Cube'));
  await page.mouse.click(p.x, p.y); await wait();
  await page.keyboard.press('Alt+g'); await wait(); await log('Alt+G');
  await shot(page, 'b4-done');
  console.log('errors:', errors.join('\n') || 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
