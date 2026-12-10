// Read-only CDN probe for Prom.ua image URL variants. No repo/database writes.
// Best-effort diagnostic: determines whether sized URLs truly serve image bytes.
const SAMPLES = [
  {id: "2963261700", name: "magnitnij-riven-rozvalu.jpg", token: "19jcD2_nFchqJzBWRoHo1ldteYoWIykM3xF4iJp3RU0="},
  {id: "3392399300", name: "komplekt-elektrichnij-payalnik.jpg", token: "FFaTEUCTLXO6xlGg4NOBhKw-heLUdvk8ASvbxpNRTC8="},
];
async function inspect(label,url) {
  const t=Date.now();
  try {
    const r=await fetch(url,{signal:AbortSignal.timeout(12000),redirect:"follow",headers:{"user-agent":"Firma-SHOP-preview-image-audit/1.0"}});
    const bytes=(await r.arrayBuffer()).byteLength;
    const contentType=r.headers.get("content-type")||"";
    return {label,status:r.status,bytes,contentType,elapsedMs:Date.now()-t,valid:r.ok&&contentType.startsWith("image/")&&bytes>400};
  } catch(e) {
    return {label,error:e instanceof Error?e.name+" "+e.message:String(e),elapsedMs:Date.now()-t,valid:false};
  }
}
(async()=>{
  const out=[];
  for(const sample of SAMPLES) {
    const root="https://images.prom.ua/";
    const urls={
      signedOriginal:root+sample.token+"/"+sample.id+"_"+sample.name,
      plainOriginal:root+sample.id+"_"+sample.name,
      canonical320:root+sample.id+"_w320_h320_"+sample.name,
      signed320:root+sample.token+"/"+sample.id+"_w320_h320_"+sample.name,
    };
    const result=await Promise.all(Object.entries(urls).map(([label,url])=>inspect(label,url)));
    out.push({id:sample.id,results:result});
  }
  console.log("PROM_IMAGE_PROBE "+JSON.stringify(out));
  // This job only gathers evidence. A non-200 URL must not fail the audit.
})().catch(e=>{console.error("PROM_IMAGE_PROBE_FATAL",e);process.exitCode=1});
