// CSS-only menu redesign on the *actual* branch Cloudflare Preview.
// Read-only GETs. Never submit orders, access admin, or modify Supabase.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
const {waitForMatchingPreview}=require("../smoke/preview-ready.cjs");
const BASE=process.env.FROST_MENU_PREVIEW_URL;
if(!BASE||!/^https:\/\/[a-z0-9.-]+\.workers\.dev\/?$/i.test(BASE))throw Error("Unsafe or missing Cloudflare Preview URL");
const origin=BASE.replace(/\/$/,"");
const widths=[320,390,768,1024,1440,1920];
const output="test-results/frost-menu";
fs.mkdirSync(output,{recursive:true});
(async()=>{
  await waitForMatchingPreview(origin,{retries:24,pauseMs:8000});
  const browser=await chromium.launch({headless:true});
  const results=[];
  try{
    for(const width of widths){
      const context=await browser.newContext({viewport:{width,height:900},reducedMotion:"reduce"});
      const page=await context.newPage();
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      try{
        const response=await page.goto(origin+"/",{waitUntil:"domcontentloaded",timeout:45000});
        assert.equal(response?.status(),200,"Preview homepage should be HTTP 200");
        assert.equal(await page.locator("html").getAttribute("data-holiday-theme"),"frost","Seasonal CSS must be active in preview");
        // Next.js server-renders the header before event handlers hydrate.
        // An early click can be ignored; verify the menu actually opens.
        await page.waitForLoadState("networkidle",{timeout:11000}).catch(()=>{});
        const modal=page.locator(".cat-menu-panel");
        for(let attempt=0;attempt<4;attempt++){
          if(await modal.count()===0)await page.locator(".cat-menu-btn").click();
          if(await modal.waitFor({state:"visible",timeout:3500}).then(()=>true).catch(()=>false))break;
        }
        await modal.waitFor({state:"visible",timeout:1000});
        assert.equal(await modal.getAttribute("aria-modal"),"true");
        // The server can hydrate before the current CSS chunk finishes loading.
        // Do not confuse a transient unstyled menu with its final appearance.
        const styled=await page.waitForFunction(() => {
          const el=document.querySelector(".cat-menu-panel");
          return !!el && getComputedStyle(el).backgroundImage.includes("gradient");
        },null,{timeout:20000}).then(()=>true).catch(()=>false);
        if(!styled){
          const diagnostics=await page.evaluate(()=>{
            const el=document.querySelector(".cat-menu-panel");
            return {theme:document.documentElement.dataset.holidayTheme,
              html:el?.outerHTML.slice(0,360),
              panelCSS:getComputedStyle(el).cssText,
              panelBG:getComputedStyle(el).background,
              panelBGImage:getComputedStyle(el).backgroundImage,
              sheets:[...document.styleSheets].map(s=>s.href||"inline")};
          });
          console.error("FROST_MENU_STYLE_DIAGNOSTICS "+JSON.stringify(diagnostics));
          await page.screenshot({path:output+"/"+width+"-unstyled-debug.png",fullPage:false});
          throw Error("Preview menu CSS did not apply after 20 seconds");
        }
        const actual=await page.evaluate(()=>{
          const $=s=>document.querySelector(s);
          const panel=$(".cat-menu-panel"),group=$(".cat-menu-groups"),foot=$(".cat-menu-foot"),tile=$(".cat-menu-tile");
          const top=$(".cat-menu-top"),hero=$(".cat-menu-hero");
          const css=e=>({background:getComputedStyle(e).backgroundImage,
            color:getComputedStyle(e).color,border:getComputedStyle(e).borderTopColor});
          return {width:innerWidth,docWidth:document.documentElement.scrollWidth,
            panel:css(panel),group:css(group),foot:css(foot),
            hero:hero?css(hero):null,tile:tile?css(tile):null,
            mobileTop:top?{display:getComputedStyle(top).display,
              background:getComputedStyle(top).backgroundImage,
              snowflake:getComputedStyle(top,"::after").content}:null,
            footerNote:!!$(".cat-menu-count-note"),
            groupCount:document.querySelectorAll(".cat-menu-group").length,
            tileCount:document.querySelectorAll(".cat-menu-tile").length};
        });
        assert(actual.docWidth<=width+1,"Horizontal overflow "+JSON.stringify(actual));
        assert(actual.panel.background.includes("gradient"),"Frost styling absent from modal");
        assert(actual.group.background.includes("gradient"),"Frost styling absent from left category list");
        assert(actual.foot.background.includes("gradient"),"Frost styling absent from count-note footer");
        assert(actual.groupCount>=2,"No staging categories");
        assert(actual.footerNote,"Inventory count explanation missing");
        if(width>=900){
          assert(actual.hero?.background.includes("gradient"),"Desktop winter hero absent");
          assert(actual.tile?.background.includes("gradient"),"Desktop winter subgroup tiles absent");
          assert(actual.tileCount>0,"No seeded subgroup tiles");
          const first=await page.locator(".cat-menu-hero-text strong").textContent();
          await page.locator(".cat-menu-group").nth(1).hover();
          await page.waitForTimeout(280);
          const changed=await page.locator(".cat-menu-hero-text strong").textContent();
          assert.notEqual(changed,first,"Desktop hover must switch preview group");
          assert(await page.locator(".cat-menu-tile").count()>0,"Desktop subgroups disappeared");
        }else{
          assert(actual.mobileTop?.background.includes("gradient"),"Mobile winter menu header absent");
          assert(actual.mobileTop?.snowflake.includes("❄"),"Mobile snowflake absent");
          assert(await page.locator(".cat-menu-close").isVisible(),"Mobile close button hidden");
          const row=page.locator(".cat-menu-groups > li:has(.cat-menu-chev)").first();
          assert(await row.count()>0,"Mobile accordion groups absent");
          const arrow=row.locator(".cat-menu-chev");
          await arrow.click();
          assert.equal(await arrow.getAttribute("aria-expanded"),"true");
          assert(await row.locator(".cat-menu-kids a").count()>0,"Mobile subgroups failed to expand");
          const kidsBackground=await row.locator(".cat-menu-kids").evaluate(el=>getComputedStyle(el).backgroundImage);
          assert(kidsBackground.includes("gradient"),"Winter coloring missing in expanded mobile submenu");
        }
        if([320,390,1024,1440].includes(width)){
          await page.screenshot({path:output+"/"+width+"-menu.png",fullPage:false});
        }
        if(width<900){
          await page.locator(".cat-menu-close").click();
        }else{
          await page.keyboard.press("Escape");
        }
        assert.equal(await page.locator(".cat-menu-panel").count(),0,"Menu did not close");
        assert.deepEqual(errors,[],"JS exceptions at "+width);
        console.log("FROST_MENU_WIDTH_PASS "+JSON.stringify(actual));
        results.push(actual);
      }finally{await context.close();}
    }
    fs.writeFileSync(output+"/report.json",JSON.stringify(results,null,2));
    console.log("FROST_MENU_PREVIEW_PASS "+JSON.stringify({widths,desktopAndMobile:true,menuOpenClose:true,ordersSubmitted:false}));
  }finally{await browser.close();}
})().catch(e=>{console.error("FROST_MENU_PREVIEW_FAIL "+(e?.stack||e));process.exitCode=1;});
