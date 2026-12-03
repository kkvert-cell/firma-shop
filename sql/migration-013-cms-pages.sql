-- Тексти службових сторінок, які редагуються з адмінки (Адмінка → Сторінки).
-- Виконувати вручну не обов'язково: таблиця "CmsPage" є в схемі проєкту, а якщо її немає, сайт створює її сам при першому зверненні.
-- Команда безпечна й повторювана: якщо таблиця вже є, нічого не змінюється.
CREATE TABLE IF NOT EXISTS "CmsPage" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "slug" TEXT NOT NULL UNIQUE,
  "title" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "seoTitle" TEXT,
  "seoDescription" TEXT
);
