import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToPipeableStream} from 'react-dom/server';
import {PassThrough} from 'node:stream';
import {getCatalogTree,invalidateCatalogTree} from '../../src/lib/catalog-tree.ts';
import {requestDbScope} from '../../src/lib/request-db-context.ts';

function fakeSql({fail=false}={}){
 const state={queries:0};
 const run=async(text)=>{
  state.queries++;
  await new Promise(r=>setTimeout(r,12));
  if(fail)throw Error('simulated database failure');
  if(text.includes('FROM "Category"'))return [{id:'root',name:'Root',slug:'root',path:'Root',parentId:null,imageUrl:null}];
  if(text.includes('count(*)::int'))return [{id:'root',n:2}];
  return [];
 };
 return {state,run};
}
async function renderConcurrent(run){
 function One(){
  const tree=React.use(getCatalogTree(run));
  return React.createElement('span',null,String(tree.length));
 }
 return await new Promise((resolve,reject)=>{
  const doc=React.createElement(React.Fragment,null,React.createElement(One),React.createElement(One));
  const stream=new PassThrough();let html='';let thrown=null;
  stream.on('data',x=>html+=x.toString());
  stream.on('error',reject);
  stream.on('end',()=>thrown?reject(thrown):resolve(html));
  const result=renderToPipeableStream(doc,{
   onAllReady(){result.pipe(stream)},
   onError(err){thrown??=err}
  });
 });
}
test('request-scoped concurrent tree reads perform 3 queries, not 6',async()=>{
 invalidateCatalogTree();
 const {state,run}=fakeSql();
 const html=await requestDbScope.run({},()=>renderConcurrent(run));
 assert.equal(html,'<span>1</span><span>1</span>');
 assert.equal(state.queries,3);
});
test('resolved TTL cache reused; invalidation forces fresh queries',async()=>{
 invalidateCatalogTree();
 const {state,run}=fakeSql();
 await getCatalogTree(run);
 await getCatalogTree(run);
 assert.equal(state.queries,3);
 invalidateCatalogTree();
 await getCatalogTree(run);
 assert.equal(state.queries,6);
});
test('failed tree read is not cached and next read succeeds',async()=>{
 invalidateCatalogTree();
 const bad=fakeSql({fail:true});
 await assert.rejects(getCatalogTree(bad.run),/simulated database failure/);
 const good=fakeSql();
 const tree=await getCatalogTree(good.run);
 assert.equal(tree.length,1);
 assert.equal(good.state.queries,3);
});

test('separate request scopes do not share pending database I/O',async()=>{
 invalidateCatalogTree();
 const first=fakeSql(), second=fakeSql();
 await Promise.all([
  requestDbScope.run({},()=>getCatalogTree(first.run)),
  requestDbScope.run({},()=>getCatalogTree(second.run))
 ]);
 assert.equal(first.state.queries,3);
 assert.equal(second.state.queries,3);
});
test('invalidate while reading prevents old response overwriting shared TTL cache',async()=>{
 invalidateCatalogTree();
 const old=fakeSql();
 const pending=requestDbScope.run({},()=>getCatalogTree(old.run));
 invalidateCatalogTree();
 const fresh=fakeSql();
 await requestDbScope.run({},()=>getCatalogTree(fresh.run));
 await pending;
 const later=fakeSql();
 await getCatalogTree(later.run);
 assert.equal(later.state.queries,0,'stale pending read must not replace fresh global TTL cache');
});

test('failed request-local tree promise is discarded for retry in same request',async()=>{
 invalidateCatalogTree();
 const bad=fakeSql({fail:true});
 const good=fakeSql();
 await requestDbScope.run({}, async()=>{
  await assert.rejects(getCatalogTree(bad.run),/simulated database failure/);
  const result=await getCatalogTree(good.run);
  assert.equal(result.length,1);
  assert.equal(good.state.queries,3);
 });
});

test('schema migration promises never cross concurrent Worker request contexts',async()=>{
 const {healRun}=await import('../../src/lib/schema-heal.ts');
 const makeRun=()=>{
   const stats={selects:0,ddl:0};
   const run=async(query)=>{
     if(query.startsWith('SELECT')){
       stats.selects++;
       if(stats.selects===1)throw Error('column "isHidden" does not exist');
       return [];
     }
     stats.ddl++;
     await new Promise(r=>setTimeout(r,1));
     return [];
   };
   return {run,stats};
 };
 const a=makeRun(),b=makeRun();
 await Promise.all([
   requestDbScope.run({},()=>healRun(a.run)('SELECT "isHidden" FROM "Product"')),
   requestDbScope.run({},()=>healRun(b.run)('SELECT "isHidden" FROM "Product"'))
 ]);
 assert.equal(a.stats.selects,2);
 assert.equal(b.stats.selects,2);
 assert(a.stats.ddl>0&&b.stats.ddl>0,'Each request must run its own migration I/O');
 assert.equal(a.stats.ddl,b.stats.ddl);
});

test('schema healing coalesces concurrent migration attempts inside same request',async()=>{
 const {healRun}=await import('../../src/lib/schema-heal.ts');
 const stats={firstRead:0,ddl:0};
 const run=async(query)=>{
   if(query.startsWith('SELECT')) {
     stats.firstRead++;
     if(stats.firstRead<=2)throw Error('column "isHidden" does not exist');
     return [];
   }
   stats.ddl++;
   await new Promise(r=>setTimeout(r,1));
   return [];
 };
 await requestDbScope.run({},async()=>{
   const a=healRun(run),b=healRun(run);
   await Promise.all([a('SELECT "isHidden" FROM "Product"'),b('SELECT "isHidden" FROM "Product"')]);
 });
 assert.equal(stats.firstRead,4);
 assert(stats.ddl>0 && stats.ddl<35,'Should run one migration batch, not two');
});

test('schema healing failure does not poison future retry in same request',async()=>{
 const {healRun}=await import('../../src/lib/schema-heal.ts');
 let firstRead=true, firstMigration=true, ddl=0;
 const run=async(query)=>{
   if(query.startsWith('SELECT')){
     if(firstRead){firstRead=false;throw Error('column "isHidden" does not exist');}
     return [];
   }
   ddl++;
   if(firstMigration){firstMigration=false;throw Error('migration failed');}
   return [];
 };
 await requestDbScope.run({},async()=>{
   const a=healRun(run);
   await assert.rejects(a('SELECT "isHidden" FROM "Product"'),/migration failed/);
   // A fresh attempt in this request should not reuse a rejected global Promise.
   firstRead=true;
   await a('SELECT "isHidden" FROM "Product"');
 });
 assert(ddl>2);
});
