// Read-only checks against the actual Cloudflare Preview of this PR.
// Do not contact production for visual screenshots; no order submission.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
const BASE=process.env.HOLIDAY_PREVIEW_URL;
if(!BASE||!/^https:\/\/[a-z0-9.-]+\.workers\.dev\/?$/i.test(BASE))throw Error("Missing safe workers.dev HOLIDAY_PREVIEW_URL");
const origin=BASE.replace(/\/$/,"");
const event=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,"utf8"));
const expected=event?.pull_request?.head?.sha;
if(!/^[a-f0-9]{40}$/i.test(expected||""))throw Error("Missing PR head SHA");
const themes=["frost","pine","lights"];
const widths=[320,390,768,1024,1440,1920];
fs.mkdirSync("test-results/holiday-preview-live",{recursive:true});
async function ready(){
 for(let attempt=1;attempt<=24;attempt++){
  let description="unavailable";
  try{
    const r=await fetch(origin+"/",{method:"HEAD",cache:"no-store",signal:AbortSignal.timeout(12000)});
    const actual=r.headers.get("x-firma-preview-commit");
    description="HTTP "+r.status+" SHA "+actual;
    if(r.status===200&&actual===expected.toLowerCase()){
      assert((r.headers.get("x-robots-tag")||"").includes("noindex"),"Preview must be noindex");
      console.log("HOLIDAY_PREVIEW_COMMIT_MATCH "+JSON.stringify({expected,actual,attempt}));
      return;
    }
  }catch(e){description=String(e?.message||e);}
  console.log("HOLIDAY_PREVIEW_NOT_READY "+JSON.stringify({attempt,description}));
  if(attempt<24)await new Promise(r=>setTimeout(r,8000));
 }
 throw Error("Cloudflare Preview not deployed at the expected isolated branch URL, or wrong commit SHA");
}
(async()=>{
 await ready();
 const browser=await chromium.launch({headless:true});
 const records=[];
 try {
  for(const width of widths){
   const context=await browser.newContext({viewport:{width,height:900},reducedMotion:"reduce"});
   const page=await context.newPage();
   const errors=[];
   page.on("pageerror",e=>errors.push(String(e)));
   try{
    const response=await page.goto(origin+"/?holiday=frost",{waitUntil:"domcontentloaded",timeout:45000});
    assert.equal(response?.status(),200,"Homepage HTTP "+width);
    await page.locator(".holiday-preview-shell[data-holiday-ready='true']").waitFor({timeout:16000});
    assert(await page.locator(".home-main .hero-banner h1").isVisible(),"Missing real homepage hero");
    assert(await page.locator(".home-categories .group-card").count()>=2,"Staging categories absent");
    assert.equal(await page.locator(".frost-hero-scene svg").count(),1,"Frost illustration must be inline SVG");
    assert.equal(await page.locator(".holiday-preview-choice").count(),4);
    for(const theme of themes){
      const text={"frost":"Срібний іній","pine":"Хвоя і золото","lights":"Святкові вогники"}[theme];
      await page.getByRole("button",{name:new RegExp(text)}).click();
      const result=await page.evaluate(()=>{
        const el=document.documentElement,hero=document.querySelector(".home-main .hero-banner");
        return {width:innerWidth,documentWidth:el.scrollWidth,theme:el.dataset.holidayTheme,
          ribbon:!!document.querySelector(".holiday-ribbon"),heading:!!hero?.querySelector("h1"),
          heroBackground:hero?getComputedStyle(hero).backgroundImage:"",
          errorCards:document.querySelectorAll(".empty-state").length,
          bannerImages:document.querySelectorAll(".holiday-ribbon img").length};
      });
      assert.equal(result.theme,theme,"Theme update failed");
      assert(result.documentWidth<=width+1,"Horizontal overflow "+JSON.stringify(result));
      assert(result.heroBackground.includes("gradient"),"Seasonal hero style missing");
      assert.equal(result.bannerImages,0,"Seasonal assets must be CSS-only");
      if(theme==="frost"){
        assert(await page.locator(".frost-ribbon-garland svg").count()===0 || await page.locator(".frost-ribbon-garland").count()===1,"Frost garland missing");
        assert.equal(await page.locator(".frost-ribbon-badge").count(),1,"Frost holiday badge missing");
        const decor=await page.locator(".frost-hero-scene").evaluate(el=>({display:getComputedStyle(el).display,pointer:getComputedStyle(el).pointerEvents}));
        assert.equal(decor.display,"block");assert.equal(decor.pointer,"none");
      } else {
        assert.equal(await page.locator(".frost-ribbon-badge").count(),0,"Frost badge must not leak into other themes");
      }
      if([390,1440].includes(width))await page.screenshot({path:"test-results/holiday-preview-live/"+width+"-"+theme+"-home.png",fullPage:false});
      records.push(result);
    }
    const catalog=await page.goto(origin+"/catalog",{waitUntil:"domcontentloaded",timeout:45000});
    assert.equal(catalog?.status(),200,"Preview catalog unavailable");
    await page.locator(".holiday-preview-shell[data-holiday-ready='true']").waitFor();
    assert.equal(await page.locator("html").getAttribute("data-holiday-theme"),"lights");
    const links=await page.locator(".group-card-main").evaluateAll(nodes=>nodes.map(n=>new URL(n.href).pathname));
    assert(links.length>=2,"Catalog category links missing");
    const category=await page.goto(origin+links[0],{waitUntil:"domcontentloaded",timeout:45000});
    assert.equal(category?.status(),200,"Category must open");
    const dims=await page.evaluate(()=>({viewport:innerWidth,width:document.documentElement.scrollWidth}));
    assert(dims.width<=width+1,"Category overflow "+JSON.stringify(dims));
    if([390,1440].includes(width))await page.screenshot({path:"test-results/holiday-preview-live/"+width+"-category.png",fullPage:false});
    assert.deepEqual(errors,[],"Browser JS errors at width "+width);
   } finally {await context.close();}
  }
  fs.writeFileSync("test-results/holiday-preview-live/results.json",JSON.stringify(records,null,2));
  console.log("HOLIDAY_PREVIEW_LIVE_PASS "+JSON.stringify({widths,styles:themes,homepageScenarios:records.length,noRealOrders:true}));
 }finally{await browser.close();}
})().catch(e=>{console.error("HOLIDAY_PREVIEW_LIVE_FAIL "+(e?.stack||e));process.exitCode=1;});
