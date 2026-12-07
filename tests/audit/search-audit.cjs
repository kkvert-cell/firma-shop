// Firmashop search audit: read-only, isolated browser profiles. Does not change store data.
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const site = (process.env.SITE_URL || 'https://firmashop.com.ua').replace(/\/$/, '');
const samples = ['штанген', 'штангенциркуль 150', 'мультиметр', 'мултиметр', 'aneng', 'аненг', '150', 'викрутка', 'отвертка', 'шуруповерт'];
const report = { timestamp: new Date().toISOString(), site, pages: [], suggestions: [], interactions: [], issues: [], diagnostics: [] };
fs.mkdirSync('test-results', {recursive:true});
const issue = (kind, message, data = {}) => { const d = {kind,message,...data}; report.issues.push(d); console.log('ISSUE ' + JSON.stringify(d)); };
const good = (message, data = {}) => console.log('PASS ' + JSON.stringify({message,...data}));
const info = (message, data = {}) => {report.diagnostics.push({message,...data});console.log('INFO ' + JSON.stringify({message,...data}));};
async function getJson(request,q) {
 const url=site+'/api/search/suggest?q='+encodeURIComponent(q);
 const res=await request.get(url,{timeout:30000});
 assert.equal(res.status(),200,'Suggestions HTTP '+res.status()+' for '+q);
 const json=await res.json();
 assert(Array.isArray(json.products)&&Array.isArray(json.categories)&&typeof json.total==='number','Invalid suggestions JSON');
 return json;
}
async function open(page,path) {
 const u=new URL(path,site);
 assert.equal(u.origin,new URL(site).origin);
 const res=await page.goto(u.href,{waitUntil:'domcontentloaded',timeout:35000});
 assert(res,'No response');
 assert.equal(res.status(),200,'Page HTTP '+res.status()+': '+u.pathname);
 await page.locator('body').waitFor({state:'visible'});
}
async function analyze(width,browser) {
 const context=await browser.newContext({viewport:{width,height:850},deviceScaleFactor:1});
 const page=await context.newPage();
 const jsErrors=[];
 page.on('pageerror',e=>jsErrors.push(e.message));
 const detected=[];
 try {
  for(const q of samples) {
   let data;
   try {
    data=await getJson(context.request,q);
    report.suggestions.push({width,q,total:data.total,products:data.products.map(p=>({name:p.name,slug:p.slug,price:p.price,isAvailable:p.isAvailable,hasImage:!!p.image})),categories:data.categories.map(c=>c.name)});
    if(data.products.length>6||data.categories.length>3)issue('suggest','Too many suggestion items',{width,q});
    if(data.products.length>0&&data.total<data.products.length)issue('suggest','Total is less than suggestions',{width,q});
    info('suggest',{width,q,total:data.total,shown:data.products.length,categories:data.categories.length});
    await open(page,'/search?q='+encodeURIComponent(q));
    const cardCount=await page.locator('.product-card').count();
    const empty=await page.locator('.empty-state').count();
    const result={width,q,cardCount,empty,heading:(await page.locator('h1').first().innerText()).slice(0,160)};
    report.pages.push(result);
    if(data.total>0&&cardCount===0)issue('search','Suggestions found products, full search returned zero cards',{width,q,total:data.total,empty});
    else good('search page',{width,q,cardCount});
    detected.push({q,data,cardCount});
   }catch(e){issue('request',String(e.message||e),{width,q}); await page.screenshot({path:'test-results/search-'+width+'-'+encodeURIComponent(q)+'.png'}).catch(()=>{});}
  }
  const selected=detected.find(v=>v.data.products.length>0);
  if(selected) {
    await open(page,'/');
    const input=page.locator('input[name="q"]:visible').first();
    await input.waitFor({state:'visible',timeout:12000});
    await input.fill(selected.q);
    const list=page.locator('.suggest-list:visible').first();
    await list.waitFor({state:'visible',timeout:15000});
    await list.locator('a.suggest-product').first().waitFor({state:'visible',timeout:15000});
    const first= list.locator('a.suggest-product').first();
    const href= await first.getAttribute('href');
    await page.screenshot({path:'test-results/search-suggestions-'+width+'.png'}).catch(()=>{});
    await input.press('ArrowDown');
    await input.press('Enter');
    await page.waitForURL(u=>u.pathname.startsWith('/product/'),{timeout:20000});
    if(href && !page.url().includes(href)) issue('ui','Keyboard navigation opened unexpected product',{width,expected:href,got:page.url()});
    else good('keyboard suggestions navigation',{width,href});
    report.interactions.push({width,query:selected.q,firstResult:href,navigation:page.url()});
  }else issue('data','None of sampled terms returned product suggestions',{width});
  // Derive a real SKU from the visible catalog and search for its exact value.
  await open(page,'/catalog');
  const links=await page.locator('.group-card-main').evaluateAll(xs=>xs.slice(0,8).map(x=>x.getAttribute('href')).filter(Boolean));
  let sku=null, target=null;
  for(const link of links){
    await open(page,link);
    const a=page.locator('.product-card:has(.product-card-sku)').first();
    if(await a.count()){
      const raw=await a.locator('.product-card-sku').innerText();
      sku=raw.replace(/^Арт\.\s*/i,'').trim();
      target=await a.getAttribute('href');
      break;
    }
  }
  if(sku && target){
    const data=await getJson(context.request,sku);
    await open(page,'/search?q='+encodeURIComponent(sku));
    const exact=await page.locator('.product-card[href="'+target+'"]').count();
    report.interactions.push({width,exactSKU:sku,expected:target,total:data.total,foundCard:!!exact});
    if(!exact)issue('sku','Exact SKU did not return known item on first search page',{width,sku,target,total:data.total});
    else good('exact SKU search',{width,sku});
  } else info('SKU audit skipped: no article found in first 8 groups',{width});
  if(jsErrors.length) issue('runtime','Browser JavaScript errors',{width,errors:jsErrors.slice(0,12)});
 }catch(e){issue('fatal',String(e.stack||e),{width});await page.screenshot({path:'test-results/search-error-'+width+'.png'}).catch(()=>{});}
 finally{await context.close();}
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const width of [1365,390])await analyze(width,browser);}
 finally {await browser.close();}
 fs.writeFileSync('test-results/search-audit.json',JSON.stringify(report,null,2));
 console.log('AUDIT_SUMMARY '+JSON.stringify({queries:report.suggestions.length,pages:report.pages.length,interactions:report.interactions.length,issues:report.issues.length,diagnostics:report.diagnostics.length}));
 // Audit is informational; issues are printed and archived, not a production deployment gate.
})().catch(e=>{ console.error('AUDIT_FATAL '+e.stack); process.exitCode=1; });
