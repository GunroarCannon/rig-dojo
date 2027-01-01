// Screenshots of the home window, tips, and a phone-sized layout.
const { launch, shot } = require('./lib.cjs');
const URL = (process.env.URL || 'http://localhost:5312/');
(async () => {
  let { browser, page, errors } = await launch(URL);
  await page.waitForTimeout(600); await shot(page, 'h1-home');
  await page.keyboard.press('Escape'); await page.click('#btn-tips'); await page.waitForTimeout(300); await shot(page, 'h2-tips');
  await page.fill('.tips-search', 'weight'); await page.waitForTimeout(200); await shot(page, 'h3-tips-search');
  console.log('errors:', errors.join('\n') || 'none'); await browser.close();
  ({ browser, page, errors } = await launch(URL + '?lesson=skin', { w: 390, h: 800 }));
  await page.waitForTimeout(900); await shot(page, 'h4-phone');
  console.log('phone errors:', errors.join('\n') || 'none'); await browser.close();
})();
