// Read-only production smoke checks. Never place an order or alter customer data.
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const base = (process.env.SITE_URL || 'https://firmashop.com.ua').replace(/\/$/, '');
const failures = [];
const results = [];
fs.mkdirSync('test-results', { recursive: true });
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [1365, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 850 }, deviceScaleFactor: 1 });
      const page = await context.newPage();
      const assetFailures = [];
      page.on('response', r => {
        if (/\.(?:css|js)(?:\?|$)/i.test(r.url()) && r.status() >= 400) assetFailures.push(`${r.status()} ${r.url()}`);
      });
      async function check(name, path, verify) {
        try {
          const navigationStarted = Date.now();
          const response = await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 35000 });
          assert(response, 'No navigation response');
          const elapsedMs = Date.now() - navigationStarted;
          const responseHeaders = response.headers();
          if (path === '/catalog') {
            // Safe metadata for both successful responses and intermittent failures.
            console.log('CATALOG_RESPONSE ' + JSON.stringify({
              width, status: response.status(), elapsedMs,
              cache: responseHeaders['x-page-cache'] || 'absent',
              cfRay: responseHeaders['cf-ray'] || 'absent',
              retryAfter: responseHeaders['retry-after'] || 'absent',
              date: responseHeaders['date'] || 'absent',
            }));
          }
          // Record safe Cloudflare response metadata so intermittent 503s can be
          // correlated with Workers Observability without logging cookies or URLs.
          assert.equal(response.status(), 200, `HTTP ${response.status()} at ${path}; x-page-cache=${responseHeaders['x-page-cache'] || 'absent'}; cf-ray=${responseHeaders['cf-ray'] || 'absent'}; retry-after=${responseHeaders['retry-after'] || 'absent'}; date=${responseHeaders['date'] || 'absent'}`);
          await page.locator('body').waitFor({ state: 'visible' });
          await page.waitForTimeout(1500);
          assert((await page.locator('body').innerText()).trim().length > 80, 'Empty or placeholder page');
          const styled = await page.evaluate(() => {
            const s = getComputedStyle(document.body);
            return !!s.fontFamily && document.styleSheets.length > 0;
          });
          assert(styled, 'Stylesheets not loaded');
          if (verify) await verify(page);
          results.push(`PASS [${width}] ${name}`);
        } catch (err) {
          failures.push(`FAIL [${width}] ${name}: ${err.message}`);
          await page.screenshot({ path: `test-results/${width}-${name}.png`, fullPage: true }).catch(() => {});
        }
      }
      await check('home', '/', async p => {
        assert(await p.locator('a[href*="/catalog"]').count() > 0, 'Catalog links missing');
        // Observe PUBLIC production UI only: no private database/credentials and no writes.
        // Production may legitimately have zero hits/new arrivals; this is a report, not an assertion.
        const snapshot = await p.evaluate(() => ({
          tabs: [...document.querySelectorAll('.hc-col')].map(col => ({
            title: col.querySelector('.hc-col-head h2')?.textContent?.trim() || '',
            cards: col.querySelectorAll('.hc-row').length,
          })),
          singleSections: [...document.querySelectorAll('.home-block')].filter(section =>
            section.querySelector('.home-block-head h2')
          ).map(section => ({
            title: section.querySelector('.home-block-head h2')?.textContent?.trim() || '',
            cards: section.querySelectorAll('.product-row .product-card').length,
          })),
          availableFallback: document.querySelectorAll('.home-featured .product-card').length,
        }));
        console.log('PRODUCTION_HOME_COLLECTIONS ' + JSON.stringify({ width, ...snapshot }));
      });
      await check('catalog', '/catalog');
      await check('cart', '/cart');
      await check('contacts', '/contacts');
      await check('about', '/about');
      if (assetFailures.length) failures.push(`FAIL [${width}] CSS/JS HTTP errors: ${assetFailures.slice(0, 12).join('; ')}`);
      await context.close();
    }
  } finally { await browser.close(); }
  for (const line of [...results, ...failures]) console.log(line);
  if (failures.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
