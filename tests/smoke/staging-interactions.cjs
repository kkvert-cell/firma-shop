// Live behavior audit for isolated Firma SHOP staging Preview.
// Reads public pages and modifies only its own browser's cart/localStorage.
// No checkout submission, user accounts, real orders, or production writes.
const { chromium } = require("playwright");
const { waitForMatchingPreview } = require("./preview-ready.cjs");
const fs = require("node:fs");
const assert = require("node:assert/strict");
// The same read-only suite checks the active PR Preview; original PR18 URL is
// preserved for manual legacy runs, but the PR19 workflow injects its own URL.
const BASE = process.env.STAGING_PREVIEW_URL || "https://integration-responsive-storefront-design-2026-12-08-firma-shop.kkvert.workers.dev";
if (!/^https:\/\/[a-z0-9.-]+\.workers\.dev\/?$/i.test(BASE)) throw Error("Unsafe staging Preview host");
const OUT = "test-results/staging-live/interactions";
fs.mkdirSync(OUT, { recursive: true });
const report = { timestamp: new Date().toISOString(), base: BASE, tests: [], errors: [] };
function record(name, result) { report.tests.push({ name, ...result }); }
async function goto(page, path) {
  const res = await page.goto(BASE + path, { waitUntil:"domcontentloaded",timeout:40000 });
  assert.equal(res?.status(), 200, path+" must return HTTP 200");
  // SSR buttons are present before Next.js client hydration. Wait for the
  // client runtime before clicking to avoid a misleading no-op first click.
  await page.waitForLoadState("networkidle", {timeout:12000}).catch(() => {});
  await page.waitForTimeout(400);
  return res;
}
async function docWidth(page) {
  return page.evaluate(() => ({ viewport:innerWidth, document:document.documentElement.scrollWidth }));
}
async function auditMenu(browser, width) {
  const context=await browser.newContext({ viewport:{ width,height:850 } });
  const page=await context.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  try {
    await goto(page, "/");
    if (width === 320) {
      await page.evaluate(() => document.fonts?.ready);
      const hint = await page.locator(".header-search input").evaluate((input) => {
        const cs = getComputedStyle(input);
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas text metrics unavailable");
        ctx.font = cs.font;
        const text = input.getAttribute("placeholder") || "";
        return {
          text,
          required: Math.ceil(ctx.measureText(text).width),
          available: Math.floor(input.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)),
        };
      });
      assert(hint.required <= hint.available,
        "Header search hint clips on 320px phone: " + JSON.stringify(hint));
      record("header-search-320", hint);
    }
    const toggle=page.locator(".cat-menu-btn");
    assert(await toggle.isVisible(), "Catalog toggle invisible");
    await toggle.click();
    const panel=page.locator(".cat-menu-panel");
    await panel.waitFor({state:"visible", timeout:15000});
    assert.equal(await toggle.getAttribute("aria-expanded"),"true");
    const groups=page.locator(".cat-menu-groups .cat-menu-row");
    const n=await groups.count();
    assert(n>=3,"Catalog requires at least 3 seeded groups, got "+n);
    const groupLink=groups.first().locator("a.cat-menu-group");
    const href=await groupLink.getAttribute("href");
    assert(href?.startsWith("/catalog/"),"Missing category link");
    let childCount=0;
    if(width>=900){
      assert(await page.locator(".cat-menu-sub").isVisible(),"Desktop submenu hidden");
      await groups.first().locator("a.cat-menu-group").hover();
      childCount=await page.locator(".cat-menu-tiles a.cat-menu-tile").count();
      assert(childCount>=1,"Desktop submenu tiles missing for first group");
      const target=page.locator(".cat-menu-panel");
      const rect=await target.boundingBox();
      assert(rect&&rect.x>=-2 && rect.x+rect.width<=width+2,
        "Desktop menu clipped beyond viewport "+JSON.stringify(rect));
      await page.screenshot({path:OUT+"/menu-desktop-"+width+".png", animations:"disabled"});
    } else {
      assert(!(await page.locator(".cat-menu-sub").isVisible()),"Desktop submenu must stay hidden on mobile");
      const disclosure=page.locator(".cat-menu-groups .cat-menu-chev").first();
      await disclosure.click();
      assert.equal(await disclosure.getAttribute("aria-expanded"),"true");
      childCount=await page.locator(".cat-menu-kids a").count();
      assert(childCount>=1,"Mobile accordion missing subgroup links");
      await page.screenshot({path:OUT+"/menu-mobile-"+width+".png", animations:"disabled"});
    }
    await page.keyboard.press("Escape");
    assert.equal(await panel.count(),0,"Menu must close with Escape");
    assert.equal(await toggle.getAttribute("aria-expanded"),"false");
    const bodyOverflow=await page.evaluate(()=>document.body.style.overflow);
    assert.notEqual(bodyOverflow,"hidden","Body scroll remained locked after menu close");
    assert.equal(errors.length,0,"Browser exceptions while opening catalog menu: "+errors.join("; "));
    record("menu-"+width, {groupCount:n,subgroupCount:childCount,firstCategory:href,bodyOverflow});
  } finally { await context.close(); }
}
async function auditFiltersAndCart(browser) {
  const context=await browser.newContext({viewport:{width:390,height:850}});
  const page=await context.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  try {
    await goto(page,"/catalog");
    const categories=await page.locator(".group-card-main").evaluateAll(els=>els.map(e=>e.getAttribute("href")).filter(Boolean));
    let cat=null;
    for(const path of categories) {
      await goto(page,path);
      if(await page.locator("a.product-card").count()>=2){ cat=path;break;}
      const subs=await page.locator("a.sub-tile").evaluateAll(els=>els.map(e=>e.getAttribute("href")).filter(Boolean));
      for(const sub of subs.slice(0,5)){await goto(page,sub);if(await page.locator("a.product-card").count()>=2){cat=sub;break;}}
      if(cat)break;
    }
    assert(cat, "Could not find a populated catalog category for filters");
    const total=await page.locator("a.product-card").count();
    const toggle=page.locator("button.filter-toggle");
    assert(await toggle.isVisible(), "Mobile filter button is hidden");
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-expanded"),"true");
    const stock=page.locator('input[type="checkbox"][name="instock"]');
    assert(await stock.isVisible(),"Stock checkbox not visible after filter toggle");
    await stock.check();
    await page.screenshot({path:OUT+"/mobile-filters-open.png",animations:"disabled"});
    await page.locator(".filters-form button[type=submit]").click();
    await page.waitForURL(/instock=1/, {timeout:15000});
    assert(await page.locator(".active-chips").count()>0,"Active filter chip was not rendered");
    await page.screenshot({path:OUT+"/mobile-filters-applied.png", animations:"disabled"});
    const sort=page.locator(".sort-links a[href*='price_asc']").first();
    assert(await sort.count()>0,"Price sorting link missing");
    await sort.click();
    await page.waitForURL(/sort=price_asc/, {timeout:15000});
    const sortURL=page.url();
    assert(sortURL.includes("instock=1"),"Sorting unexpectedly cleared existing filters");
    const dims=await docWidth(page);
    assert(dims.document<=dims.viewport,"Mobile catalog overflow "+JSON.stringify(dims));
    record("filters", { category:cat,initialCardCount:total,sortURL:sortURL.replace(BASE,""),dims });

    // Adding to the cart is local to this browser context; never enter checkout.
    await goto(page,cat);
    const productLink=await page.locator("a.product-card").first().getAttribute("href");
    assert(productLink,"Category has no product link");
    await goto(page,productLink);
    const photoCounter=page.locator(".gallery-counter");
    const images=await page.locator(".gallery-thumbs button").count();
    assert(images>=2,"Product fixture must have multiple photographs for gallery audit");
    const initialCounter=(await photoCounter.textContent()).trim();
    const arrow=page.locator(".gallery-arrow-next");
    assert(await arrow.isVisible(),"Mobile gallery navigation arrow must be visible");
    await arrow.click();
    await page.waitForFunction(before => {
      const node=document.querySelector(".gallery-counter");
      return node && node.textContent.trim()!==before;
    },initialCounter,{timeout:7000});
    const nextCounter=(await photoCounter.textContent()).trim();
    await page.locator(".gallery-main-zoom").click();
    await page.locator(".gallery-lightbox[open]").waitFor({state:"visible",timeout:8000});
    const zoomCounter=page.locator(".gallery-lightbox-controls span");
    const zoomBefore=(await zoomCounter.textContent()).trim();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(before => {
      const node=document.querySelector(".gallery-lightbox-controls span");
      return node && node.textContent.trim()!==before;
    },zoomBefore,{timeout:7000});
    const zoomAfter=(await zoomCounter.textContent()).trim();
    await page.screenshot({path:OUT+"/mobile-gallery-zoom.png",animations:"disabled"});
    await page.keyboard.press("Escape");
    await page.locator(".gallery-lightbox[open]").waitFor({state:"hidden",timeout:7000});
    record("mobile-gallery",{images,initialCounter,nextCounter,zoomBefore,zoomAfter});
    await page.setViewportSize({width:320,height:760});
    await page.waitForTimeout(250);
    const narrowProduct=await docWidth(page);
    assert(narrowProduct.document<=narrowProduct.viewport,"320px product page overflows "+JSON.stringify(narrowProduct));
    assert(await page.locator(".gallery-expand").isVisible(),"Mobile gallery zoom hint is missing");
    await page.screenshot({path:OUT+"/small-phone-product-320.png",animations:"disabled"});
    record("product-small-phone",{width:320,dimensions:narrowProduct,zoomHint:true});
    await page.setViewportSize({width:390,height:850});
    const add=page.getByRole("button",{name:"Додати в кошик"});
    assert(await add.isVisible(),"Add to cart not visible in product page");
    await add.click();
    await page.getByText("Додано в кошик.",{exact:false}).first().waitFor({timeout:10000});
    await goto(page,"/cart");
    const row=page.locator(".cart-line");
    await row.first().waitFor({timeout:20000});
    assert((await row.count())>=1,"Cart row missing after product add");
    await page.screenshot({path:OUT+"/mobile-cart.png",animations:"disabled"});
    const qty=page.locator(".cart-line .qty .data").first();
    const firstQty=Number((await qty.textContent()).trim());
    await page.getByRole("button",{name:"Більше"}).first().click();
    await page.waitForFunction(n => {
      const x=document.querySelector(".cart-line .qty .data");return x&&Number(x.textContent)>n;
    },firstQty,{timeout:12000});
    const secondQty=Number((await qty.textContent()).trim());
    assert(secondQty>firstQty,"Quantity did not increase");
    const cartDim=await docWidth(page);
    assert(cartDim.document<=cartDim.viewport,"Mobile cart overflow "+JSON.stringify(cartDim));

    // Inspect checkout layout and editable controls only. Deliberately DO NOT
    // submit the form or call the order endpoint with customer information.
    await goto(page,"/checkout");
    const form=page.locator(".checkout-form");
    await form.waitFor({state:"visible",timeout:8000});
    const confirm=page.getByRole("button",{name:"Підтвердити замовлення"});
    assert(await confirm.isVisible(),"Checkout confirmation button missing");
    const summary=page.locator(".checkout-summary-toggle");
    assert(await summary.isVisible(),"Mobile checkout summary toggle missing");
    await summary.click();
    assert.equal(await summary.getAttribute("aria-expanded"),"true");
    assert(await page.locator(".checkout-summary-items").isVisible(),"Order summary did not expand");
    await page.locator('input[type="radio"][name="carrier"]').nth(1).check();
    const city=page.locator('.checkout-form input[autocomplete="address-level2"]');
    assert(await city.isVisible(),"Ukrposhta city field missing");
    assert((await page.locator('input[type="radio"][name="payment"]').count())>=2,
      "Checkout is missing documented payment methods");
    const checkoutDim=await docWidth(page);
    assert(checkoutDim.document<=checkoutDim.viewport,"Mobile checkout overflow "+JSON.stringify(checkoutDim));
    await page.screenshot({path:OUT+"/mobile-checkout-readonly.png",animations:"disabled"});
    record("mobile-checkout-readonly",{summaryExpanded:true,carrier:"UKRPOSHTA",dims:checkoutDim,orderSubmitted:false});
    await page.setViewportSize({width:320,height:760});
    await page.waitForTimeout(250);
    const narrowCheckout=await docWidth(page);
    assert(narrowCheckout.document<=narrowCheckout.viewport,"320px checkout overflows "+JSON.stringify(narrowCheckout));
    assert(await confirm.isVisible(),"Confirmation button is missing at 320px");
    const deliveryNote=page.locator(".checkout-form p.muted.small").first();
    assert.equal(await deliveryNote.evaluate(el=>getComputedStyle(el).textAlign),"left",
      "Shipping note must remain left-aligned on narrow phone");
    await page.screenshot({path:OUT+"/small-phone-checkout-320.png",animations:"disabled"});
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({path:OUT+"/small-phone-checkout-320-top.png",animations:"disabled"});
    record("checkout-small-phone",{width:320,dims:narrowCheckout,orderSubmitted:false});
    await page.setViewportSize({width:390,height:850});

    // Return to cart and delete only browser-local state.
    await goto(page,"/cart");
    await page.locator(".cart-remove").first().click();
    await page.getByText("Кошик порожній.",{exact:false}).waitFor({timeout:10000});
    assert.equal(errors.length,0,"Client exceptions in checkout-related browsing: "+errors.join("; "));
    record("mobile-cart",{productLink,quantityBefore:firstQty,quantityAfter:secondQty,dims:cartDim});
  } finally {await context.close();}
}
(async()=>{
  await waitForMatchingPreview(BASE);
  const browser=await chromium.launch({headless:true});
  try{
    await auditMenu(browser,320);
    await auditMenu(browser,390);
    await auditMenu(browser,768);
    await auditMenu(browser,1440);
    await auditFiltersAndCart(browser);
  }finally{await browser.close();}
  console.log("STAGING_INTERACTIONS_PASS "+JSON.stringify(report));
})().catch(e=>{
  report.errors.push(String(e.stack||e));
  console.error("STAGING_INTERACTIONS_FAILED "+String(e.stack||e));
  process.exitCode=1;
}).finally(()=>{
  fs.writeFileSync(OUT+"/report.json",JSON.stringify(report,null,2));
});
