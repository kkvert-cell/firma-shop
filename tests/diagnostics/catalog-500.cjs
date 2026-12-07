// Read-only HTTP diagnostics for intermittent category HTTP 500. Low request volume.
const fs=require('node:fs');
const origin=process.env.SITE_URL || 'https://firmashop.com.ua';
const path='/catalog/kontrolno-vymiryuvalnyy-instrument';
const targets=['/', '/catalog', path, path, path, path + '?dbg=1', path + '?dbg=1','/search?q='+encodeURIComponent('штангенциркуль 150'),path];
const report=[];
async function probe(url,n) {
  const start=Date.now();
  const ctrl=new AbortController();
  const timeout=setTimeout(()=>ctrl.abort(),20000);
  try {
    const res=await fetch(new URL(url,origin), {redirect:'manual',signal:ctrl.signal,headers:{'user-agent':'Firmashop-read-only-diagnostics/1.0'}});
    const payload=await res.text();
    const info={
      no:n,path:url,status:res.status,elapsedMs:Date.now()-start,
      'x-page-cache':res.headers.get('x-page-cache'),
      'cf-ray':res.headers.get('cf-ray'),
      'content-type':res.headers.get('content-type'),
      'cache-control':res.headers.get('cache-control'),
      bytes:payload.length,
      placeholder: /тимчасово недоступн|internal server error/i.test(payload),
      next_error: /__next_error__|NEXT_NOT_FOUND/i.test(payload),
    };
    report.push(info);console.log('DIAG '+JSON.stringify(info));
  } catch(e) {
    const info={no:n,path:url,error:String(e),elapsedMs:Date.now()-start};
    report.push(info);console.log('DIAG '+JSON.stringify(info));
  } finally{clearTimeout(timeout);}
}
(async()=>{
  for(let i=0;i<targets.length;i++) {
    await probe(targets[i],i+1);
    if(i<targets.length-1)await new Promise(r=>setTimeout(r,600));
  }
  fs.mkdirSync('test-results',{recursive:true});
  fs.writeFileSync('test-results/catalog-500-report.json',JSON.stringify(report,null,2));
  console.log('REPORT '+JSON.stringify({total:report.length,errors:report.filter(r=>r.error||r.status>=500).length}));
})().catch(e=>{console.error(e);process.exitCode=1;});