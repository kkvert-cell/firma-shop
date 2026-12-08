// Component interaction smoke test in an isolated about:blank Chromium page.
// Runs the actual candidate ProductGallery code; no website requests or DB.
const {chromium}=require("playwright");
const fs=require("node:fs");
const assert=require("node:assert/strict");
const bundle="test-results/desktop-product/gallery-browser.js";
if(!fs.existsSync(bundle))throw Error("Gallery browser bundle not generated");
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const exceptions=[];page.on("pageerror",e=>exceptions.push(e.message));
  await page.setContent('<!doctype html><html lang="uk"><body><div id="root"></div></body></html>');
  await page.addScriptTag({path:bundle});
  await page.locator(".gallery-thumbs button").first().waitFor();
  assert.equal(await page.locator(".gallery-thumbs button").count(),3);
  assert.equal(await page.locator('.gallery-thumbs button[aria-pressed="true"]').count(),1);
  await page.getByRole("button",{name:"Наступне фото"}).first().click();
  assert.equal(await page.locator('.gallery-thumbs button[aria-pressed="true"]').getAttribute("aria-label"),"Фото 2 з 3");
  await page.getByRole("button",{name:"Збільшити фото товару: Тестер"}).click();
  assert.equal(await page.locator("dialog").evaluate(e=>e.open),true,"Zoom dialog did not open");
  await page.locator("dialog").getByRole("button",{name:"Наступне фото"}).click();
  assert.equal((await page.locator("dialog [aria-live=polite]").innerText()).trim(),"3 / 3");
  await page.keyboard.press("Escape");
  await page.waitForFunction(()=>!document.querySelector("dialog")?.open);
  assert.equal(await page.locator("dialog").evaluate(e=>e.open),false,"Escape failed to close dialog");
  await page.locator('.gallery-thumbs button[aria-label="Фото 1 з 3"]').click();
  assert.equal(await page.locator('.gallery-thumbs button[aria-pressed="true"]').getAttribute("aria-label"),"Фото 1 з 3");
  assert.deepEqual(exceptions,[]);
  console.log("GALLERY_INTERACTIONS_PASS thumbnails=3 arrows=yes zoom=yes Escape=yes");
 }finally{await browser.close();}
})().catch(e=>{console.error("GALLERY_INTERACTIONS_FAIL",e.stack||e);process.exitCode=1;});
