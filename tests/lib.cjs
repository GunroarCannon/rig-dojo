// Headless Chromium helpers for testing Rig Dojo. Needs a Chromium binary: set CHROME=/path (default /tmp/chromium).
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright');
exports.launch = async (url, { w = 1400, h = 860 } = {}) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/tmp/chromium', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--in-process-gpu'] });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
  page.on('pageerror', e => errors.push('[pageerror] ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
  await page.goto(url);
  await page.waitForFunction(() => !!window.__rigdojo, null, { timeout: 60000 });
  await page.waitForTimeout(500);
  return { browser, page, errors };
};
exports.shot = async (page, name) => { const p = path.join(process.env.SHOTS || '/tmp/shots', name + '.png'); await page.screenshot({ path: p }); return p; };
/** canvas-relative mouse helpers */
exports.vpBox = async (page) => page.evaluate(() => { const r = document.getElementById('vp-canvas').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
