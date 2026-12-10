// Read-only synthetic mobile audit for the ISOLATED Firma SHOP Preview.
// This is a Chrome lab comparison, NOT real-user Core Web Vitals.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { waitForMatchingPreview } = require("../smoke/preview-ready.cjs");
const BASE = "https://integration-responsive-storefront-design-2026-12-08-firma-shop.kkvert.workers.dev";
const OUT = "test-results/mobile-perf";
fs.mkdirSync(OUT, { recursive:true });
const report = {
  site:"Firma SHOP Preview", testedAt:new Date().toISOString(),
  network:{name:"synthetic mobile 4G",latencyMs:150,downloadMbps:1.6,uploadMbps:0.75,cpuSlowdown:4},
  runs:[]
};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function measure(browser, options) {
  const key=options.key, path=options.path, simulateOld=!!options.simulateOld;
  const context=await browser.newContext({
    viewport:{width:390,height:844},deviceScaleFactor:2,
    isMobile:true,hasTouch:true,locale:"uk-UA",reducedMotion:"reduce"
  });
  const page=await context.newPage();
  const errors=[],failed=[];
  page.on("pageerror", e=>errors.push(e.message.slice(0,180)));
  page.on("requestfailed", r=>failed.push({
    type:r.resourceType(),
    host:new URL(r.url()).hostname,
    path:new URL(r.url()).pathname.slice(0,180),
    error:r.failure()?.errorText
  }));
  await page.addInitScript(()=>{
    const d={lcpMs:null,lcpElement:null,cls:0,longTasks:0};
    window.__firmaLab=d;
    try {
      new PerformanceObserver(list=>{
        for(const entry of list.getEntries()) {
          d.lcpMs=Math.round(entry.startTime);
          const el=entry.element;
          d.lcpElement=el ? el.tagName.toLowerCase() + (typeof el.className==="string" ? "."+el.className.slice(0,80).replace(/\s+/g,".") : "") : "unknown";
        }
      }).observe({type:"largest-contentful-paint",buffered:true});
    } catch(_) {}
    try {
      new PerformanceObserver(list=>{
        for(const entry of list.getEntries()) if(!entry.hadRecentInput)d.cls+=entry.value;
      }).observe({type:"layout-shift",buffered:true});
    } catch(_) {}
    try {
      new PerformanceObserver(list=>{
        for(const entry of list.getEntries())d.longTasks+=entry.duration;
      }).observe({type:"longtask",buffered:true});
    } catch(_) {}
  });

  let rewrites=0;
  if(simulateOld) {
    await page.route("https://images.prom.ua/**",route=>{
      const u=new URL(route.request().url());
      if(/^\/[A-Za-z0-9_-]{16,}=\/\d+_w\d+_h\d+_/.test(u.pathname)) {
        u.pathname=u.pathname.replace(/(\d+)_w\d+_h\d+_/,"$1_");
        rewrites++;
        return route.continue({url:u.toString()});
      }
      return route.continue();
    });
  }
  const cdp=await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled",{cacheDisabled:true});
  await cdp.send("Network.emulateNetworkConditions",{
    offline:false,latency:150,downloadThroughput:200000,uploadThroughput:93750,connectionType:"cellular4g"
  });
  await cdp.send("Emulation.setCPUThrottlingRate",{rate:4});
  const inflight=new Map();
  const counts={totalBytes:0,promPhotoBytes:0,promPhotoRequests:0,documentBytes:0,scriptBytes:0,cssBytes:0};
  cdp.on("Network.requestWillBeSent",p=>inflight.set(p.requestId,{url:p.request.url,type:p.type}));
  cdp.on("Network.loadingFinished",p=>{
    const req=inflight.get(p.requestId);if(!req)return;
    const n=Math.round(p.encodedDataLength||0);
    counts.totalBytes+=n;
    if(req.url.startsWith("https://images.prom.ua/")) {counts.promPhotoBytes+=n;counts.promPhotoRequests++;}
    if(req.type==="Document")counts.documentBytes+=n;
    if(req.type==="Script")counts.scriptBytes+=n;
    if(req.type==="Stylesheet")counts.cssBytes+=n;
    inflight.delete(p.requestId);
  });
  cdp.on("Network.loadingFailed",p=>inflight.delete(p.requestId));
  try {
    const started=Date.now();
    const resp=await page.goto(BASE+path,{waitUntil:"domcontentloaded",timeout:60000});
    assert.equal(resp?.status(),200,key+" HTTP 200 expected");
    await wait(9000);
    const timing=await page.evaluate(()=>{
      const nav=performance.getEntriesByType("navigation")[0];
      const fcp=performance.getEntriesByName("first-contentful-paint")[0];
      const visible=[...document.querySelectorAll("img")].filter(i=>{
        const r=i.getBoundingClientRect();
        return r.bottom>0 && r.top<innerHeight && r.left<innerWidth && r.right>0;
      });
      return {
        title:document.title.slice(0,100),
        ttfbMs:nav?Math.round(nav.responseStart):null,
        domContentLoadedMs:nav?Math.round(nav.domContentLoadedEventEnd):null,
        fcpMs:fcp?Math.round(fcp.startTime):null,
        lcpMs:window.__firmaLab?.lcpMs??null,
        lcpElement:window.__firmaLab?.lcpElement??null,
        cls:Number((window.__firmaLab?.cls||0).toFixed(4)),
        longTaskMs:Math.round(window.__firmaLab?.longTasks||0),
        viewportWidth:innerWidth,documentWidth:document.documentElement.scrollWidth,
        firstFoldImages:visible.length,
        firstFoldLoaded:visible.filter(i=>i.complete&&i.naturalWidth>0).length,
        firstFoldPending:visible.filter(i=>!i.complete).length,
        firstFoldBroken:visible.filter(i=>i.complete&&i.naturalWidth===0).length,
        firstFoldOriginalFallback:visible.filter(i=>i.dataset.imageSource==="original").length,
        h1:[...document.querySelectorAll("h1")].map(h=>h.innerText.slice(0,90))
      };
    });
    await page.screenshot({path:OUT+"/"+key+".png",animations:"disabled"});
    const entry=Object.assign({
      key,path,mode:simulateOld?"simulated-before":"optimized",
      durationMeasuredMs:Date.now()-started
    },timing,counts,{
      rewrittenSignedPhotos:rewrites,
      requestFailedCount:failed.length,
      failedTypes:[...new Set(failed.map(f=>f.type+":"+f.host))].slice(0,8),
      // Request query strings are deliberately omitted (no customer data in logs).
      failedDetails:failed.slice(0,30).map(f=>({type:f.type,host:f.host,path:f.path,error:f.error})),
      jsErrors:errors.slice(0,6)
    });
    assert(entry.documentWidth<=entry.viewportWidth+1,key+": horizontal overflow");
    assert(entry.h1.length>0,key+": no h1");
    assert.equal(entry.firstFoldBroken,0,key+": broken first-screen image");
    assert.equal(entry.jsErrors.length,0,key+": JavaScript exceptions");
    report.runs.push(entry);
    console.log("FIRMA_MOBILE_CASE "+JSON.stringify(entry));
  } finally {await context.close();}
}
(async()=>{
  await waitForMatchingPreview(BASE);
  const browser=await chromium.launch({headless:true});
  try {
    // A/B/B/A order mitigates (but does not eliminate) time-dependent CDN variance.
    // Previous image behavior is simulated by rewriting sized SIGNED URLs to originals.
    await measure(browser,{key:"home-before-1",path:"/",simulateOld:true});
    await measure(browser,{key:"home-optimized-1",path:"/"});
    await measure(browser,{key:"home-optimized-2",path:"/"});
    await measure(browser,{key:"home-before-2",path:"/",simulateOld:true});
    await measure(browser,{key:"catalog-mobile",path:"/catalog"});
    await measure(browser,{key:"product-mobile",path:"/product/p1669135757-nabor-elektricheskij-payalnik"});
  } finally {await browser.close();}
  fs.writeFileSync(OUT+"/report.json",JSON.stringify(report,null,2));
  console.log("FIRMA_MOBILE_PERF_REPORT "+JSON.stringify(report));
  console.log("FIRMA_MOBILE_PERF_PASS");
})().catch(err=>{
  fs.writeFileSync(OUT+"/report.json",JSON.stringify(Object.assign({},report,{error:String(err)}),null,2));
  console.error("FIRMA_MOBILE_PERF_FAILED",err.stack||String(err));
  process.exitCode=1;
});
