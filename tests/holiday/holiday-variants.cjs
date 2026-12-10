// Local Playwright comparison: styles and controls at required phone/tablet/desktop widths.
// The isolated local /cart route needs no real order/checkout submission or database writes.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");
const BASE = process.env.LOCAL_SITE_URL || "http://127.0.0.1:3000";
const LABELS = ["Без декору", "Срібний іній", "Хвоя і золото", "Святкові вогники"];
const THEMES = ["original", "frost", "pine", "lights"];
const WIDTHS = [320,390,768,1024,1440,1920];
fs.mkdirSync("test-results/holiday-preview", {recursive:true});
const checks = [];
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    for (const width of WIDTHS) {
      const context = await browser.newContext({viewport:{width,height:850},reducedMotion:"reduce"});
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror",err=>errors.push(String(err)));
      try {
        const response = await page.goto(BASE+"/cart?holiday=original",{waitUntil:"domcontentloaded",timeout:45000});
        assert.equal(response?.status(),200,"Local /cart must be available");
        await page.locator(".holiday-preview-shell[data-holiday-ready='true']").waitFor({timeout:12000});
        assert.equal(await page.locator(".holiday-preview-choice").count(),4);
        for (let i=0;i<THEMES.length;i++) {
          const theme = THEMES[i];
          const button=page.getByRole("button",{name:new RegExp(LABELS[i])});
          await button.click();
          const data = await page.evaluate(() => {
            const html=document.documentElement;
            const banner=document.querySelector(".holiday-ribbon");
            const active=[...document.querySelectorAll(".holiday-preview-choice[aria-pressed='true']")];
            return {
              width:innerWidth,documentWidth:html.scrollWidth,
              theme:html.dataset.holidayTheme||"original",
              ribbon:!!banner,ribbonImages:banner?.querySelectorAll("img").length||0,
              activeButtons:active.length,
              bodyBackground:getComputedStyle(document.body).backgroundImage,
              hasCatalogLink:!!banner?.querySelector('a[href="/catalog"]')
            };
          });
          assert.equal(data.theme,theme,"Theme not applied at width "+width);
          assert.equal(data.ribbon,theme!=="original","Ribbon mismatch: "+theme);
          assert.equal(data.activeButtons,1,"Expected exactly one selected option");
          assert(data.documentWidth<=width+1,"Horizontal overflow "+JSON.stringify(data));
          assert.equal(data.ribbonImages,0,"Seasonal decorations must not add images");
          if(theme==="frost") {
            assert.equal(await page.locator(".frost-hero-scene svg").count(),0,"Local cart must not render homepage artwork");
            assert.equal(await page.locator(".frost-ribbon-badge").count(),1,"Expected decorative frost badge");
          }
          if (theme!=="original") {
            assert(data.hasCatalogLink,"Holiday ribbon lost real catalog link");
            assert(data.bodyBackground.includes("gradient"),"Holiday CSS not applied");
          }
          assert.equal(new URL(page.url()).searchParams.get("holiday"),theme);
          if ([390,1440].includes(width)) {
            await page.screenshot({path:"test-results/holiday-preview/"+width+"-"+theme+".png",fullPage:false});
          }
          checks.push(data);
        }
        // Theme survives a normal navigation without a query parameter.
        await page.goto(BASE+"/cart",{waitUntil:"domcontentloaded",timeout:45000});
        await page.locator(".holiday-preview-shell[data-holiday-ready='true']").waitFor({timeout:12000});
        assert.equal(await page.locator("html").getAttribute("data-holiday-theme"),"lights");
        assert.deepEqual(errors,[],"Client JS errors at "+width);
      } finally { await context.close(); }
    }
    fs.writeFileSync("test-results/holiday-preview/report.json",JSON.stringify(checks,null,2));
    console.log("HOLIDAY_VARIANTS_PASS "+JSON.stringify({widths:WIDTHS,variants:THEMES,scenarios:checks.length,overflowErrors:0}));
  } finally { await browser.close(); }
})().catch(e=>{console.error("HOLIDAY_VARIANTS_FAIL "+(e?.stack||e));process.exitCode=1;});
