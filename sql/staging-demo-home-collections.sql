-- Firma SHOP: demo-only homepage collections (STAGING ONLY).
-- ONE ATOMIC STATEMENT: no temporary tables or multi-command transactions.
-- Run ONLY in Supabase project firmashop-staging after sample catalog import.
-- These demonstration flags DO NOT represent actual sales or new arrivals.
-- No changes to prices, stock, orders, users, or actual sale promotions.

WITH staging_marker AS (
  SELECT 1 AS ok FROM "SyncState"
  WHERE "key" = 'staging_seed_confirmed' AND "value" = 'firmashop-staging'
),
eligible AS (
  SELECT p.id, p."categoryId", p.sku,
         ROW_NUMBER() OVER (PARTITION BY p."categoryId" ORDER BY p.sku) AS category_rank
  FROM "Product" p
  WHERE p.sku LIKE 'prom-%'
    AND p."isHidden" = false AND p."isAvailable" = true AND p.price > 0
    AND p.name !~* '(окуляр|очк[иіа]|очков|очків|glasses|blue[ -]?block)'
    AND EXISTS (SELECT 1 FROM "ProductImage" i WHERE i."productId" = p.id)
),
ranked AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY category_rank, "categoryId", sku) AS seq
  FROM eligible
  WHERE (SELECT COUNT(*) FROM eligible) >= 8
    AND EXISTS (SELECT 1 FROM staging_marker)
),
selected AS (
  SELECT id, CASE WHEN seq BETWEEN 1 AND 4 THEN 'hit' ELSE 'new' END AS flag
  FROM ranked WHERE seq BETWEEN 1 AND 8
),
changed AS (
  UPDATE "Product" p
  SET "homeFlags" = CASE
    WHEN c.flag = ANY(COALESCE(p."homeFlags", ARRAY[]::text[]))
      THEN COALESCE(p."homeFlags", ARRAY[]::text[])
    ELSE array_append(COALESCE(p."homeFlags", ARRAY[]::text[]), c.flag)
  END
  FROM selected c
  WHERE p.id = c.id
  RETURNING c.flag AS assigned_flag
)
SELECT 'Хіти — демонстраційні товари' AS block, COUNT(*) AS products
FROM changed WHERE assigned_flag = 'hit'
UNION ALL
SELECT 'Новинки — демонстраційні товари', COUNT(*)
FROM changed WHERE assigned_flag = 'new';

-- Expected: 4 hits and 4 new arrivals. Zero means no marker or too few eligible samples.
