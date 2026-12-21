import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "pg";
import { syncNpTracking } from "../../src/lib/np-tracking.ts";
import { parseTracking } from "../../src/lib/novaposhta.ts";

// CI's disposable database only. No production secrets are passed to this test.
test("Postgres batch update: received, pending, changed TTN, cancelled and other carriers", async () => {
  const url=process.env.NP_TEST_DATABASE_URL;
  assert(url,"NP_TEST_DATABASE_URL required; use disposable Postgres");
  const client=new Client({connectionString:url});
  await client.connect();
  try {
    await client.query('CREATE TEMP TABLE "Order" (id text PRIMARY KEY, status text, "updatedAt" timestamp)');
    await client.query('CREATE TEMP TABLE "Shipment" (id text PRIMARY KEY, "orderId" text, carrier text, "trackingId" text, status text)');
    await client.query('CREATE TEMP TABLE "SyncState" (key text PRIMARY KEY, value text, "updatedAt" timestamp)');
    const number=i=>String(20450000000000+i);
    for(let i=1;i<=7;i++){
      await client.query('INSERT INTO "Order" VALUES ($1,$2,now())',[String(i), i===4?"CANCELLED":i===6?"DELIVERED":"SHIPPED"]);
      await client.query('INSERT INTO "Shipment" VALUES ($1,$1,$2,$3,$4)',[String(i),i===5?"UKRPOSHTA":"NOVA_POSHTA",number(i),null]);
    }
    const run=async(q,p)=>(await client.query(q,p)).rows;
    const out=await syncNpTracking(run,async numbers=>{
      assert.deepEqual(numbers,[1,2,3,7].map(number));
      await client.query('UPDATE "Shipment" SET "trackingId"=$1 WHERE id=\'3\'',[number(30)]);
      await client.query('UPDATE "Order" SET status=\'CANCELLED\' WHERE id=\'7\'');
      return parseTracking(numbers.map(n=>({Number:n,StatusCode:n===number(2)?7:9})),numbers);
    });
    assert.deepEqual(out,{checked:4,shipments:2,delivered:1});
    const rows=(await client.query('SELECT o.id,o.status,s.status AS shipment FROM "Order" o JOIN "Shipment" s ON s."orderId"=o.id ORDER BY o.id')).rows;
    assert.deepEqual(rows.map(r=>[r.status,r.shipment]),[
      ["DELIVERED","Отримано"],["SHIPPED","Очікує отримання"],["SHIPPED",null],["CANCELLED",null],["SHIPPED",null],["DELIVERED",null],["CANCELLED",null]
    ]);
  } finally { await client.end(); }
});
