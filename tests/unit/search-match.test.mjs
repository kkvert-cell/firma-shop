import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchVariants, searchPredicates, escapeSearchLike } from '../../src/lib/search-match.ts';

test('preserves original queries and exact SKU tokens', () => {
  assert.deepEqual(searchVariants('126306'), ['126306']);
  assert.deepEqual(searchVariants('150'), ['150']);
  assert.deepEqual(searchVariants('штанген'), ['штанген']);
});
test('covers observed typos and language variants', () => {
  assert.deepEqual(searchVariants('мултиметр'), ['мултиметр','мультиметр']);
  assert.deepEqual(searchVariants('отвертка'), ['отвертка','викрутк']);
  assert.deepEqual(searchVariants('викрутка'), ['викрутка','отвертк']);
  assert.deepEqual(searchVariants('аненг'), ['аненг','aneng']);
  assert.deepEqual(searchVariants('ANENG'), ['ANENG','аненг']);
  assert.deepEqual(searchVariants('шуруповерт'), ['шуруповерт','шурупокрут']);
});
test('escapes LIKE wildcards and keeps query values out of SQL', () => {
  assert.equal(escapeSearchLike('100%_\\test'), '100\\%\\_\\\\test');
  const params=[];
  const sql=searchPredicates(['мултиметр','100%_'],params);
  assert.deepEqual(params,['%мултиметр%','%мультиметр%','%100\\%\\_%']);
  assert.match(sql.product,/p\.sku ILIKE \$3/);
  assert.match(sql.category,/c\.name ILIKE \$2/);
  assert.doesNotMatch(sql.product,/100%_/);
});
test('AND across tokens; OR across aliases', () => {
  const params=[];
  const sql=searchPredicates(['отвертка','150'],params);
  assert.equal(params.length,3);
  assert.match(sql.product,/\) OR \(/);
  assert.match(sql.product,/\) AND \(/);
  assert.match(sql.category,/\) AND \(/);
});
