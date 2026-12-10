// Prevent false-positive tests against a stale Cloudflare Worker Preview.
const fs=require("node:fs");
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function expectedSha(){
  if(!process.env.GITHUB_EVENT_PATH) return null;
  const event=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,"utf8"));
  if(!event.pull_request)return null;
  const sha=event.pull_request.head?.sha;
  if(!/^[a-f0-9]{40}$/i.test(sha||""))throw Error("Missing PR head SHA");
  return sha.toLowerCase();
}
async function waitForMatchingPreview(base,{retries=18,pauseMs=10000}={}){
  const expected=expectedSha();
  if(!expected){console.warn("PREVIEW_SHA_CHECK_NOT_ENFORCED: not a pull_request workflow");return;}
  let last="no response";
  for(let attempt=1;attempt<=retries;attempt++){
    try{
      const response=await fetch(base+"/",{method:"HEAD",headers:{"Cache-Control":"no-cache"},cache:"no-store",signal:AbortSignal.timeout(12000)});
      const actual=response.headers.get("x-firma-preview-commit")||"missing";
      last="HTTP "+response.status+"; X-Firma-Preview-Commit="+actual;
      if(response.status===200&&actual===expected){console.log("PREVIEW_COMMIT_MATCH "+JSON.stringify({expected,actual,attempt}));return;}
    }catch(error){last=String(error?.message||error);}
    console.log("PREVIEW_COMMIT_PENDING "+JSON.stringify({expected,attempt,retries,last}));
    if(attempt<retries)await delay(pauseMs);
  }
  throw Error("Preview is NOT built from PR HEAD "+expected+"; "+last+"; check Cloudflare preview build");
}
module.exports={waitForMatchingPreview,expectedSha};
