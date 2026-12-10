-- Firma SHOP: SAFE READ-ONLY audit of the REAL homepage collections.
-- Run ONLY in the intended Supabase project's SQL Editor (production when auditing production).
-- No INSERT / UPDATE / DELETE / DDL, no customer/order personal data returned.
-- Mirrors getHomeCollections() logic in src/lib/catalog.ts (8 Dec 2026).
--
-- "On homepage" shows how many REAL items qualify, not 4 demo fixtures.
-- The production storefront shows up to 10 matching items per collection in its data query;
-- the combined homepage UI renders the first 4 of each when >=2 sections are populated.
-- The 'sale' homeFlags label alone never creates an active discount.
-- "Recent orders" below means orders in THIS site's "Order" tables; it does not
-- automatically include marketplace/KeyCRM orders unless they were imported here.

WITH first_import AS (
  SELECT MIN("createdAt") AS first_created_at FROM "Product"
),
product_rules AS (
  SELECT
    (p."isHidden" = false
      AND p."isAvailable" = true
      AND p.price > 0
      AND EXISTS (
        SELECT 1 FROM "ProductImage" img WHERE img."productId" = p.id
      )) AS visible_for_home,
    ('hit' = ANY(p."homeFlags")) AS hit_manual,
    ('new' = ANY(p."homeFlags")) AS new_manual,
    ('sale' = ANY(p."homeFlags")) AS sale_manual,
    EXISTS (
      SELECT 1
      FROM "OrderItem" oi
      JOIN "Order" o ON o.id = oi."orderId"
      WHERE oi."productId" = p.id
        AND o."createdAt" > now() - interval '90 days'
        AND o.status::text <> 'CANCELLED'
    ) AS hit_automatic,
    (p."createdAt" > now() - interval '30 days'
      AND p."createdAt" > fi.first_created_at + interval '1 day') AS new_automatic,
    (p.name !~* '\m(окуляр|очк[иіа]|очков|очків|glasses|blue[ -]?block)') AS allowed_new,
    (p."oldPrice" > p.price
      AND p."saleEndsAt" > now()
      AND (p."saleStartsAt" IS NULL OR p."saleStartsAt" <= now())) AS active_sale
  FROM "Product" p
  CROSS JOIN first_import fi
),
sections AS (
  SELECT 'Хіти продажів'::text AS section,
         visible_for_home AS visible,
         (hit_manual OR hit_automatic) AS candidate,
         hit_manual AS manual_source,
         hit_automatic AS automatic_source
  FROM product_rules
  UNION ALL
  SELECT 'Новинки',
         visible_for_home,
         (allowed_new AND (new_manual OR new_automatic)),
         (allowed_new AND new_manual),
         (allowed_new AND new_automatic)
  FROM product_rules
  UNION ALL
  SELECT 'Акції',
         visible_for_home,
         active_sale,
         sale_manual,
         active_sale
  FROM product_rules
)
SELECT
  section AS "Розділ",
  COUNT(*) FILTER (WHERE visible AND candidate)::int AS "Підходить для головної",
  COUNT(*) FILTER (WHERE candidate)::int AS "Усього кандидатів",
  COUNT(*) FILTER (WHERE candidate AND NOT visible)::int AS "Відсіяно через видимість/залишок/ціну/фото",
  COUNT(*) FILTER (WHERE manual_source)::int AS "З ручною позначкою",
  COUNT(*) FILTER (WHERE automatic_source)::int AS "За автоматичним правилом"
FROM sections
GROUP BY section
ORDER BY CASE section
  WHEN 'Хіти продажів' THEN 1
  WHEN 'Новинки' THEN 2
  ELSE 3
END;

-- Interpretation:
-- 0 in "Підходить для головної" => section stays hidden on production homepage.
-- If ALL THREE sections are empty, PR #18 shows "Товари в наявності" as an honest
-- fallback: real in-stock items with price + image; it never assigns fake hit/new flags.
-- Counts from manual and automatic sources may overlap; do not add them together.
