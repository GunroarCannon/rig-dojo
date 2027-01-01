// IK lesson, sculpt lesson, challenge and export, with real input where it counts.
const { launch, shot, vpBox } = require('./lib.cjs');
const URL = (process.env.URL || 'http://localhost:5312/');
(async () => {
  const { browser, page, errors } = await launch(URL + '?lesson=ik');
  const R = (f, a) => page.evaluate(f, a);
  const st = () => R(() => window.__rigdojo.lessonState());
  const wait = (ms = 250) => page.waitForTimeout(ms);
  const log = async (label) => console.log(label.padEnd(24), JSON.stringify(await st()));
  await page.waitForFunction(() => window.__rigdojo.lessonState()?.id === 'ik', null, { timeout: 60000 }); await wait(800);
  const b = await vpBox(page); const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  let p = await R(() => window.__rigdojo.screenOf('LofiRig', 'LeftLeg', 0.5));
  await page.mouse.click(p.x, p.y); await wait(); await log('click shin');
  await page.mouse.move(cx, cy); await page.keyboard.press('Shift+I'); await wait(); await log('shift+I');
  await page.keyboard.press('Control+Tab'); await wait();
  p = await R(() => window.__rigdojo.screenOf('LeftLeg_IK'));
  await page.mouse.click(p.x, p.y); await wait();
  console.log('active:', await R(() => window.__rigdojo.app.objects.find(o => o.id === window.__rigdojo.app.activeId)?.name));
  await page.mouse.move(p.x, p.y); await page.keyboard.press('g');
  for (let i = 0; i < 10; i++) await page.mouse.move(p.x - i * 3, p.y - i * 9);
  await page.mouse.click(p.x - 30, p.y - 90); await wait(); await log('move target');
  await shot(page, 'f1-ik');
  // pole
  await page.mouse.move(cx, cy); await page.keyboard.press('Shift+A'); await page.click('.popup .pi:has-text("Empty: Plain Axes")'); await wait();
  await page.keyboard.press('g'); await page.keyboard.press('y'); await page.keyboard.type('-0.8'); await page.keyboard.press('Enter');
  await page.keyboard.press('g'); await page.keyboard.press('z'); await page.keyboard.type('0.45'); await page.keyboard.press('Enter');
  await page.keyboard.press('g'); await page.keyboard.press('x'); await page.keyboard.type('0.15'); await page.keyboard.press('Enter'); await wait(); await log('add pole empty');
  // select rig in outliner, pose mode, click shin, constraints tab, set pole
  await page.click('.ol-row[data-obj="LofiRig"]'); await wait();
  await page.keyboard.press('Control+Tab'); await wait();
  p = await R(() => window.__rigdojo.screenOf('LofiRig', 'LeftLeg', 0.5)); await page.mouse.click(p.x, p.y); await wait();
  await page.click('[data-tab="constraints"]'); await wait();
  const sels = await page.$$('#props select');
  // second select in the IK panel is Pole Target
  const poleId = await R(() => window.__rigdojo.app.objects.find(o => o.name === 'Empty').id);
  await sels[1].selectOption(poleId); await wait(); await log('pole set');
  await shot(page, 'f2-pole');
  await page.keyboard.press('Control+Tab'); await wait();
  p = await R(() => window.__rigdojo.screenOf('LeftLeg_IK')); await page.mouse.click(p.x, p.y); await wait();
  await page.keyboard.press('i'); await wait();
  for (let i = 0; i < 11; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('g'); await page.keyboard.press('z'); await page.keyboard.type('0.3'); await page.keyboard.press('Enter'); await page.keyboard.press('i'); await wait(); await log('keyed target');
  await page.keyboard.press(' '); await wait(700); await page.keyboard.press(' '); await wait(); await log('played');
  // ---- sculpt
  await R(() => window.__rigdojo.startLesson('sculpt')); await wait(900); await log('sculpt start');
  const stroke = async (x0, y0, x1, y1, mods = []) => { for (const m of mods) await page.keyboard.down(m); await page.mouse.move(x0, y0); await page.mouse.down(); for (let i = 0; i <= 16; i++) await page.mouse.move(x0 + (x1 - x0) * i / 16, y0 + (y1 - y0) * i / 16); await page.mouse.up(); for (const m of mods) await page.keyboard.up(m); await wait(100); };
  await stroke(cx - 80, cy - 70, cx + 80, cy - 70); await stroke(cx - 80, cy - 60, cx + 80, cy - 60); await log('draw x2');
  await stroke(cx - 50, cy - 30, cx - 40, cy - 20, ['Control']); await log('ctrl carve');
  await stroke(cx - 60, cy + 40, cx + 60, cy + 40, ['Shift']); await log('shift smooth');
  await page.keyboard.press('g'); await stroke(cx, cy, cx + 2, cy + 40); await log('grab');
  await page.keyboard.press('f'); await page.mouse.move(cx + 30, cy); await page.mouse.click(cx + 30, cy);
  await page.keyboard.press('i'); await stroke(cx - 70, cy + 10, cx - 60, cy + 20); await log('inflate');
  await page.keyboard.press('Shift+C'); await stroke(cx - 40, cy + 70, cx + 40, cy + 70); await log('crease');
  await page.mouse.move(cx, cy); await page.mouse.down({ button: 'middle' }); for (let i = 0; i < 40; i++) await page.mouse.move(cx + i * 10, cy); await page.mouse.up({ button: 'middle' }); await wait(); await log('orbit');
  await shot(page, 'f3-sculpt');
  // ---- export lesson
  await R(() => window.__rigdojo.startLesson('export')); await wait(900);
  const dl = page.waitForEvent('download', { timeout: 30000 });
  await page.click('.menu-btn:has-text("File")'); await page.click('.popup .pi:has-text("Export glTF")');
  const d = await dl; const path = '/tmp/shots/rig-dojo.glb'; await d.saveAs(path); await wait(); await log('exported');
  console.log('glb size', require('fs').statSync(path).size);
  console.log('errors:', errors.join('\n') || 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
