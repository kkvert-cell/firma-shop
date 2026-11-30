-- ОТЧЁТ О СОСТОЯНИИ БАЗЫ (только чтение, данные не меняются). Результат: список «показатель — значение», его удобно читать целиком.
-- Выполнить в Supabase → SQL Editor восстановленного проекта и прислать мне результат (паролей и личных данных там нет).
SELECT n AS "№", показатель, значение FROM (VALUES
  (1,  'товаров',                                   (SELECT count(*) FROM "Product")::text),
  (2,  'категорий',                                 (SELECT count(*) FROM "Category")::text),
  (3,  'со скидкой',                                (SELECT count(*) FROM "Product" WHERE "oldPrice" > price)::text),
  (4,  'скидка БЕЗ даты окончания',                 (SELECT count(*) FROM "Product" WHERE "oldPrice" > price AND "saleEndsAt" IS NULL)::text),
  (5,  'акций, срок которых уже истёк',             (SELECT count(*) FROM "Product" WHERE "saleEndsAt" IS NOT NULL AND "saleEndsAt" <= now())::text),
  (6,  'акций с датой в будущем',                   (SELECT count(*) FROM "Product" WHERE "saleEndsAt" > now())::text),
  (7,  'ближайшее окончание акции',                 (SELECT min("saleEndsAt")::text FROM "Product" WHERE "saleEndsAt" > now())),
  (8,  'флаг sale',                                 (SELECT count(*) FROM "Product" WHERE 'sale' = ANY("homeFlags"))::text),
  (9,  'флаг new',                                  (SELECT count(*) FROM "Product" WHERE 'new' = ANY("homeFlags"))::text),
  (10, 'флаг hit',                                  (SELECT count(*) FROM "Product" WHERE 'hit' = ANY("homeFlags"))::text),
  (11, 'товаров с закреплёнными полями',            (SELECT count(*) FROM "Product" WHERE cardinality("lockedFields") > 0)::text),
  (12, 'записей изображений',                       (SELECT count(*) FROM "ProductImage")::text),
  (13, 'записей истории цен',                       (SELECT count(*) FROM "PriceLog")::text),
  (14, 'заказов',                                   (SELECT count(*) FROM "Order")::text),
  (15, 'последний номер заказа',                    (SELECT max("orderNumber") FROM "Order")),
  (16, 'счётчик номеров заказов',                   (SELECT last_value FROM "OrderNumberSeq")::text),
  (17, 'таблиц в базе',                             (SELECT count(*) FROM pg_tables WHERE schemaname = 'public')::text),
  (18, 'из них с включённой защитой RLS',           (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relrowsecurity)::text),
  (19, 'режим каталога',                            (SELECT value FROM "SyncState" WHERE key = 'catalog_mode')),
  (20, 'зависших замков синхронизации',             (SELECT count(*) FROM "SyncState" WHERE key LIKE 'lock:%')::text)
) AS t(n, показатель, значение) ORDER BY n;
