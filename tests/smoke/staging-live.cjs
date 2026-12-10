// Read-only live verification for the isolated Firmashop Worker Preview.
// No real orders, admin logins, or database writes are attempted.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { waitForMatchingPreview } = require("./preview-ready.cjs");

// The same read-only suite checks the active PR Preview; original PR18 URL is
// preserved for manual legacy runs, but the PR19 workflow injects its own URL.
const BASE = process.env.STAGING_PREVIEW_URL || "https://integration-responsive-storefront-design-2026-12-08-firma-shop.kkvert.workers.dev";
if (!/^https:\/\/[a-z0-9.-]+\.workers\.dev\/?$/i.test(BASE)) throw Error("Unsafe staging Preview host");
const outdir = "test-results/staging-live";
fs.mkdirSync(outdir, { recursive: true });
const report = { base: BASE, timestamp: new Date().toISOString(), requests: [], screenshots: [], warnings: [] };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const loadVisibleImages = async (page) => page.evaluate(async () => {
  const images = [...document.querySelectorAll("img")];
  for (const img of images) img.loading = "eager";
  const started = performance.now();
  // Wait for Prom thumbnail + original fallback, but report pending separately.
  while (performance.now() - started < 12000) {
    if (images.every(img => img.complete && img.naturalWidth > 0)) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  const loaded = images.filter(img => img.complete && img.naturalWidth > 0);
  const broken = images.filter(img => img.complete && img.naturalWidth === 0);
  const pending = images.filter(img => !img.complete);
  return {
    total: images.length, loaded: loaded.length, broken: broken.length,
    pending: pending.length,
    originalFallback: images.filter(img => img.dataset.imageSource === "original").length,
    localPlaceholder: images.filter(img => img.dataset.imageSource === "placeholder").length,
    resizedProm: images.filter(img => /images\.prom\.ua\/.*\d+_w\d+_h\d+_/.test(img.currentSrc || img.src)).length,
    signedOriginalFallback: images.filter(img => img.dataset.imageSource === "original"
      && /^https:\/\/images\.prom\.ua\/[A-Za-z0-9_-]{16,}=\//.test(img.currentSrc || img.src)).length,
    elapsedMs: Math.round(performance.now() - started),
    brokenUrls: broken.slice(0, 5).map(img => img.currentSrc || img.src),
    pendingUrls: pending.slice(0, 5).map(img => img.currentSrc || img.src),
  };
});

async function request(path, options={}) {
  const response = await fetch(BASE + path, { redirect: "manual", signal: AbortSignal.timeout(20000), ...options });
  const body = (await response.text()).slice(0, 5000);
  const result = {
    path, status: response.status,
    robots: response.headers.get("x-robots-tag"),
    cache: response.headers.get("cache-control"),
    location: response.headers.get("location"),
    contentType: response.headers.get("content-type"),
    bodyLength: Number(response.headers.get("content-length")) || body.length,
    bodyExcerpt: path === "/robots.txt" ? body.slice(0, 250) : body.slice(0, 160).replace(/\s+/g, " "),
  };
  report.requests.push(result);
  return result;
}

(async () => {
  await waitForMatchingPreview(BASE);
  let home;
  for (let attempt=1; attempt<=9; attempt++) {
    try {
      home = await request("/");
      if (home.status !== 502 && home.status !== 503 && home.status !== 504) break;
    } catch (error) {
      report.warnings.push("Attempt " + attempt + ": " + error.message);
    }
    if (attempt < 9) await sleep(5000);
  }
  assert(home, "Preview homepage unreachable");
  const robots = await request("/robots.txt");
  const admin = await request("/admin");
  const order = await request("/api/orders", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const catalog = await request("/catalog");
  const cart = await request("/cart");

  // These security assertions are essential: they prevent us accepting a
  // Preview that might accidentally be backed by the production runtime.
  assert.equal(robots.status, 200, "Preview robots.txt must exist");
  assert(robots.bodyExcerpt.includes("Disallow: /"), "Preview robots.txt must block crawling");
  assert.equal(admin.status, 403, "Preview admin must be blocked");
  assert.equal(order.status, 403, "Preview order endpoint must be blocked, including invalid orders");
  assert((home.robots || "").includes("noindex"), "Preview pages must be noindex");

  if (home.status !== 200 || catalog.status !== 200) {
    report.warnings.push("Preview public pages did not return 200. Staging catalog could be empty or database connectivity may be failing.");
  }

  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [390, 768, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
      try {
        const page = await context.newPage();
        const pageErrors=[];
        page.on("pageerror", error=>pageErrors.push(error.message));
        await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
        await page.waitForTimeout(1500);
        // The refreshed storefront uses deliberate whitespace between sections,
        // not decorative dotted measurement ticks that looked unfinished.
        assert.equal(await page.locator(".home-main .tick-divider").count(), 0,
          "Homepage must not show dotted section separators");
        const headerSearchVisible = await page.locator(".header-search").first().isVisible();
        const heroSearchVisible = await page.locator(".hero-banner .search-bar").first().isVisible();
        assert(headerSearchVisible, "Header search must be visible at " + width);
        if (width <= 768) assert(!heroSearchVisible, "Duplicate hero search must be hidden on mobile and tablet");
        if (width === 1440) assert(heroSearchVisible, "Desktop hero search must remain visible");
        const imageAudit = await loadVisibleImages(page);
        // Signed Prom originals must use reduced copies while the CDN is healthy.
        const signedImageAudit = await page.locator(".home-main img.smart-image").evaluateAll(imgs =>
          imgs.filter(img => /^https:\/\/images\.prom\.ua\/[A-Za-z0-9_-]{16,}=\//.test(img.getAttribute("src") || ""))
            .map(img => ({ source: img.dataset.imageSource || "",
              resized: /_w\d+_h\d+_/.test(img.getAttribute("src") || "") }))
        );
        assert(signedImageAudit.length > 0, "Staging homepage must have signed Prom images");
        assert(signedImageAudit.every(img => img.resized || img.source === "original"),
          "Signed Prom image not resized: " + JSON.stringify(signedImageAudit));
        const tabletPromos = width === 768 ? await page.locator(".home-main .promo-grid").evaluate(grid => {
          const outer = grid.getBoundingClientRect();
          const items = [...grid.querySelectorAll(".promo")].map(el => el.getBoundingClientRect());
          return { count: items.length, remainingRightGap: items.length
            ? Math.round(outer.right - Math.max(...items.map(r => r.right))) : null };
        }) : null;
        // The isolated staging catalog deliberately carries four demo hits and
        // four demo new arrivals. Verify both actual UI sections render; checking
        // HTTP 200 and images alone would not catch a missing homeFlags seed.
        // Active sales stay hidden while there are no real sale promotions.
        const homeCollections = await page.locator(".hc-col").evaluateAll(cols => cols.map(col => ({
          title: col.querySelector(".hc-col-head h2")?.textContent?.trim() || "",
          products: col.querySelectorAll(".hc-row").length,
        })));
        const hits = homeCollections.find(c => c.title === "Хіти продажів");
        const newest = homeCollections.find(c => c.title === "Новинки");
        assert(hits && hits.products === 4,
          "Staging homepage must show 4 demo hits; found " + JSON.stringify(homeCollections));
        assert(newest && newest.products === 4,
          "Staging homepage must show 4 demo new arrivals; found " + JSON.stringify(homeCollections));
        assert(!homeCollections.some(c => c.title === "Акції"),
          "Homepage must hide empty sales collection; found " + JSON.stringify(homeCollections));
        // Regression guard for balanced homepage category tiles: no orphan
        // fifth card leaving an empty half-row on phones or third slot on tablets.
        const homeCategoryLayout = await page.locator(".home-categories .group-grid").evaluate(grid => {
          const cards = [...grid.querySelectorAll(".group-card")];
          return {
            count: cards.length,
            gridRight: grid.getBoundingClientRect().right,
            lastRight: cards.length ? cards[cards.length - 1].getBoundingClientRect().right : null,
          };
        });
        const shouldFillFinalRow = (width === 390 && homeCategoryLayout.count % 2 === 1)
          || (width === 768 && homeCategoryLayout.count % 3 === 2);
        if (shouldFillFinalRow) {
          assert(homeCategoryLayout.gridRight - homeCategoryLayout.lastRight <= 8,
            "Unbalanced final homepage category row at " + width + ": " + JSON.stringify(homeCategoryLayout));
        }
        if (tabletPromos?.count === 2) {
          assert(tabletPromos.remainingRightGap <= 8,
            "Two promo cards must fill tablet row; gap=" + tabletPromos.remainingRightGap);
        }
        const dimensions = await page.evaluate(() => ({
          title: document.title,
          width: document.documentElement.scrollWidth,
          viewportWidth: innerWidth,
          bodyChars: document.body.innerText.length,
          headings: [...document.querySelectorAll("h1")].slice(0,2).map(x=>x.innerText.slice(0,100)),
        }));
        const file = outdir + "/home-" + width + ".png";
        await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
        report.screenshots.push({ type: "home", width, ...dimensions, file, pageErrors, imageAudit, tabletPromos, homeCollections, homeCategoryLayout });
        if(imageAudit.broken) report.warnings.push("Homepage broken images at " + width + ": " + JSON.stringify(imageAudit.brokenUrls));
        if(imageAudit.pending) report.warnings.push("Homepage pending images at " + width + ": " + JSON.stringify(imageAudit.pendingUrls));
        if(imageAudit.localPlaceholder) report.warnings.push("Homepage local placeholder images at " + width + ": " + imageAudit.localPlaceholder);
        if (dimensions.width > width) report.warnings.push("Horizontal overflow on homepage: " + width);
        if (pageErrors.length) report.warnings.push("Client errors at " + width + ": " + pageErrors.join(" | "));
      } finally { await context.close(); }
    }
        // Simulate a Prom CDN outage on an isolated browser page, without database writes.
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
      try {
        const page = await context.newPage();
        let blocked = 0;
        await page.route("https://images.prom.ua/**", route => {
          blocked++;
          return route.abort("failed");
        });
        const response = await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
        assert.equal(response?.status(), 200, "CDN failure must not break the page");
        const images = page.locator(".home-categories img.smart-image");
        assert(await images.count() > 0, "Expected category images for fallback test");
        await images.first().evaluate(el => { el.loading = "eager"; });
        await page.waitForFunction(() => {
          const el = document.querySelector(".home-categories img.smart-image");
          return el && el.dataset.imageSource === "placeholder"
            && el.complete && el.naturalWidth > 0;
        }, null, { timeout: 20000 });
        assert(blocked >= 1, "Expected blocked Prom photo requests");
        report.imageFallbackTest = {
          passed: true, blockedRequests: blocked,
          placeholder: await images.first().getAttribute("src"),
        };
      } finally { await context.close(); }
    }

    // Confirm seeded catalog is actually rendered by the Preview's staging database.
    // HTTP 200 alone is insufficient: the app returns an empty page on DB errors.
    for (const width of [390, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
      try {
        const page = await context.newPage();
        const errors=[];
        page.on("pageerror", e => errors.push(e.message));
        const catalogResponse = await page.goto(BASE + "/catalog", { waitUntil: "domcontentloaded", timeout: 30000 });
        await page.locator(".group-card-main").first().waitFor({ timeout: 15000 }).catch(() => {});
        const groups = await page.locator(".group-card-main").count();
        const categoryLinks = await page.locator(".group-card-main").evaluateAll(nodes =>
          nodes.map(a => a.getAttribute("href")).filter(Boolean));
        const catalogImages = await loadVisibleImages(page);
        await page.screenshot({ path: outdir + "/catalog-" + width + ".png", fullPage: true, animations: "disabled" });
        if(catalogImages.broken) report.warnings.push("Catalog broken images " + width + ": " + JSON.stringify(catalogImages.brokenUrls));
        report.screenshots.push({ type: "catalog", width, groups, categoryLinks: categoryLinks.length,
          status: catalogResponse?.status(), imageAudit:catalogImages, errors });
        assert(groups >= 2, "Seeded catalog must show 2+ category groups; found " + groups + " at " + width);
        assert(!errors.length, "JS errors in catalog " + width + ": " + errors.join("; "));

        let productHref=null;
        let categoryHref=null;
        for (const href of categoryLinks.slice(0, 8)) {
          const r = await page.goto(BASE + href, { waitUntil: "domcontentloaded", timeout: 30000 });
          if (!r || r.status() !== 200) continue;
          const cards = page.locator("a.product-card[href^='/product/']");
          if (await cards.count() > 0) {
            productHref = await cards.first().getAttribute("href");
            categoryHref = href;
            break;
          }
          const children=await page.locator("a.sub-tile[href^='/catalog/']").evaluateAll(nodes =>
            nodes.map(a => a.getAttribute("href")).filter(Boolean));
          for (const child of children.slice(0,5)) {
            const subresponse=await page.goto(BASE+child, { waitUntil: "domcontentloaded", timeout: 30000 });
            if (subresponse?.status() === 200 && await cards.count() > 0) {
              productHref=await cards.first().getAttribute("href");
              categoryHref=child;
              break;
            }
          }
          if(productHref) break;
        }
        assert(productHref, "No real product cards found in seeded category pages; inspect staging DB queries");
        assert.equal(await page.locator(".catalog-category-page .tick-divider").count(),0,"Dotted category divider is present; stale Preview?");
        const categoryImages=await loadVisibleImages(page);
        report.screenshots.push({ type: "category", width, path: categoryHref,
          cardCount: await page.locator("a.product-card").count(), imageAudit: categoryImages, errors: errors.slice() });
        if(categoryImages.broken) report.warnings.push("Category broken images " + width + ": " + JSON.stringify(categoryImages.brokenUrls));
        await page.screenshot({ path: outdir + "/category-" + width + ".png", fullPage: true, animations: "disabled" });
        const prodResponse=await page.goto(BASE + productHref, { waitUntil: "domcontentloaded", timeout: 30000 });
        assert.equal(await page.locator(".product-detail-page .tick-divider").count(),0,"Dotted product divider is present; stale Preview?");
        const productTitle=await page.locator(".pdp-summary h1").first().textContent().catch(()=>null);
        const galleryImages=await page.locator(".pdp-gallery .gallery-thumbs img").count();
        const galleryMain=await page.locator(".pdp-gallery .gallery-main img").count();
        const productErrors=errors.slice();
        const productImages=await loadVisibleImages(page);
        if(productImages.broken) report.warnings.push("Product broken images " + width + ": " + JSON.stringify(productImages.brokenUrls));
        await page.screenshot({ path: outdir + "/product-" + width + ".png", fullPage: true, animations: "disabled" });
        report.screenshots.push({ type: "product", width, path: productHref, status: prodResponse?.status(),
          productTitle, galleryImages, galleryMain, imageAudit:productImages, errors: productErrors });
        assert.equal(prodResponse?.status(),200,"Seeded product page must return 200");
        assert(productTitle && productTitle.length > 10, "Seeded product title missing");
        assert(galleryMain > 0, "Product gallery main image is missing");
        assert(!productErrors.length, "JS errors on product pages: "+productErrors.join("; "));
        const geometry=await page.evaluate(() => {
          const viewport=window.innerWidth, documentWidth=document.documentElement.scrollWidth;
          const offenders=[...document.body.querySelectorAll("*")].map(el => {
            const rect=el.getBoundingClientRect();
            return { tag:el.tagName.toLowerCase(), className:typeof el.className==="string"?el.className.slice(0,90):"",
              right:Math.round(rect.right), left:Math.round(rect.left), width:Math.round(rect.width) };
          }).filter(r=>r.right>viewport+1 && r.width>0).slice(0,12);
          return {viewport,documentWidth,offenders};
        });
        report.screenshots[report.screenshots.length-1].layoutGeometry=geometry;
        if(geometry.documentWidth>geometry.viewport+1)
          report.warnings.push("Product layout overflow: "+JSON.stringify(geometry));
      } finally { await context.close(); }
    }

    // Four real, public Firma SHOP products are present in BOTH production and
    // the deliberately limited 72-product staging fixture. Audit their actual
    // mobile/desktop PDP layouts without copying production DB rows or creating orders.
    // GN703 and TSG-6020 are not in the small staging catalog: don't fake coverage.
    const representativeProducts = [
      { slug: "p1669135757-nabor-elektricheskij-payalnik", token: "908S", price: 1150 },
      { slug: "p1678791348-komplekt-elektricheskij-payalnik", token: "SL103", price: 770 },
      { slug: "p3278984860-payalnaya-nagrevalnaya-platforma", token: "HT-P1B", price: 3050 },
      { slug: "p3280140406-portativnaya-payalnaya-stantsiya", token: "DWS-P2", price: 5950 },
    ];
    report.productionRepresentativeSamples = [];
    for (const width of [390, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
      try {
        const page = await context.newPage();
        const pageErrors = [];
        page.on("pageerror", err => pageErrors.push(err.message));
        for (const sample of representativeProducts) {
          const url = "/product/" + sample.slug;
          const resp = await page.goto(BASE + url, { waitUntil: "domcontentloaded", timeout: 30000 });
          assert.equal(resp?.status(), 200, "Representative product HTTP 200: " + url);
          const title = (await page.locator(".pdp-summary h1").first().textContent())?.trim() || "";
          assert(title.toUpperCase().includes(sample.token.toUpperCase()),
            "Representative product title differs for " + url + ": " + title);
          const priceText = (await page.locator(".pdp-price-main").first().textContent())?.trim() || "";
          assert.equal(Number(priceText.replace(/[^0-9]/g, "")), sample.price,
            "Representative product price mismatch for " + url + ": " + priceText);
          assert(await page.locator(".pdp-gallery .gallery-main img").count() > 0,
            "Representative product main photo missing: " + url);
          const imageAudit = await loadVisibleImages(page);
          assert.equal(imageAudit.broken, 0, "Representative product has broken photos: " + url);
          const geometry = await page.evaluate(() => ({
            viewport: innerWidth, documentWidth: document.documentElement.scrollWidth,
          }));
          assert(geometry.documentWidth <= geometry.viewport + 1,
            "Representative product overflow: " + url + " " + JSON.stringify(geometry));
          assert.equal(pageErrors.length, 0, "Representative product JS errors: " + url);
          const file = outdir + "/representative-" + width + "-" + sample.token.toLowerCase() + ".png";
          await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
          report.productionRepresentativeSamples.push({
            width, product: sample.token, url, price: sample.price, title,
            imageAudit, geometry, file,
          });
        }
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }

  fs.writeFileSync(outdir + "/report.json", JSON.stringify(report, null, 2));
  console.log("STAGING_LIVE_REPORT " + JSON.stringify(report));
  if (home.status !== 200) throw new Error("Preview homepage HTTP " + home.status + "; check staging Hyperdrive + database");
  if (catalog.status !== 200) throw new Error("Preview catalog HTTP " + catalog.status + "; check staging data");
  console.log("STAGING_LIVE_PASS");
})().catch(error => {
  fs.writeFileSync(outdir + "/report.json", JSON.stringify({ ...report, error: error.message }, null, 2));
  console.error("STAGING_LIVE_FAILED:", error.stack || error);
  process.exitCode=1;
});
