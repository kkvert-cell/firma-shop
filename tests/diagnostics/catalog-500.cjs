// Low-impact, READ-ONLY production request diagnostics. No staging, no deploy,
// no POST, no order/customer data; just public homepage/category/product/search.
// Temporary ?t=... is a documented cache-bypass parameter in page-cache.ts.
const fs=require('node:fs');
const origin=(process.env.SITE_URL || 'https://firmashop.com.ua').replace(/\/$/,'');
const pause=(ms)=>new Promise(r=>setTimeout(r,ms));
const paths={
 home:'/',
 category:'/catalog/kontrolno-vymiryuvalnyy-instrument',
 product:'/product/p3132526876-lcr-tester-pintset',
 search:'/search?q='+encodeURIComponent('штангенциркуль 150'),
};
const results=[];
let serial=0;
async function probe(kind,mode,wave){
 const path=paths[kind];
 const url=new URL(path,origin);
 if(mode==='bypass')url.searchParams.set('t','diag'+wave); // bypass page-cache, not browser/server state
 const started=Date.now();
 const ctrl=new AbortController();
 const timeout=setTimeout(()=>ctrl.abort(),35000);
 let entry={seq:++serial,kind,mode,wave,path:url.pathname+url.search,startedAt:new Date(started).toISOString()};
 try{
  const res=await fetch(url,{
   method:'GET',redirect:'manual',signal:ctrl.signal,
   headers:{'user-agent':'Firmashop-ReadOnly-Availability-Audit/2.0','accept':'text/html,application/xhtml+xml'}
  });
  const body=await res.text();
  const norm=body.replace(/\s+/g,' ').slice(0,200);
  entry={...entry,status:res.status,latencyMs:Date.now()-started,bytes:Buffer.byteLength(body),
   cache:res.headers.get('x-page-cache'),
   ray:res.headers.get('cf-ray'),
   edge:res.headers.get('cf-cache-status'),
   server:res.headers.get('server'),
   contentType:res.headers.get('content-type'),
   retryAfter:res.headers.get('retry-after'),
   hasPageTitle:/<title[^>]*>/.test(body),
   hasNextErrorMarker:/__next_error__|NEXT_NOT_FOUND|__next_error__/.test(body),
   unavailableText:/тимчасово недоступн|каталог тимчасово недоступн|сервіс тимчасово недоступн/i.test(body),
   sampleOnError:(res.status>=500||/тимчасово недоступн/i.test(body)) ? norm : undefined};
 }catch(e){
  entry={...entry,error:String(e?.message||e),latencyMs:Date.now()-started};
 }finally{clearTimeout(timeout);}
 results.push(entry);
 console.log('HTTP_DIAG '+JSON.stringify(entry));
 return entry;
}
(async()=>{
 // Sequential control phase: one request at a time, ~1 request/s.
 for(let wave=1;wave<=3;wave++){
  for(const [kind,mode] of [['home','cached'],['category','cached'],['product','cached'],['category','bypass'],['product','bypass'],['search','cached']]){
   await probe(kind,mode,wave);
   await pause(900);
  }
 }
 // Two very small paired requests, to observe whether errors correlate with
 // overlapping cold SSRs. Does NOT deliberately stress the service.
 for(const wave of [4,5]){
  await Promise.all([probe('category','bypass',wave),probe('product','bypass',wave)]);
  await pause(1500);
 }
 const statusCounts={};
 const byMode={};
 for(const r of results){
   statusCounts[String(r.status??'network')]=(statusCounts[String(r.status??'network')]||0)+1;
   const key=r.kind+':'+r.mode;const item=byMode[key]??={n:0,errors:0,lats:[],cacheStates:{}};
   item.n++;if(r.error||r.status>=500)item.errors++;
   if(r.latencyMs)item.lats.push(r.latencyMs);
   const state=r.cache??'absent';item.cacheStates[state]=(item.cacheStates[state]||0)+1;
 }
 for(const p of Object.values(byMode)){
   p.avgMs=p.lats.length?Math.round(p.lats.reduce((a,b)=>a+b,0)/p.lats.length):null;
   p.maxMs=p.lats.length?Math.max(...p.lats):null;
   delete p.lats;
 }
 const summary={total:results.length,statusCounts,byMode};
 fs.mkdirSync('test-results',{recursive:true});
 fs.writeFileSync('test-results/catalog-500-report.json',JSON.stringify({summary,results},null,2));
 console.log('HTTP_SUMMARY '+JSON.stringify(summary));
})().catch(e=>{console.error('AUDIT_FATAL',e.stack||e);process.exitCode=1;});
