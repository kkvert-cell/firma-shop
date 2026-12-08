-- Firma SHOP — DEMO HOME COLLECTIONS; STAGING ONLY.
-- These flags are sample UI fixtures, not proof of product sales or arrival dates.
-- ONLY in Supabase project firmashop-staging after importing the public catalog.
-- Does not edit prices, availability, customers, orders or production settings.
BEGIN;
DO $staging_guard$
DECLARE n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "SyncState" WHERE "key"='staging_seed_confirmed' AND "value"='firmashop-staging') THEN
    RAISE EXCEPTION 'NOT STAGING: required confirmation marker is absent';
  END IF;
  SELECT COUNT(*) INTO n FROM "Product" p
  WHERE p.sku LIKE 'prom-%' AND p."isHidden"=false AND p."isAvailable"=true
    AND p.price > 0
    AND p.name !~* '(окуляр|очк[иіа]|очков|очків|glasses|blue[ -]?block)'
    AND EXISTS (SELECT 1 FROM "ProductImage" i WHERE i."productId"=p.id);
  IF n < 8 THEN RAISE EXCEPTION 'Not enough eligible staging demo products: %', n; END IF;
END $staging_guard$;
CREATE TEMP TABLE _firma_demo_home_ranked ON COMMIT DROP AS
SELECT id,ROW_NUMBER() OVER(ORDER BY category_rank,"categoryId",sku) AS seq FROM (
  SELECT p.id,p."categoryId",p.sku,
         ROW_NUMBER() OVER(PARTITION BY p."categoryId" ORDER BY p.sku) AS category_rank
  FROM "Product" p
  WHERE p.sku LIKE 'prom-%' AND p."isHidden"=false AND p."isAvailable"=true
    AND p.price > 0 AND p.name !~* '(окуляр|очк[иіа]|очков|очків|glasses|blue[ -]?block)'
    AND EXISTS (SELECT 1 FROM "ProductImage" i WHERE i."productId"=p.id)
) eligible;
UPDATE "Product" p SET "homeFlags"=array_append(COALESCE(p."homeFlags",ARRAY[]::text[]),'hit')
FROM _firma_demo_home_ranked r
WHERE p.id=r.id AND r.seq BETWEEN 1 AND 4 AND NOT ('hit'=ANY(COALESCE(p."homeFlags",ARRAY[]::text[])));
UPDATE "Product" p SET "homeFlags"=array_append(COALESCE(p."homeFlags",ARRAY[]::text[]),'new')
FROM _firma_demo_home_ranked r
WHERE p.id=r.id AND r.seq BETWEEN 5 AND 8 AND NOT ('new'=ANY(COALESCE(p."homeFlags",ARRAY[]::text[])));
COMMIT;
-- Verify UI fixtures are available to the existing homepage queries.
SELECT 'demo_hits' AS block,COUNT(*) AS n FROM "Product" p
WHERE p.sku LIKE 'prom-%' AND 'hit'=ANY(p."homeFlags") AND p."isHidden"=false AND p."isAvailable"=true AND p.price>0
 AND EXISTS(SELECT 1 FROM "ProductImage" i WHERE i."productId"=p.id)
UNION ALL
SELECT 'demo_new',COUNT(*) FROM "Product" p
WHERE p.sku LIKE 'prom-%' AND 'new'=ANY(p."homeFlags") AND p."isHidden"=false AND p."isAvailable"=true AND p.price>0
 AND p.name !~* '(окуляр|очк[иіа]|очков|очків|glasses|blue[ -]?block)'
 AND EXISTS(SELECT 1 FROM "ProductImage" i WHERE i."productId"=p.id);
