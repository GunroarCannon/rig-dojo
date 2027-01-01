// Makes the README screenshots in docs/shots.
const { launch } = require('./lib.cjs');
const URL = (process.env.URL || 'http://localhost:5312/');
const out = require('path').join(__dirname, '..', 'docs', 'shots');
(async () => {
  const { browser, page, errors } = await launch(URL + '?nohome', { w: 1440, h: 860 });
  const R = (f, a) => page.evaluate(f, a); const wait = (ms = 300) => page.waitForTimeout(ms);
  const snap = async (n) => { await R(() => document.querySelectorAll('.confetti,.toast').forEach(e => e.remove())); await wait(150); await page.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 82 }); };
  const doAll = async (id, n) => { await R((id) => window.__rigdojo.startLesson(id), id); await page.waitForFunction((id) => window.__rigdojo.lessonState()?.id === id, id, { timeout: 60000 }); await wait(700); for (let i = 0; i < n; i++) { const b = await page.$('.step.cur button:has-text("Do it for me")'); if (!b) break; await b.click(); await wait(450); } };
  // home
  await page.reload(); await page.waitForFunction(() => !!window.__rigdojo); await wait(500); await snap('home'); await page.keyboard.press('Escape');
  // skin: bent noodle
  await doAll('skin', 6); await snap('skin');
  // weights heat map, mid-lesson
  await doAll('weights', 2); await snap('weights');
  // bounce graph
  await doAll('bounce', 8); await R(() => window.__rigdojo.ops.setFrame(7)); await wait(); await snap('bounce');
  // Lofi mocap
  await R(() => window.__rigdojo.startLesson('timing')); await page.waitForFunction(() => window.__rigdojo.lessonState()?.id === 'timing', null, { timeout: 60000 }); await wait(500);
  await page.click('.step.cur button:has-text("Do it for me")'); await page.waitForFunction(() => window.__rigdojo.app.flags['clip-loaded'], null, { timeout: 60000 }); await R(() => window.__rigdojo.ops.setFrame(20)); await wait(500); await snap('mocap');
  // IK
  await doAll('ik', 6); await R(() => window.__rigdojo.ops.setFrame(12)); await wait(); await snap('ik');
  // buddy
  await doAll('mirror', 8); await snap('mirror');
  // sculpt: draw a little face
  await R(() => window.__rigdojo.startLesson('sculpt')); await wait(900);
  const c = await R(() => { const r = document.getElementById('vp-canvas').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const stroke = async (pts, mods = []) => { for (const m of mods) await page.keyboard.down(m); await page.mouse.move(c.x + pts[0][0], c.y + pts[0][1]); await page.mouse.down(); for (let i = 1; i < pts.length; i++) for (let t = 1; t <= 6; t++) await page.mouse.move(c.x + pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t / 6, c.y + pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t / 6); await page.mouse.up(); for (const m of mods) await page.keyboard.up(m); await wait(80); };
  await stroke([[-110, -95], [-40, -110], [0, -100]]); await stroke([[-110, -90], [-40, -105], [0, -95]]);
  for (let k = 0; k < 3; k++) await stroke([[-62, -55], [-50, -50], [-60, -45]], ['Control']);
  await page.keyboard.press('g'); await stroke([[0, -10], [0, 0], [0, 8]]);
  await page.keyboard.press('i'); await stroke([[-90, 20], [-80, 30]]);
  await page.keyboard.press('Shift+C'); await stroke([[-55, 75], [-20, 88], [0, 90]]);
  await page.mouse.move(c.x, c.y); await page.mouse.down({ button: 'middle' }); for (let i = 0; i < 12; i++) await page.mouse.move(c.x - i * 6, c.y + i); await page.mouse.up({ button: 'middle' });
  await wait(300); await snap('sculpt');
  // tips
  await page.click('#btn-tips'); await wait(300); await snap('tips'); await page.keyboard.press('Escape');
  console.log('errors:', errors.join('\n') || 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
