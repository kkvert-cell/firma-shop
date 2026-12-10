// End-to-end desktop/tablet storefront audit. Never submits a checkout form.
// Uses only a separate Worker Preview, seeded public test products, and browser-local cart state.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { waitForMatchingPreview } = require("./preview-ready.cjs");
// The same read-only suite checks the active PR Preview; original PR18 URL is
// preserved for manual legacy runs, but the PR19 workflow injects its own URL.
const BASE = process.env.STAGING_PREVIEW_URL || "https://integration-responsive-storefront-design-2026-12-08-firma-shop.kkvert.workers.dev";
if (!/^https:\/\/[a-z0-9.-]+\.workers\.dev\/?$/i.test(BASE)) throw Error("Unsafe staging Preview host");
const OUT = "test-results/staging-live/desktop-tablet";
fs.mkdirSync(OUT, { recursive: true });
const result = { url: BASE, generatedAt: new Date().toISOString(), scenarios: [], warnings: [], errors: [] };

function assertRectInside(rect, width, label) {
  assert(rect && rect.width > 0 && rect.height > 0, label + " has zero area");
  assert(rect.x >= -2 && rect.x + rect.width <= width + 2,
    label + " clipped outside " + width + "px viewport: " + JSON.stringify(rect));
}
async function visit(page, path) {
  const res = await page.goto(BASE + path, {waitUntil: "domcontentloaded", timeout: 40000});
  assert.equal(res?.status(), 200, path + " must return HTTP 200");
  await page.waitForLoadState("networkidle", {timeout: 2500}).catch(() => {});
  await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
  await page.waitForFunction(() => {
    const head = document.querySelector(".site-header");
    return head && getComputedStyle(head).position === "sticky";
  }, null, {timeout: 14000});
  // The header is an early CSS signal, but page-specific styles must load too.
  if (path === "/") await page.waitForFunction(() => {
    const hero=document.querySelector(".hero-banner");
    return hero && getComputedStyle(hero).backgroundImage.includes("gradient");
  }, null, {timeout: 14000});
  return res;
}
async function imagesReady(page) {
  return page.evaluate(async () => {
    const elements = [...document.querySelectorAll("img")];
    for (const img of elements) img.loading = "eager";
    await Promise.all(elements.map(img => new Promise(resolve => {
      if (img.complete && img.naturalWidth > 0) return resolve();
      img.addEventListener("load", resolve, {once:true});
      img.addEventListener("error", resolve, {once:true});
      setTimeout(resolve, 12000);
    })));
    // Full-page screenshots may otherwise leave lazy/offscreen images visually
    // blank even after naturalWidth > 0. Force them into the viewport and paint.
    const step = Math.max(200, Math.floor(window.innerHeight * .85));
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
    window.scrollTo(0, 0);
    await new Promise(resolve => setTimeout(resolve, 400));
    return {
      total: elements.length,
      loaded: elements.filter(img => img.naturalWidth > 0).length,
      broken: elements.filter(img => img.complete && img.naturalWidth === 0)
        .slice(0,5).map(img => img.currentSrc || img.src),
      featured: [...document.querySelectorAll(".home-featured-grid img")]
        .map(img => ({ok: img.naturalWidth > 0, src: img.currentSrc || img.src}))
    };
  });
}
async function geometry(page) {
  return page.evaluate(() => {
    const width = innerWidth;
    const documentWidth = document.documentElement.scrollWidth;
    const suspects=[...document.querySelectorAll("body *")].map(el=>{
      const b=el.getBoundingClientRect();
      return {el:el.tagName.toLowerCase(), className: typeof el.className==="string"?el.className.slice(0,85):"",left:Math.round(b.left),right:Math.round(b.right)};
    }).filter(b=>b.right>width+1 && b.left<width).slice(0,12);
    return {viewport:width, documentWidth, suspects};
  });
}
async function measure(page, label, width, {screenshot=true, images=false}={}) {
  const g=await geometry(page);
  assert(g.documentWidth <= width+1, label + ": horizontal overflow " + JSON.stringify(g));
  const audit=images ? await imagesReady(page) : undefined;
  if (audit) {
    assert(!audit.broken.length, label + ": broken images: " + JSON.stringify(audit.broken));
  }
  const name=label.replace(/[^a-z0-9-]+/gi,"-");
  const path=OUT+"/"+name+"-"+width+".png";
  if (screenshot) await page.screenshot({path, fullPage:true, animations:"disabled", timeout:30000});
  result.scenarios.push({label,width,layout:g,imageAudit:audit,screenshot:screenshot?path:null});
  return {g,audit};
}
async function desktopTabletAudit(browser, width) {
  const ctx=await browser.newContext({viewport:{width,height:920},deviceScaleFactor:1});
  const page=await ctx.newPage();
  const errors=[];
  page.on("pageerror", err => errors.push(err.message));
  try {
    await visit(page,"/");
    const header=page.locator(".site-header-inner");
    const banner=page.locator(".hero-banner");
    assertRectInside(await header.boundingBox(),width,"header "+width);
    assertRectInside(await banner.boundingBox(),width,"hero "+width);
    const promo=page.locator(".promo-grid > a");
    assert(await promo.count() >= 2,"Homepage promotion cards missing");
    const hb=await banner.boundingBox();
    const pb=await page.locator(".promo-grid").boundingBox();
    assertRectInside(pb,width,"promotions "+width);
    if (width>=1024) {
      assert(pb.x >= hb.x + hb.width - 6,"Desktop promotions should sit beside hero");
    } else {
      assert(pb.y >= hb.y + hb.height - 6,"Tablet promotions should sit below hero");
    }
    const {audit}=await measure(page,"home",width,{images:true});
    const featured=page.locator(".home-featured-grid .product-card");
    if (await featured.count()) {
      assert(audit.featured.length >= 3,"Home product cards have no images");
      assert(audit.featured.filter(x=>x.ok).length>=3,"Home product photos are blank");
    }

    await visit(page,"/catalog");
    const groupLinks=await page.locator("a.group-card-main[href^='/catalog/']")
      .evaluateAll(els=>els.map(x=>x.getAttribute("href")).filter(Boolean));
    assert(groupLinks.length>=3,"Catalog categories are missing");
    await measure(page,"catalog",width,{images:true});

    let cat=null, productLink=null;
    for (const group of groupLinks.slice(0,4)) {
      await visit(page,group);
      const card=page.locator("a.product-card[href^='/product/']");
      if(await card.count()) {cat=group;productLink=await card.first().getAttribute("href");break}
      const subs=await page.locator("a.sub-tile[href^='/catalog/']")
        .evaluateAll(els=>els.map(x=>x.getAttribute("href")).filter(Boolean));
      for(const sub of subs.slice(0,4)) {
        await visit(page,sub);
        if(await card.count()) {cat=sub;productLink=await card.first().getAttribute("href");break}
      }
      if(cat) break;
    }
    assert(cat && productLink,"Could not find seeded catalog products");
    await visit(page,cat);
    assert.equal(await page.locator(".catalog-category-page .tick-divider").count(),0,"Dotted category divider remains");
    assert(await page.locator(".filters-form").isVisible(),"Desktop/tablet filters are hidden at "+width);
    const cards=await page.locator("a.product-card").count();
    assert(cards>=1,"Category has no cards");
    await measure(page,"category",width,{images:true});
    const min=page.locator(".sort-links a[href*='price_asc']").first();
    assert(await min.count()>0,"Price sort missing");
    await min.click();
    await page.waitForURL(/sort=price_asc/, {timeout:15000});
    assert(await page.locator("a.product-card").count()>0, "Sorting cleared catalog cards");
    await measure(page,"category-sorted",width,{screenshot:false});

    await visit(page,productLink);
    assert.equal(await page.locator(".product-detail-page .tick-divider").count(),0,"Dotted product divider remains");
    const title=page.locator(".pdp-summary h1").first();
    assert((await title.textContent()).trim().length>=12,"Product title missing");
    assert(await page.locator(".gallery-main-zoom").isVisible(),"Product gallery missing");
    const arrows=page.locator(".gallery-arrow-next");
    const thumbs=page.locator(".gallery-thumbs button");
    assert(await thumbs.count()>1,"Need 2+ photo product for desktop/tablet gallery test");
    assert(await arrows.isVisible(),"Product photo next arrow hidden at "+width);
    const counter=page.locator(".gallery-counter");
    const before=(await counter.textContent()).trim();
    await arrows.click();
    await page.waitForFunction(old=>document.querySelector(".gallery-counter")?.textContent?.trim()!==old,before,{timeout:7500});
    const after=(await counter.textContent()).trim();
    assert.notEqual(after,before,"Gallery arrow did not move");
    const zoomButton=page.locator(".gallery-main-zoom");
    await zoomButton.click();
    await page.locator(".gallery-lightbox[open]").waitFor({state:"visible",timeout:10000});
    await page.keyboard.press("Escape");
    await page.locator(".gallery-lightbox[open]").waitFor({state:"hidden",timeout:10000});
    await measure(page,"product",width,{images:true});

    await page.getByRole("button",{name:"Додати в кошик"}).click();
    await page.getByText("Додано в кошик.",{exact:false}).first().waitFor({timeout:10000});
    await visit(page,"/cart");
    assert(await page.locator(".cart-line").count()>0,"Cart missing added product");
    await measure(page,"cart",width,{screenshot:width===768||width===1440});
    await visit(page,"/checkout");
    assert(await page.locator(".checkout-form").isVisible(),"Checkout form missing");
    const submit=page.getByRole("button",{name:"Підтвердити замовлення"});
    assert(await submit.isVisible(),"Checkout submit UI missing");
    const summary=page.locator(".checkout-summary-panel");
    assert(await summary.isVisible(),"Checkout summary missing");
    const sb=await summary.boundingBox();
    const fb=await page.locator(".checkout-form").boundingBox();
    assertRectInside(sb,width,"checkout summary "+width);
    assertRectInside(fb,width,"checkout form "+width);
    if(width>900) {
      assert(sb.x >= fb.x+fb.width-12, "Desktop checkout summary should be to the right of form");
    } else {
      assert(sb.y <= fb.y, "Tablet checkout summary should appear before form");
    }
    await measure(page,"checkout",width,{screenshot:width===768||width===1440});
    // Never submit or fill personal details. Remove cart from this browser context only.
    result.scenarios.push({label:"navigation",width,category:cat,product:productLink,cards,
      gallery:{before,after},checkout:{formX:Math.round(fb.x),summaryX:Math.round(sb.x),orderSubmitted:false},
      pageErrors:errors});
    assert(!errors.length,"Browser JS errors at "+width+": "+errors.join(" ; "));
  } finally { await ctx.close(); }
}
(async()=>{
  await waitForMatchingPreview(BASE);
  const browser=await chromium.launch({headless:true});
  try {
    // Full visual screenshots at three key sizes, boundary checks at both
    // desktop breakpoints; all data belongs to the isolated staging database.
    for(const width of [768,1024,1280,1440,1920]) await desktopTabletAudit(browser,width);
  } finally {await browser.close();}
  console.log("DESKTOP_TABLET_PASS "+JSON.stringify({scenarios:result.scenarios.length,
    widths:[768,1024,1280,1440,1920],errors:result.errors}));
})().catch(e=>{
  result.errors.push(e.stack||String(e));
  console.error("DESKTOP_TABLET_FAILED "+(e.stack||String(e)));
  process.exitCode=1;
}).finally(()=>fs.writeFileSync(OUT+"/report.json",JSON.stringify(result,null,2)));
