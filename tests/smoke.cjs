const { launch, shot } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await launch((process.env.URL || 'http://localhost:5312/') + '?nohome');
  await shot(page, '01-default');
  await page.evaluate(() => window.__rigdojo && null);
  console.log('errors:', errors.join('\n') || 'none');
  await browser.close();
})();
