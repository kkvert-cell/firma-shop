-- Особистий кабінет: «Обране» покупця (зберігається на сервері, доступне на всіх пристроях).
-- Виконувати вручну не обов'язково: сайт сам створює таблицю при першому зверненні (команда безпечна й повторювана).
CREATE TABLE IF NOT EXISTS "CustomerWish" (
  email TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  pos INT NOT NULL DEFAULT 0,
  PRIMARY KEY (email, "productId")
);
