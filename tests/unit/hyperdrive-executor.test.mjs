import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHyperdriveExecutor} from '../../src/lib/hyperdrive-executor.ts';

test('lazy request-scope connection: concurrent SQL uses one Client and connect once',async()=>{
 const log={newClients:0,connects:0,queries:[],ends:0};
 const sql=createHyperdriveExecutor(()=>{
  log.newClients++;
  return {
   async connect(){log.connects++;await new Promise(r=>setTimeout(r,10));},
   async query(text,params){log.queries.push([text,params]);return {rows:[{query:text}]};},
   async end(){log.ends++;}
  };
 });
 assert.equal(log.newClients,0,'Do not connect at module init');
 const [a,b,c]=await Promise.all([sql('SELECT 1'),sql('SELECT 2',[22]),sql('SELECT 3')]);
 assert.deepEqual(a,[{query:'SELECT 1'}]);assert.deepEqual(b,[{query:'SELECT 2'}]);assert.deepEqual(c,[{query:'SELECT 3'}]);
 assert.equal(log.newClients,1);assert.equal(log.connects,1);assert.equal(log.ends,0,'Hyperdrive socket is cleaned when Worker invocation ends');
 assert.deepEqual(log.queries.map(x=>x[0]),['SELECT 1','SELECT 2','SELECT 3']);
 const more=await sql('SELECT 4');
 assert.deepEqual(more,[{query:'SELECT 4'}]);assert.equal(log.newClients,1);
});

test('two separate executors do not reuse clients across Worker requests',async()=>{
 let connections=0;
 function factory(){
  return {connect:async()=>{connections++},query:async()=>({rows:[]})};
 }
 await createHyperdriveExecutor(factory)('SELECT 1');
 await createHyperdriveExecutor(factory)('SELECT 1');
 assert.equal(connections,2);
});

test('connect error is propagated without retrying or falsely succeeding',async()=>{
 let connects=0,queries=0;
 const sql=createHyperdriveExecutor(()=>({
  async connect(){connects++;throw Error('connect failed')},
  async query(){queries++;return {rows:[]}}
 }));
 const x=await Promise.allSettled([sql('SELECT 1'),sql('SELECT 2')]);
 assert(x.every(y=>y.status==='rejected'));
 assert.equal(connects,1);assert.equal(queries,0);
});

test('pg multi-statement row shape returns last result rows (compatibility)',async()=>{
 const sql=createHyperdriveExecutor(()=>({connect:async()=>{},query:async()=>[{rows:[{a:1}]},{rows:[{b:2}]}]}));
 assert.deepEqual(await sql('SELECT 1; SELECT 2'),[{b:2}]);
});
