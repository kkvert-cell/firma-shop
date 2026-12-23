import { test } from "node:test";
import assert from "node:assert/strict";
import { freshStockHealth, parseStockHealth, advanceStockHealth, stockAlertDue } from "../../src/lib/keycrm-stock-health.ts";
import { syncStockChunk, STOCK_PAUSE_MS } from "../../src/lib/keycrm-sync.ts";
const date = "2026-12-23T07:00:00.000Z";
const outcome = (opts={}) => ({nextPage: 2, totalPages: 3, pagesDone: 1, matched: 50, offersSeen:50, error:null, ...opts});
test("first deployment starts a new complete cycle, ignoring legacy stuck page", () => {
  assert.equal(parseStockHealth(null).page,1);
  assert.equal(parseStockHealth("invalid").page,1);
});
test("a successful complete cycle is recorded separately from attempts", () => {
  const s=advanceStockHealth(freshStockHealth(),outcome(),date);
  assert.equal(s.page,2); assert.equal(s.lastSuccess,date); assert.equal(s.lastDone,null);
  const end=advanceStockHealth(s,outcome({nextPage:null,matched:25,offersSeen:30}),date);
  assert.equal(end.page,1); assert.equal(end.lastDone,date); assert.equal(end.lastCycleMatched,75);
});
test("three stalled attempts restart pagination and trigger alert; 429 and auth do not reset cursor", () => {
  let s={...freshStockHealth(),page:21,cycleMatched:1000};
  const e=outcome({nextPage:21,pagesDone:0,matched:0,offersSeen:0,error:"KeyCRM 404"});
  for(let i=0;i<3;i++) s=advanceStockHealth(s,e,date);
  assert.equal(s.page,1); assert.equal(s.lastSuccess,null); assert.equal(s.lastDone,null); assert.equal(s.cycleMatched,0);
  assert(stockAlertDue(s,date)); assert(!stockAlertDue({...s,lastAlert:date},date));
  for(const code of [401,403,429]) {
    let a={...freshStockHealth(),page:21};
    for(let i=0;i<3;i++) a=advanceStockHealth(a,{...e,error:"KeyCRM "+code},date);
    assert.equal(a.page,21);
  }
});
test("an empty match cycle is not considered successful",()=>{
  const s=advanceStockHealth(freshStockHealth(),outcome({nextPage:null,matched:0}),date);
  assert.equal(s.lastDone,null); assert.equal(s.failures,1);
});
test("stock requests use conservative pacing and stop on API errors or malformed quantities",async()=>{
  assert(STOCK_PAUSE_MS>=3000);
  const original=globalThis.fetch;
  const key=process.env.KEYCRM_API_KEY;
  process.env.KEYCRM_API_KEY="test";
  const calls=[];
  const run=async(sql,args)=>{
    calls.push({sql,args});
    if(sql.includes("RETURNING key")) return [{key:"lock:stock"}];
    if(sql.includes("WITH x AS")) return [{matched:1,changed:1}];
    return [];
  };
  try {
    globalThis.fetch=async()=>new Response(JSON.stringify({last_page:2,data:[{sku:"A",quantity:"9",reserve:"2"}]}));
    const good=await syncStockChunk(run,{startPage:1,maxPages:1,runTs:date,pauseMs:0});
    assert.equal(good.nextPage,2); assert.equal(good.changed,1);
    assert.deepEqual(JSON.parse(calls.find(c=>c.sql.includes("WITH x AS")).args[0]),[{sku:"A",quantity:9,reserve:2}]);
    calls.length=0;
    globalThis.fetch=async()=>new Response(JSON.stringify({last_page:2,data:[{sku:"A",quantity:null,reserve:0}]}));
    const bad=await syncStockChunk(run,{startPage:1,maxPages:1,runTs:date});
    assert(bad.error); assert.equal(bad.nextPage,1); assert(!calls.some(c=>c.sql.includes("WITH x AS")));
    globalThis.fetch=async()=>new Response("rate limit",{status:429});
    const limited=await syncStockChunk(run,{startPage:21,maxPages:1,runTs:date});
    assert.match(limited.error,/429/); assert.equal(limited.nextPage,21);
    globalThis.fetch=async()=>new Response(JSON.stringify({last_page:20,data:[]}));
    const stale=await syncStockChunk(run,{startPage:21,maxPages:1,runTs:date});
    assert(stale.error); assert.equal(stale.nextPage,21);
  } finally { globalThis.fetch=original; if(key===undefined) delete process.env.KEYCRM_API_KEY; else process.env.KEYCRM_API_KEY=key; }
});
