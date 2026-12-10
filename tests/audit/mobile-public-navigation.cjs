// Read-only navigation for visual comparison against the public production site.
// 5xx/429 responses may indicate a transient Cloudflare/DB issue; retry with
// bounded backoff, log every recovery, and FAIL on persistent unavailability.
// This does not change or bypass production endpoints.
const BACKOFF_MS=[2000,4000,8000,12000];
const TRANSIENT_HTTP=new Set([429,500,502,503,504,520,521,522,523,524]);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function navigatePublic(page,url,{timeoutMs=40000}={}) {
  const failures=[];
  for(let attempt=1;attempt<=BACKOFF_MS.length+1;attempt++) {
    try {
      const response=await page.goto(url,{waitUntil:"domcontentloaded",timeout:timeoutMs});
      const status=response?.status() ?? 0;
      if(status===200) {
        if(failures.length) console.warn("PUBLIC_NAV_RECOVERED "+JSON.stringify({url,attempt,failures}));
        return response;
      }
      failures.push({attempt,httpStatus:status});
      if(!TRANSIENT_HTTP.has(status)) {
        throw Error("Public page returned non-retryable HTTP "+status+": "+url);
      }
    } catch(error) {
      if(String(error?.message||"").includes("non-retryable HTTP")) throw error;
      if(!failures.some(x=>x.attempt===attempt)) {
        failures.push({attempt,networkError:String(error?.message||error).slice(0,240)});
      }
    }
    if(attempt<=BACKOFF_MS.length) await delay(BACKOFF_MS[attempt-1]);
  }
  throw Error("PUBLIC_NAV_UNAVAILABLE "+JSON.stringify({url,attempts:failures.length,failures}));
}
module.exports={navigatePublic};
