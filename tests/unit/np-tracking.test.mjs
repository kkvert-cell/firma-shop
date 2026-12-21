import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTracking, trackShipments, TRACKING_BATCH_SIZE } from "../../src/lib/novaposhta.ts";
import { syncNpTracking } from "../../src/lib/np-tracking.ts";
import { readFileSync } from "node:fs";

const ttn = n => String(20450000000000 + n);
const row = (n, shipmentStatus = null) => ({ id: String(n), ttn: ttn(n), shipmentStatus, orderStatus: "SHIPPED" });
const response = (n, code) => ({ Number: ttn(n), StatusCode: code });

test("only explicit received codes count as delivered, including COD and reverse documents", () => {
  const codes = [9, "10", 11, "106", 7, 8, 102, 103, 1, 3, 999];
  const actual = parseTracking(codes.map((code,i) => response(i, code)), codes.map((_,i) => ttn(i)));
  assert.deepEqual(actual.filter(r => r.delivered).map(r => r.number), [0,1,2,3].map(ttn));
  assert.equal(actual.find(r => r.number === ttn(4)).status, "Очікує отримання");
  assert.equal(actual.find(r => r.number === ttn(6)).status, "Повернення");
  assert.equal(actual.length, 9);
});
test("ignore unrelated, malformed, duplicate and unknown API rows", () => {
  assert.deepEqual(parseTracking([null, response(1, 9), response(2, 7), response(2, 9), response(3, 3), response(3, 9), {Number:ttn(4),StatusCode:"toString"}], [ttn(2),ttn(3),ttn(4)]), []);
  assert.deepEqual(parseTracking(null, [ttn(1)]), []);
});
test("API uses one batch, validates input, never calls for an empty list", async () => {
  const previous = process.env.NOVAPOSHTA_API_KEY;
  const original = globalThis.fetch;
  const calls = [];
  process.env.NOVAPOSHTA_API_KEY = "test-key";
  globalThis.fetch = async (_url, init) => {
    calls.push(JSON.parse(init.body));
    return new Response(JSON.stringify({success:true,data:[response(1,9),response(2,7)]}));
  };
  try {
    assert.deepEqual(await trackShipments([]), []);
    await assert.rejects(trackShipments(["bad"]));
    await assert.rejects(trackShipments(Array.from({length:TRACKING_BATCH_SIZE+1},(_,i)=>ttn(i))));
    const results = await trackShipments([ttn(1),ttn(2),ttn(1)]);
    assert.equal(results.length,2);
    assert.equal(calls.length,1);
    assert.equal(calls[0].modelName,"TrackingDocument");
    assert.equal(calls[0].calledMethod,"getStatusDocuments");
    assert.deepEqual(calls[0].methodProperties.Documents,[{DocumentNumber:ttn(1)},{DocumentNumber:ttn(2)}]);
    globalThis.fetch = async () => new Response(JSON.stringify({success:false}));
    await assert.rejects(trackShipments([ttn(1)]));
  } finally {
    globalThis.fetch = original;
    if(previous === undefined) delete process.env.NOVAPOSHTA_API_KEY; else process.env.NOVAPOSHTA_API_KEY=previous;
  }
});
test("no active TTNs means one DB read and no carrier call", async () => {
  let queries=0;
  const result = await syncNpTracking(async()=>{queries++;return []},async()=>{throw Error("unexpected API call")});
  assert.equal(queries,1);
  assert.equal(result.checked,0);
});
test("one bulk write for changes; unchanged and absent results are ignored", async () => {
  const queries=[];
  const result=await syncNpTracking(async(sql,args)=>{
    queries.push({sql,args});
    return queries.length===1?[row(1),row(2,"В дорозі"),row(3),row(4)]:[{shipments:2,delivered:1}];
  },async numbers=>{
    assert.equal(numbers.length,4);
    return parseTracking([response(1,9),response(2,5),response(3,7)],numbers);
  });
  assert.equal(queries.length,2);
  assert.deepEqual(JSON.parse(queries[1].args[0]).map(r=>[r.ttn,r.status,r.delivered]),[[ttn(1),"Отримано",true],[ttn(3),"Очікує отримання",false]]);
  assert.deepEqual(result,{checked:4,shipments:2,delivered:1});
});
test("no status changes means no DB write; API outage leaves DB unchanged", async () => {
  let queries=0;
  const run=async()=>{queries++;return [row(1,"В дорозі")]};
  await syncNpTracking(run,async numbers=>parseTracking([response(1,5)],numbers));
  assert.equal(queries,1);
  await assert.rejects(syncNpTracking(run,async()=>{throw Error("API error")}));
  assert.equal(queries,2);
});
test("overflow processes only one bounded batch and persists cursor",async()=>{
  const queries=[];
  await syncNpTracking(async(sql,args)=>{
    queries.push({sql,args});
    return queries.length===1?Array.from({length:TRACKING_BATCH_SIZE+1},(_,i)=>row(i)):[];
  },async numbers=>{assert.equal(numbers.length,TRACKING_BATCH_SIZE);return []});
  assert.equal(queries.length,2);
  assert.match(queries[1].sql,/INSERT INTO "SyncState"/);
});
test("hourly trigger is separate, preview is guarded and shipping label is visible",()=>{
  const config=JSON.parse(readFileSync("wrangler.json","utf8"));
  assert(config.triggers.crons.includes("2 * * * *"));
  const worker=readFileSync("worker.ts","utf8");
  assert.match(worker,/event\.cron === CRON_NP_TRACKING \? runNpTracking\(\)/);
  assert.match(worker,/async scheduled[\s\S]*?if \(env\.FIRMA_PREVIEW === "on"\) return/);
  assert.match(readFileSync("src/lib/admin-format.ts","utf8"),/DELIVERED: "Отримано"/);
});
