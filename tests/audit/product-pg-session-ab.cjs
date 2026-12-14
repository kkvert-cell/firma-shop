// Read-only indicative HTTP latency comparison of product attribute-query PR #30 vs legacy control.
// Candidate skips one unused attribute SELECT. Control has product-session flag OFF.
// HTTP wall-clock timings are NOT Cloudflare CPU metrics. Do not infer CPU gains.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const { setTimeout: delay } = require("node:timers/promises");
const REPO = "kkvert-cell/firma-shop";
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) throw Error("GitHub read-only token required");
const headers = { Authorization: "Bearer " + TOKEN, Accept: "application/vnd.github+json", "User-Agent": "firmashop-ci" };
const previewPattern = /^https:\/\/[a-f0-9]{8}-firma-shop\.kkvert\.workers\.dev$/;
const log = (s) => console.log("PRODUCT_SESSION_AB " + JSON.stringify(s));
async function github(path) {
  const response = await fetch("https://api.github.com/repos/" + REPO + path, { headers, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Error("GitHub API " + path + " returned " + response.status);
  return response.json();
}
function getUrl(comments, sha) {
  const bot = comments.filter(x => x.user?.login === "cloudflare-workers-and-pages[bot]");
  for (const item of bot.reverse()) {
    const body = item.body || "";
    const match = body.match(/https:\/\/[a-f0-9]{8}-firma-shop\.kkvert\.workers\.dev/);
    if (body.includes("<td>" + sha.slice(0,7) + "</td>") && match && body.includes(">Deployed</a>")) return match[0];
  }
  return null;
}
async function previews() {
  const start = performance.now();
  for (let attempt = 1; attempt <= 26; attempt++) {
    const [candidate, control, c1, c2] = await Promise.all([
      github("/pulls/30"),github("/pulls/29"),github("/issues/30/comments?per_page=100"),github("/issues/29/comments?per_page=100")
    ]);
    if (candidate.head.sha !== "ff8e445dafccc1ed45bd82f5f9997ad66fe7a903") throw Error("Candidate head changed during test");
    if (control.head.sha !== process.env.CONTROL_SHA) throw Error("Control head changed during test");
    if (candidate.base.ref !== "main" || control.base.ref !== "main") throw Error("PR base changed during benchmark");
    const a=getUrl(c1,candidate.head.sha), b=getUrl(c2,control.head.sha);
    if (a && b) {
      assert(previewPattern.test(a) && previewPattern.test(b) && a!==b,"Unsafe or duplicate preview URLs");
      log({phase:"resolved",candidate:a,control:b,attempt});
      return {candidate:a,control:b,expectedCandidate:candidate.head.sha,expectedControl:control.head.sha};
    }
    if (attempt===26) throw Error("Both exact-head Cloudflare Preview deployments not ready");
    await delay(5000);
  }
}
async function read(url, path, expectedSha) {
  const started=performance.now();
  const response=await fetch(url+path, {
    method:"GET",redirect:"manual",headers:{"User-Agent":"FirmaShop-ReadOnly-Product-Session-AB"},
    signal:AbortSignal.timeout(25000)
  });
  const body=await response.text();
  const elapsedMs=Math.round((performance.now()-started)*100)/100;
  assert.equal(response.headers.get("x-firma-preview-commit"),expectedSha,"Preview commit mismatch: "+url);
  assert.equal(response.status,200,"Preview returned HTTP "+response.status+" from "+url+" for "+path);
  assert(response.headers.get("x-robots-tag")?.includes("noindex"),"Missing Preview noindex");
  return {elapsedMs,bytes:body.length,body};
}
function productHref(body) {
  const html=body.replaceAll("&amp;","&");
  const m=html.match(/href="(\/product\/[^"#? ]+)"/);
  return m?.[1]||null;
}
const quantile=(arr,p)=>{const a=[...arr].sort((x,y)=>x-y);return a[Math.min(a.length-1,Math.ceil(p*a.length)-1)];};
(async()=>{
 const {candidate,control,expectedCandidate,expectedControl}=await previews();
 const aHome=await read(candidate,"/",expectedCandidate);
 const bHome=await read(control,"/",expectedControl);
 let href=productHref(aHome.body);
 if(!href) {
   const catalogLink=aHome.body.match(/href="(\/catalog\/[^"#? ]+)"/)?.[1];
   assert(catalogLink,"Staging homepage missing catalog links");
   const cat=await read(candidate,catalogLink,expectedCandidate);
   href=productHref(cat.body);
 }
 assert(href && href.startsWith("/product/"),"Cannot discover a staging product");
 // Ensure equivalent staged page content and route before timing.
 const [sampleA,sampleB]=await Promise.all([
    read(candidate,href,expectedCandidate),read(control,href,expectedControl)
 ]);
 assert(sampleA.body.includes("<h1") && sampleB.body.includes("<h1"),"Product HTML h1 absent");
 const samples={candidate:[],control:[]};
 // Independent warmups are excluded. Sequential requests avoid flooding free-tier Workers.
 for(let i=0;i<3;i++) {await read(candidate,href,expectedCandidate);await read(control,href,expectedControl);}
 const pairs=14;
 for(let i=0;i<pairs;i++){
   for(const key of i%2===0?["candidate","control"]:["control","candidate"]){
     const root=key==="candidate"?candidate:control;
     const sha=key==="candidate"?expectedCandidate:expectedControl;
     const item=await read(root,href,sha);
     samples[key].push(item.elapsedMs);
   }
 }
 const summarize=a=>({count:a.length,p50:quantile(a,.5),p95:quantile(a,.95),min:Math.min(...a),max:Math.max(...a)});
 const report={
   scope:"read-only Cloudflare Preview end-to-end HTTP wall time, NOT CPU or per-query latency",
   candidateSha:expectedCandidate, controlSha:expectedControl, route:href,
   candidate:summarize(samples.candidate),control:summarize(samples.control),
   pairCount:pairs, caveat:"sequential queries on single Client may increase p95; repeat under representative traffic"
 };
 fs.mkdirSync("test-results",{recursive:true});
 fs.writeFileSync("test-results/product-pg-session-ab.json",JSON.stringify(report,null,2)+"\n");
 log({phase:"complete",...report});
})().catch(e=>{console.error("PRODUCT_SESSION_AB_FAILED",String(e.message||e));process.exitCode=1});
