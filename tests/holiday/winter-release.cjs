// Read-only production-release guard for the selected winter theme.
// Runs against local Next.js /cart (no database or real orders).
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
const BASE=process.env.LOCAL_SITE_URL||"http://127.0.0.1:3000";
const WIDTHS=[320,390,768,1024,1440,1920];
const out="test-results/winter-release";
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true});
 const results=[];
 try{
  for(const width of WIDTHS){
   const context=await browser.newContext({viewport:{width,height:850},reducedMotion:"reduce"});
   const page=await context.newPage();
   const errors=[];
   page.on("pageerror",e=>errors.push(e.message));
   try{
    // Query from old experiment MUST NOT disable seasonal production styling.
    const response=await page.goto(BASE+"/cart?holiday=original",{waitUntil:"domcontentloaded",timeout:40000});
    assert.equal(response?.status(),200,"Cart HTTP");
    assert.equal(await page.locator("html").getAttribute("data-holiday-theme"),"frost","Winter theme must be SSR, not client-only");
    assert.equal(await page.locator(".holiday-preview-toolbar").count(),0,"Old experiment switcher must not ship");
    assert.equal(await page.locator(".holiday-preview-choice").count(),0,"No selectable alternate themes");
    assert.equal(await page.locator(".holiday-ribbon").count(),1,"Server holiday ribbon absent");
    assert(await page.locator('.holiday-ribbon a[href="/catalog"]').isVisible(),"Catalog CTA absent");
    assert(await page.locator(".frost-footer-wish").isVisible(),"Winter footer absent");
    assert.equal(await page.locator(".frost-footer-ornament").count(),2,"Wrong number of silver ornaments");
    assert.equal(await page.locator(".frost-footer-branches").count(),0,"Old wireframe needles still present");
    const computed=await page.evaluate(()=>{
      const html=document.documentElement,footer=document.querySelector(".site-footer");
      return {width:innerWidth,documentWidth:html.scrollWidth,
        background:getComputedStyle(document.body).backgroundImage,
        footerBackground:getComputedStyle(footer).backgroundImage,
        ribbonHeight:document.querySelector(".holiday-ribbon").getBoundingClientRect().height};
    });
    assert(computed.documentWidth<=width+1,"Horizontal overflow "+JSON.stringify(computed));
    assert(computed.background.includes("gradient")&&computed.footerBackground.includes("gradient"),"Winter CSS not applied");
    assert(computed.ribbonHeight>30,"Ribbon looks collapsed");
    if(width===390||width===1440){
      await page.locator(".frost-footer-wish").scrollIntoViewIfNeeded();
      await page.screenshot({path:out+"/"+width+"-release-footer.png"});
    }
    assert.deepEqual(errors,[],"Client errors at "+width);
    results.push({width,documentWidth:computed.documentWidth,passed:true});
   }finally{await context.close();}
  }
  fs.writeFileSync(out+"/results.json",JSON.stringify(results,null,2));
  console.log("WINTER_RELEASE_PASS "+JSON.stringify({widths:WIDTHS,previewSwitcher:false,serverRendered:true,noOrders:true}));
 }finally{await browser.close();}
})().catch(e=>{console.error("WINTER_RELEASE_FAIL "+(e?.stack||e));process.exitCode=1;});
