// "Arms and mirroring" and "Mocap and timing" with real input.
const { launch, shot, vpBox } = require('./lib.cjs');
const URL = (process.env.URL || 'http://localhost:5312/');
(async () => {
  const { browser, page, errors } = await launch(URL + '?lesson=mirror');
  const R = (f, a) => page.evaluate(f, a);
  const st = () => R(() => window.__rigdojo.lessonState());
  const wait = (ms = 250) => page.waitForTimeout(ms);
  const log = async (label) => console.log(label.padEnd(24), JSON.stringify(await st()));
  await wait(800);
  const b = await vpBox(page); const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  await page.mouse.move(cx, cy); await page.keyboard.press('Tab'); await wait(); await log('tab');
  let p = await R(() => window.__rigdojo.screenOf('BuddyRig', 'Chest', 1));
  await page.mouse.click(p.x, p.y); await wait(); await log('click shoulder joint');
  const ext = async (dx) => {
    const t = await R(() => { const a = window.__rigdojo.app.objects.find(o => o.name === 'BuddyRig'); const last = a.bones.find(b => b.name === a.activeBone); return window.__rigdojo.screenOf('BuddyRig', last.name, 1); });
    await page.mouse.move(t.x, t.y); await page.keyboard.press('e'); await page.keyboard.press('x');
    for (let i = 0; i <= 8; i++) await page.mouse.move(t.x + dx * i / 8, t.y);
    await page.mouse.click(t.x + dx, t.y); await wait();
  };
  const px = await R(() => { const a = window.__rigdojo.worldToPage(0, 0, 1.3), b = window.__rigdojo.worldToPage(0.4, 0, 1.3); return b.x - a.x; });
  await ext(px); await log('extrude upper arm');
  await ext(px * 1.2); await log('extrude forearm');
  const names = await R(() => window.__rigdojo.app.objects.find(o => o.name === 'BuddyRig').bones.filter(b => b.tail[0] > 0.3).map(b => b.name));
  for (const [n, nn] of [[names[0], 'UpperArm.L'], [names[1], 'Forearm.L']]) {
    const q = await R((n) => window.__rigdojo.screenOf('BuddyRig', n, 0.5), n);
    await page.mouse.click(q.x, q.y); await wait(100); await page.keyboard.press('F2'); await wait(150);
    await page.keyboard.press('Control+a'); await page.keyboard.type(nn); await page.keyboard.press('Enter'); await wait();
  }
  await log('renamed');
  let q = await R(() => window.__rigdojo.screenOf('BuddyRig', 'UpperArm.L', 0.5)); await page.mouse.click(q.x, q.y);
  q = await R(() => window.__rigdojo.screenOf('BuddyRig', 'Forearm.L', 0.5)); await page.keyboard.down('Shift'); await page.mouse.click(q.x, q.y); await page.keyboard.up('Shift'); await wait();
  await page.click('#vp-header .menu-btn:has-text("Armature")'); await page.click('.popup .pi:has-text("Symmetrize")'); await wait(); await log('symmetrize');
  console.log(await R(() => window.__rigdojo.app.objects.find(o => o.name === 'BuddyRig').bones.map(b => `${b.name}<${b.parent}`).join(' ')));
  await page.mouse.move(cx, cy); await page.keyboard.press('Tab'); await wait();
  p = await R(() => window.__rigdojo.worldToPage(0.22, -0.3, 0.85)); await page.mouse.click(p.x, p.y); await wait();
  console.log('selected', await R(() => window.__rigdojo.app.objects.find(o => o.id === window.__rigdojo.app.activeId)?.name));
  q = await R(() => window.__rigdojo.screenOf('BuddyRig', 'Spine', 0.5)); await page.keyboard.down('Shift'); await page.mouse.click(q.x, q.y); await page.keyboard.up('Shift'); await wait();
  await page.mouse.move(cx, cy); await page.keyboard.press('Control+p'); await page.click('.popup .pi:has-text("With Automatic Weights")'); await wait(); await log('parent auto');
  await page.keyboard.press('Control+Tab'); await wait();
  for (const [n, s] of [['UpperArm.L', -1], ['UpperArm.R', 1]]) { q = await R((n) => window.__rigdojo.screenOf('BuddyRig', n, 0.5), n); await page.mouse.click(q.x, q.y); await page.mouse.move(q.x, q.y - 60); await page.keyboard.press('r'); await page.keyboard.type(String(40 * s)); await page.keyboard.press('Enter'); await wait(); }
  await log('posed both');
  console.log(await R(() => { const d = window.__rigdojo; const o = d.app.objects.find(o => o.name === 'Buddy'); const m = d.app.meshes.get(o.mesh); const P = m.geom.attributes.position; let vi = -1; for (let i = 0; i < P.count; i++) if (P.getX(i) > 0.9 && Math.abs(P.getZ(i) - 1.3) < 0.05) { vi = i; break; } const n = d.vp.nodes.get(o.id); return [[...m.groups].map(([k, g]) => k + ':' + g[vi].toFixed(2)).join(' '), Array.from(m.geom.attributes.skinIndex.array.slice(vi * 4, vi * 4 + 4)), n.skinned, n.mesh.skeleton?.bones.map(b => b.name).join(','), o.armMod]; }));
  await shot(page, 'i1-buddy'); await wait(1000); await shot(page, 'i1b-buddy'); console.log('node check', await R(() => { const d = window.__rigdojo; const o = d.app.objects.find(o => o.name === 'Buddy'); const a = d.app.objects.find(o => o.name === 'BuddyRig'); const n = d.vp.nodes.get(o.id), an = d.vp.nodes.get(a.id); return [n.mesh.skeleton === an.skeleton, n.boundTo === an.skeleton]; }));
  // ---- timing
  await R(() => window.__rigdojo.startLesson('timing'));
  await page.waitForFunction(() => window.__rigdojo.lessonState()?.id === 'timing', null, { timeout: 60000 }); await wait(600);
  await page.click('[data-tab="data"]'); await wait(); await page.selectOption('#clip-select', 'win~aj-victory-idle'); await page.click('#btn-load-action');
  await page.waitForFunction(() => window.__rigdojo.app.flags['clip-loaded'], null, { timeout: 60000 }); await wait(); await log('clip loaded');
  console.log('frame range', await R(() => [window.__rigdojo.app.frameStart, window.__rigdojo.app.frameEnd]));
  await page.mouse.move(cx, cy); await page.keyboard.press(' '); await wait(1200); await shot(page, 'i2-dance'); await page.keyboard.press(' '); await wait(); await log('played');
  await page.keyboard.press('Shift+ArrowLeft');
  const ed = await R(() => { const r = document.getElementById('ed-canvas').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  await page.mouse.move(ed.x + ed.w * 0.6, ed.y + ed.h * 0.6); await page.keyboard.press('a'); await wait(); await log('select all keys');
  await page.keyboard.press('s');
  for (let i = 0; i < 10; i++) await page.mouse.move(ed.x + ed.w * (0.6 - i * 0.03), ed.y + ed.h * 0.6);
  await page.mouse.click(ed.x + ed.w * 0.3, ed.y + ed.h * 0.6); await wait(); await log('scaled');
  console.log('scale', await R(() => window.__rigdojo.app.counters.keyScale));
  const last = await R(() => Math.max(...window.__rigdojo.app.objects.find(o => o.name === 'LofiRig').action.fcurves.flatMap(fc => fc.keys.map(k => k.f))));
  await R((l) => { window.__rigdojo.app.frameEnd = l; }, last);
  await page.mouse.move(cx, cy); await page.keyboard.press(' '); await wait(600); await page.keyboard.press(' '); await wait(); await log('played fast');
  await shot(page, 'i3-timing');
  console.log('errors:', errors.join('\n') || 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
