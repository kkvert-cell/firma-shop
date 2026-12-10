import { test } from "node:test";
import assert from "node:assert/strict";
import { createBuildVersionReader } from "../../src/lib/build-version.ts";
const req = (path="/catalog") => new Request("https://firmashop.example"+path);

test("valid build ID is cached as a resolved string after the first request", async()=>{
  const read=createBuildVersionReader();
  let fetches=0;
  const assets={async fetch(r){fetches++;assert.equal(new URL(r.url).pathname,"/BUILD_ID");return new Response("BUILD_A1\n");}};
  assert.equal(await read(req(),assets),"BUILD_A1");
  assert.equal(await read(req("/product/demo"),assets),"BUILD_A1");
  assert.equal(fetches,1);
});

test("concurrent requests never share a pending ASSETS.fetch promise", async()=>{
  const read=createBuildVersionReader();
  let started=0;
  const resolvers=[];
  const assets={fetch:()=>{started++;return new Promise(resolve=>resolvers.push(resolve));}};
  const a=read(req(),assets);
  const b=read(req("/catalog/example"),assets);
  assert.equal(started,2,"one ASSETS.fetch per cold invocation, not a global Promise");
  resolvers[0](new Response("BUILD_01"));
  resolvers[1](new Response("BUILD_01"));
  assert.deepEqual(await Promise.all([a,b]),["BUILD_01","BUILD_01"]);
  assert.equal(await read(req(),assets),"BUILD_01");
  assert.equal(started,2,"resolved build ID should be safely reused");
});

test("timeout disables cache temporarily and never poisons future lookups", async()=>{
  const read=createBuildVersionReader(12);
  let calls=0;
  const assets={fetch:()=>{calls++;return calls===1?new Promise(()=>{}):Promise.resolve(new Response("BUILD_OK"));}};
  assert.equal(await read(req(),assets),"");
  assert.equal(await read(req(),assets),"BUILD_OK");
  assert.equal(calls,2);
});

test("ASSETS error, missing binding, invalid ID, and 404 gracefully bypass",async()=>{
  const read=createBuildVersionReader();
  assert.equal(await read(req(),undefined),"");
  assert.equal(await read(req(),{fetch:async()=>{throw Error("asset offline")}}),"");
  assert.equal(await read(req(),{fetch:async()=>new Response("oops", {status:404})}),"");
  assert.equal(await read(req(),{fetch:async()=>new Response("bad id with spaces")}),"");
  assert.equal(await read(req(),{fetch:async()=>new Response("A_REAL_BUILD")}),"A_REAL_BUILD");
});
