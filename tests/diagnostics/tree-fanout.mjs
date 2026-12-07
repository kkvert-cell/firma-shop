// Confirm the cold-cache tree query fanout from actual repository code.
// This is a DB-free reproduction, not a claim of a production DB failure.
import {getCatalogTree,invalidateCatalogTree} from '../../src/lib/catalog-tree.ts';
import assert from 'node:assert/strict';
let calls=0,active=0,peak=0;
const mock=async(_sql,_params)=>{
 calls++;active++;peak=Math.max(peak,active);
 await new Promise(r=>setTimeout(r,65));
 active--;
 return [];
};
invalidateCatalogTree();
await Promise.all([getCatalogTree(mock),getCatalogTree(mock)]);
assert.equal(calls,6,'Two independent cold tree reads should each start 3 SQL queries');
assert.equal(peak,6,'Cold concurrent reads start 6 queries before either resolves');
console.log('FANOUT '+JSON.stringify({parallelTreeCalls:2,totalQueries:calls,peakSimultaneousQueries:peak,explanation:'Both cold reads began 3 SQL statements before module cache filled.'}));
invalidateCatalogTree();
calls=0;active=0;peak=0;
await getCatalogTree(mock);
await getCatalogTree(mock);
assert.equal(calls,3,'Warm tree read must reuse module cached result');
console.log('WARM_TREE '+JSON.stringify({treeCalls:2,totalQueries:calls,peakSimultaneousQueries:peak}));
