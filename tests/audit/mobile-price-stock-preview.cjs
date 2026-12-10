// Verify mobile price / stock styling on the actual isolated Cloudflare Preview.
// Public GET navigation only. No checkout submissions, production writes or logins.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
const {waitForMatchingPreview}=require("../smoke/preview-ready.cjs");
const BASE=process.env.MOBILE_PRICE_PREVIEW_URL;
if(!BASE||!/^https:\/\/[a-z0-9.-]+\.workers\.dev\/?$/i.test(BASE))throw Error("Missing isolated Cloudflare Preview URL");
const origin=BASE.replace(/\/$/,"");
const widths=[320,375,390,430,760,768,1024];
const dir="test-results/mobile-price-stock";
fs.mkdirSync(dir,{recursive:true});
(async()=>{
 await waitForMatchingPreview(origin,{retries:24,pauseMs:9000});
 const browser=await chromium.launch({headless:true});
 const results=[];
 try{
   // Find an actual priced and available seeded test product.
   const lookup=await browser.newPage();
   const res=await lookup.goto(origin+"/search?q=ANENG",{waitUntil:"domcontentloaded",timeout:40000});
   assert.equal(res?.status(),200,"Staging ANENG search");
   const href=await lookup.locator("a.product-card:has(.stock-in):has(.price-row .price)").first().getAttribute("href",{timeout:15000});
   assert(href&&href.startsWith("/product/"),"No buyable ANENG seeded product");
   await lookup.close();
   for(const width of widths){
     const ctx=await browser.newContext({viewport:{width,height:850},deviceScaleFactor:1,reducedMotion:"reduce"});
     const page=await ctx.newPage();
     const errors=[];page.on("pageerror",e=>errors.push(e.message));
     try{
       const r=await page.goto(origin+href,{waitUntil:"domcontentloaded",timeout:45000});
       assert.equal(r?.status(),200,"PDP status at "+width);
       const panel=page.locator(".product-detail-page .pdp-purchase-panel");
       const price=panel.locator(".pdp-price-main");
       const availability=panel.locator("p.stock-in, p.stock-out");
       await panel.waitFor({state:"visible",timeout:15000});
       await price.waitFor({state:"visible"});
       await availability.waitFor({state:"visible"});
       // Preview HTML may reach an edge before the latest CSS asset is ready.
       // Wait for final computed styling, not just DOM visibility.
       if(width<=760){
         const styled=await page.waitForFunction(() => {
           const el=document.querySelector(".product-detail-page .pdp-purchase-panel");
           return !!el && getComputedStyle(el).display==="flex";
         },null,{timeout:16000}).then(()=>true).catch(()=>false);
         if(!styled){
           const report=await page.evaluate(()=>({
             theme:document.documentElement.dataset.holidayTheme,
             panelDisplay:getComputedStyle(document.querySelector(".pdp-purchase-panel")).display,
             styleSheets:[...document.styleSheets].map(s=>s.href||"inline"),
             documentWidth:document.documentElement.scrollWidth,
           }));
           throw Error("Mobile CSS not active: "+JSON.stringify(report));
         }
       }
       const data=await page.evaluate(()=>{
         const panel=document.querySelector(".product-detail-page .pdp-purchase-panel");
         const price=panel.querySelector(".pdp-price-main");
         const stock=panel.querySelector("p.stock-in, p.stock-out");
         const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right};};
         const c=getComputedStyle(panel),pc=getComputedStyle(price);
         return {viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,
           panel:rect(panel),price:rect(price),stock:rect(stock),
           paddingLeft:parseFloat(c.paddingLeft),layout:c.display,
           priceText:price.textContent.trim(),stockText:stock.textContent.trim(),
           fontSize:parseFloat(pc.fontSize),sale:!!panel.querySelector(".sale-period")};
       });
       assert(data.documentWidth<=width+1,"Horizontal page overflow "+JSON.stringify(data));
       assert(data.priceText.includes("₴"),"Price missing hryvnia currency");
       assert(data.stockText.length>0,"Stock availability text missing");
       if(width<=760){
         assert.equal(data.layout,"flex","Compact layout not active at "+width);
         assert(data.panel.height<=(data.sale?210:118),"Mobile price/stock panel too tall "+JSON.stringify(data));
         assert(data.paddingLeft>=10,"Price touches frame "+JSON.stringify(data));
         assert(data.price.x>=data.panel.x+9,"Price not padded "+JSON.stringify(data));
         assert(data.stock.x>=data.panel.x+8,"Stock not padded "+JSON.stringify(data));
         assert(data.stock.right<=data.panel.right+2,"Stock clipped "+JSON.stringify(data));
         if(data.stock.y>=data.price.bottom)assert(data.stock.y-data.price.bottom<=24,"Price and stock separated by a large blank gap "+JSON.stringify(data));
       }else{
         assert(data.layout!=="flex","Desktop/tablet product panel should preserve previous layout");
       }
       assert.deepEqual(errors,[],"Page errors at "+width);
       if([320,390,760,1024].includes(width)){
         await panel.screenshot({path:dir+"/"+width+"-price-stock.png"});
         await page.screenshot({path:dir+"/"+width+"-full-context.png",fullPage:false});
       }
       console.log("PRICE_STOCK_PASS "+JSON.stringify(data));
       results.push(data);
     }finally{await ctx.close();}
   }
   fs.writeFileSync(dir+"/results.json",JSON.stringify({product:href,results},null,2));
   console.log("MOBILE_PRICE_STOCK_PREVIEW_PASS "+JSON.stringify({widths,product:href,ordersSubmitted:false}));
 }finally{await browser.close();}
})().catch(e=>{console.error("MOBILE_PRICE_STOCK_PREVIEW_FAIL "+(e?.stack||e));process.exitCode=1;});
