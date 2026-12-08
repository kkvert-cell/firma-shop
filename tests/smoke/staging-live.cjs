// Read-only live verification for the isolated Firmashop Worker Preview.
// No real orders, admin logins, or database writes are attempted.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const BASE = "https://integration-responsive-storefront-design-2026-12-08-firma-shop.kkvert.workers.dev";
const outdir = "test-results/staging-live";
fs.mkdirSync(outdir, { recursive: true });
const report = { base: BASE, timestamp: new Date().toISOString(), requests: [], screenshots: [], warnings: [] };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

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
        const dimensions = await page.evaluate(() => ({
          title: document.title,
          width: document.documentElement.scrollWidth,
          viewportWidth: innerWidth,
          bodyChars: document.body.innerText.length,
          headings: [...document.querySelectorAll("h1")].slice(0,2).map(x=>x.innerText.slice(0,100)),
        }));
        const file = outdir + "/home-" + width + ".png";
        await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
        report.screenshots.push({ width, ...dimensions, file, pageErrors });
        if (dimensions.width > width) report.warnings.push("Horizontal overflow on homepage: " + width);
        if (pageErrors.length) report.warnings.push("Client errors at " + width + ": " + pageErrors.join(" | "));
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
        await page.screenshot({ path: outdir + "/catalog-" + width + ".png", fullPage: true, animations: "disabled" });
        report.screenshots.push({ type: "catalog", width, groups, categoryLinks: categoryLinks.length,
          status: catalogResponse?.status(), errors });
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
        report.screenshots.push({ type: "category", width, path: categoryHref,
          cardCount: await page.locator("a.product-card").count(), errors: errors.slice() });
        await page.screenshot({ path: outdir + "/category-" + width + ".png", fullPage: true, animations: "disabled" });
        const prodResponse=await page.goto(BASE + productHref, { waitUntil: "domcontentloaded", timeout: 30000 });
        const productTitle=await page.locator(".pdp-summary h1").first().textContent().catch(()=>null);
        const galleryImages=await page.locator(".pdp-gallery .gallery-thumbs img").count();
        const galleryMain=await page.locator(".pdp-gallery .gallery-main img").count();
        const productErrors=errors.slice();
        await page.screenshot({ path: outdir + "/product-" + width + ".png", fullPage: true, animations: "disabled" });
        report.screenshots.push({ type: "product", width, path: productHref, status: prodResponse?.status(),
          productTitle, galleryImages, galleryMain, errors: productErrors });
        assert.equal(prodResponse?.status(),200,"Seeded product page must return 200");
        assert(productTitle && productTitle.length > 10, "Seeded product title missing");
        assert(galleryMain > 0, "Product gallery main image is missing");
        assert(!productErrors.length, "JS errors on product pages: "+productErrors.join("; "));
        const horizontal=await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        if(horizontal) report.warnings.push("Product layout horizontal overflow at "+width);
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
