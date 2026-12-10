const { chromium } = require("playwright");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const output="test-results/responsive-integration";
fs.mkdirSync(output,{recursive:true});
const css=fs.readFileSync("src/app/globals.css","utf8");
const bundle=fs.readFileSync(output+"/fixtures.js","utf8");
const widths=[390,768,1024,1440,1920];
const results=[];
async function measure(page){
 return page.evaluate(()=>{
  const docW=document.documentElement.scrollWidth;
  const bounds=sel=>{const el=document.querySelector(sel);if(!el)return null;const b=el.getBoundingClientRect();return {x:Math.round(b.left),y:Math.round(b.top+scrollY),w:Math.round(b.width),h:Math.round(b.height)};};
  const visible=el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(el).display!=="none";};
  return {
   docW, buy:bounds("#fixture-product .add-btn"),price:bounds("#fixture-product .pdp-price-main"),
   gallery:bounds("#fixture-product .gallery-main"),benefits:bounds("#fixture-product .pdp-benefits"),
   summary:bounds("#fixture-product .pdp-summary"),details:bounds("#fixture-product .pdp-details"),
   visibleCategories:[...document.querySelectorAll("#fixture-catalog .sub-tile")].filter(visible).length,
   categoryCount:document.querySelectorAll("#fixture-catalog .sub-tile").length,
   mobileToggleVisible:[...document.querySelectorAll("#fixture-catalog .category-subnav-toggle")].some(visible),
   desktopToggleVisible:[...document.querySelectorAll("#fixture-catalog .catalog-sub-toggle")].some(visible),
   priceCount:document.querySelectorAll("#fixture-product .pdp-price-main").length,
   buyCount:document.querySelectorAll("#fixture-product .add-btn").length,
   stockCount:document.querySelectorAll("#fixture-product .pdp-summary > .pdp-purchase-panel > .stock-in").length,
   imageCount:document.querySelectorAll("#fixture-product .gallery-thumbs button").length,
   jumpLinksVisible:[...document.querySelectorAll("#fixture-product .pdp-jump-links")].some(visible)
  };
 });
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of widths){
   const context=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:1});
   const page=await context.newPage();
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   try{
    await page.setContent('<!doctype html><html lang="uk"><meta charset="utf-8"><body><div id="react-root"></div></body></html>');
    await page.addStyleTag({content:css});
    await page.addScriptTag({content:bundle});
    await page.locator("#fixture-catalog .sub-tile").first().waitFor();
    await page.locator("#fixture-product .gallery-thumbs button").first().waitFor();
    const start=await measure(page);
    assert.equal(start.docW<=width,true,"Horizontal overflow at "+width+": "+JSON.stringify(start));
    assert.equal(start.categoryCount,27);
    assert.equal(start.buyCount,1,"Must not duplicate AddToCart");
    assert.equal(start.priceCount,1,"Must not duplicate price");
    assert.equal(start.stockCount,1,"Must not duplicate availability");
    assert.equal(start.imageCount,3,"Actual gallery component failed");
    if(width<=760){
      assert.equal(start.visibleCategories,6,"Mobile should initially show 6 subcategories");
      assert.equal(start.mobileToggleVisible,true);
      assert.equal(start.desktopToggleVisible,false);
      assert(start.price.y<start.buy.y && start.buy.y<start.gallery.y && start.gallery.y<start.benefits.y,
        "Mobile order must be price -> buy -> gallery -> benefits: "+JSON.stringify(start));
      assert.equal(start.jumpLinksVisible,false,"Mobile jump links must not create fifth grid row");
      await page.locator(".category-subnav-toggle").click();
      assert.equal((await measure(page)).visibleCategories,27,"Mobile expand failed");
      await page.locator(".category-subnav-toggle").click();
      assert.equal((await measure(page)).visibleCategories,6,"Mobile collapse failed");
    } else if(width>=1024){
      assert.equal(start.visibleCategories,8,"Desktop should initially show 8 subcategories");
      assert.equal(start.mobileToggleVisible,false);
      assert.equal(start.desktopToggleVisible,true);
      assert(start.gallery.x<start.price.x && start.gallery.w>280,
        "Desktop gallery and price must be side-by-side: "+JSON.stringify(start));
      assert(start.buy.y<850,"Purchase button must be within first desktop screen");
      await page.locator(".catalog-sub-toggle").click();
      assert.equal((await measure(page)).visibleCategories,27,"Desktop expand failed");
      await page.locator(".catalog-sub-toggle").click();
      assert.equal((await measure(page)).visibleCategories,8,"Desktop collapse failed");
    } else {
      assert.equal(start.visibleCategories,27,"Tablet must show all links");
      assert.equal(start.mobileToggleVisible,false);
      assert.equal(start.desktopToggleVisible,false);
    }
    await page.locator("#fixture-product .gallery-main-zoom").click();
    assert.equal(await page.locator("dialog").evaluate(e=>e.open),true,"Native gallery zoom failed");
    await page.keyboard.press("Escape");
    await page.waitForFunction(()=>!document.querySelector("dialog")?.open);
    assert.deepEqual(errors,[],"Client JS errors");
    await page.screenshot({path:output+"/"+width+"-combined.png",animations:"disabled"});
    results.push({width,...start});
    console.log("RESPONSIVE_INTEGRATION "+JSON.stringify({width,docW:start.docW,categories:start.visibleCategories,priceY:start.price.y,buyY:start.buy.y,galleryY:start.gallery.y,benefitsY:start.benefits.y}));
   }finally{await context.close();}
  }
 }finally{await browser.close();}
 fs.writeFileSync(output+"/metrics.json",JSON.stringify(results,null,2));
})().catch(e=>{console.error("RESPONSIVE_INTEGRATION_FAIL",e.stack||e);process.exitCode=1;});
