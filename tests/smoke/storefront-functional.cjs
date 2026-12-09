// Read-only storefront browser checks. Cart changes stay inside an isolated browser profile.
// Never submit checkout, create orders or touch admin data.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const site = (process.env.SITE_URL || 'https://firmashop.com.ua').replace(/\/$/, '');
const problems = [];
fs.mkdirSync('test-results', { recursive: true });

async function visit(page, path) {
  const url = new URL(path, site);
  assert.equal(url.origin, new URL(site).origin, 'External navigation is forbidden');
  const res = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 35000 });
  assert(res, 'No HTTP response');
  if (res.status() !== 200) {
    // Debug only PUBLIC read-only GET responses, never cookies, tokens or order data.
    const headers = await res.allHeaders();
    const inspect = Object.fromEntries(['cf-ray', 'server', 'content-type', 'x-page-cache', 'retry-after', 'cache-control'].map(k => [k, headers[k] || null]));
    let excerpt = '';
    try { excerpt = (await res.text()).replace(/\\s+/g, ' ').slice(0, 500); } catch {}
    console.error('STOREFRONT_HTTP_FAILURE ' + JSON.stringify({
      pathname: url.pathname, status: res.status(), headers: inspect,
      bodyExcerpt: excerpt,
    }));
  }
  assert.equal(res.status(), 200, 'HTTP ' + res.status() + ' for ' + url.pathname);
  await page.locator('body').waitFor({ state: 'visible' });
}

async function findProduct(page) {
  const buyable = 'a.product-card:has(.stock-in):has(.price-row .price)';
  if (await page.locator(buyable).count()) return page.locator(buyable).first().getAttribute('href');
  await visit(page, '/catalog');
  const groups = await page.locator('.group-card-main').evaluateAll(xs => xs.slice(0, 8).map(x => x.getAttribute('href')).filter(Boolean));
  assert(groups.length > 0, 'Catalog has no groups');
  for (const href of groups) {
    await visit(page, href);
    if (await page.locator(buyable).count()) return page.locator(buyable).first().getAttribute('href');
    const subgroups = await page.locator('nav.sub-tiles a.sub-tile').evaluateAll(xs => xs.slice(0, 6).map(x => x.getAttribute('href')).filter(Boolean));
    for (const sub of subgroups) {
      await visit(page, sub);
      if (await page.locator(buyable).count()) return page.locator(buyable).first().getAttribute('href');
    }
  }
  throw new Error('No buyable product found in sampled catalog groups');
}

async function check(width, browser) {
  const context = await browser.newContext({ viewport: { width, height: 850 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const brokenAssets = [];
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === new URL(site).origin && /\.(css|js)(\?|$)/i.test(url.href) && response.status() >= 400) brokenAssets.push(response.status() + ' ' + url.pathname);
  });
  try {
    // Test the exact failing public route first, independently of client-side menu hydration.
    const diagnosticCategory = '/catalog/kontrolno-vymiryuvalnyy-instrument';
    await visit(page, diagnosticCategory);
    assert((await page.locator('h1.page-title').innerText()).includes('Контрольно-вимірювальний'),
      'Expected measurement instruments category did not render');
    assert(await page.locator('a.product-card').count() > 0,
      'Measurement instruments category rendered without product cards');
    console.log('PASS [' + width + '] exact production category ' + diagnosticCategory);
    await visit(page, '/');
    // Next.js SSR may paint an interactive-looking menu before client-side hydration.
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(500);
    const toggle = page.locator('.cat-menu-btn');
    await toggle.waitFor({ state: 'visible', timeout: 15000 });
    await toggle.click();
    await page.locator('#cat-menu-panel').waitFor({ state: 'visible' });
    assert(await page.locator('.cat-menu-groups > li').count() > 0, 'Catalog menu has no groups');
    const expandable = page.locator('.cat-menu-groups > li:has(.cat-menu-chev)').first();
    assert(await expandable.count() > 0, 'Catalog menu has no expandable subgroup');
    if (width >= 800) await expandable.locator('.cat-menu-group').hover();
    else await expandable.locator('.cat-menu-chev').click();
    await expandable.locator('.cat-menu-kids a').first().waitFor({ state: 'attached', timeout: 10000 });
    assert(await page.locator('#cat-menu-panel .cat-menu-tiles a').count() > 0, 'Catalog menu subgroup tiles are empty');
    await page.keyboard.press('Escape');
    await page.locator('#cat-menu-panel').waitFor({ state: 'detached' });
    console.log('PASS [' + width + '] interactive catalog menu and subgroups');

    const productPath = await findProduct(page);
    assert(productPath && productPath.startsWith('/product/'), 'Invalid product URL: ' + productPath);
    await visit(page, productPath);
    const title = page.locator('.pdp h1');
    await title.waitFor({ state: 'visible' });
    assert((await title.innerText()).trim().length > 2, 'Product title is empty');
    assert(await page.locator('.pdp-price .price').count() > 0, 'Price missing');
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    assert(canonical && canonical.includes('/product/'), 'Product canonical missing');
    const json = await page.locator('script[type="application/ld+json"]').allTextContents();
    assert(json.some(raw => { try { return JSON.parse(raw)['@type'] === 'Product'; } catch { return false; } }), 'Product structured data missing');
    const add = page.locator('.add-to-cart .add-btn');
    await add.waitFor({ state: 'visible' });
    assert(await add.isEnabled(), 'Available product cannot be added');
    await add.click();
    await page.locator('.add-note.stock-in').waitFor({ state: 'visible' });
    console.log('PASS [' + width + '] product page, SEO and add-to-cart');

    await visit(page, '/cart');
    const line = page.locator('.cart-line').first();
    await line.waitFor({ state: 'visible', timeout: 15000 });
    const qty = line.locator('.qty .data');
    const original = Number((await qty.innerText()).trim());
    assert(original >= 1, 'Cart has invalid quantity');
    const plus = line.getByRole('button', { name: 'Більше' });
    if (await plus.isEnabled()) {
      await plus.click();
      await page.waitForFunction(n => Number(document.querySelector('.cart-line .qty .data')?.textContent?.trim()) === n, original + 1, { timeout: 10000 });
      await line.getByRole('button', { name: 'Менше' }).click();
      await page.waitForFunction(n => Number(document.querySelector('.cart-line .qty .data')?.textContent?.trim()) === n, original, { timeout: 10000 });
    } else {
      console.log('INFO [' + width + '] quantity increase disabled by inventory');
    }
    await line.locator('.cart-remove').click();
    await page.locator('.empty-state').filter({ hasText: 'Кошик порожній' }).waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.locator('.cart-line').count(), 0, 'Cart item not removed');
    assert.deepEqual(brokenAssets, [], 'Broken CSS/JS: ' + brokenAssets.join('; '));
    console.log('PASS [' + width + '] cart update/removal and CSS/JS responses');
  } catch (e) {
    problems.push('FAIL [' + width + '] ' + e.message);
    await page.screenshot({ path: 'test-results/functional-' + width + '.png', fullPage: true }).catch(() => {});
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try { for (const width of [1365, 390]) await check(width, browser); }
  finally { await browser.close(); }
  problems.forEach(x => console.error(x));
  if (problems.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
