# Firma SHOP — PR #18: выпуск без риска для production

Состояние зафиксировано **08.12.2026**. Этот документ — инструкция, **не разрешение на merge/deploy**.

## 1. Что проверено

- Бренд: **Firma SHOP**. Рабочий сайт: `https://firmashop.com.ua`.
- PR #18 из `integration/responsive-storefront-design-2026-12-08` в `main` — Draft, не объединён.
- **Production Supabase:** проект **FIRMASHOP** (`digzohgbdsxtikhrfpye`), 1 727 товаров, 216 категорий, 11 538 записей фото, 5 заказов и 5 позиций заказов; ~30 MB размер БД; 1 031 товар виден, доступен, с положительной ценой и фото.
- **Staging:** проект **firmashop-staging** (`zpslzudlqanrnxezoati`), 72 товара, 30 записей категорий, 352 записи фото; 0 заказов; 4 демонстрационных «Хита» и 4 «Новинки». **Не копировать** демо-отметки в production.
- Подборки по реальным данным production (read-only SQL): 2 «Хіта продажів», 4 «Новинки», 0 действующих «Акцій».
- Из шести реальных товаров четыре есть в staging: ANENG SL103, паяльник 908S, FNIRSI HT-P1B и FNIRSI DWS-P2. GN703 и FNIRSI TSG-6020 отсутствуют в ограниченном staging-каталоге; они есть в production. В staging-live smoke добавлен read-only контроль реальных четырёх страниц на 390/1440 px.
- Отдельная настройка Preview Hyperdrive; production ID `HYPERDRIVE` в `wrangler.json` не меняется.
- При добавлении нового коммита повторно проверять **все CI на актуальном HEAD**, включая browser smoke tests и staging live.
- SQL-диагностика количества товаров: `sql/audit-home-collections-readonly.sql`.

## 2. Обязательная резервная копия — до merge

**ВНИМАНИЕ:** организация Supabase использует тариф **Free**. Автоматические ежедневные резервные копии недоступны. Dashboard-коннектор Supabase не создаёт полноценный скачиваемый backup за нас. **Пока нет проверенного backup — merge запрещён.**

Официальный способ: на **своём доверенном компьютере** запустить Supabase CLI для **production FIRMASHOP**, выгрузив отдельно роли, схему и данные. Перед началом проверить `supabase --help` и `supabase db dump --help`. Рабочий URL БД взять в Supabase Dashboard нужного проекта; задавать его только в локальном окружении, **не присылать в чат и не записывать в GitHub**.

Пример для Bash/zsh на компьютере с установленными Supabase CLI и Docker и **уже настроенной локальной** переменной `SUPABASE_DB_URL` (CLI v3; для Windows PowerShell синтаксис переменных отличается):

```sh
supabase db dump --remote="$SUPABASE_DB_URL" -f roles.sql --role-only
supabase db dump --remote="$SUPABASE_DB_URL" -f schema.sql
supabase db dump --remote="$SUPABASE_DB_URL" -f data.sql --data-only --use-copy -x "storage.buckets_vectors" -x "storage.vector_indexes"
```

Убедиться, что все 3 файла созданы, **не пустые** и сохранены в безопасном месте **вне публичного репозитория**. Желательно проверить восстановление в изолированную временную PostgreSQL базу. Бэкап данных БД **не является** бэкапом объектов Supabase Storage; если Storage используется, сохранять его объекты отдельно.

**Никогда не коммитить и не прикладывать backup к публичному `kkvert-cell/firma-shop`, PR, GitHub Actions artifacts или issue.** Резервная копия может содержать контактные данные заказчиков.

Источники:
- https://supabase.com/docs/guides/platform/backups
- https://supabase.com/docs/guides/deployment/ci/backups

## 3. Сохранить путь быстрого отката Cloudflare

Перед merge открыть **Cloudflare Dashboard → Workers & Pages → firma-shop → Deployments**, зафиксировать ID и время **текущей стабильной версии Worker**, не изменяя настройки. Проверить, что у неё доступно действие **Rollback**. Резервный git-коммит `main` до PR #18: `57f2817c199cf48ae4d0dca3775671eecf9e683b` (проверить повторно прямо перед выпуском).

Rollback Cloudflare возвращает **код и Worker-конфигурацию**, но **не откатывает Supabase Postgres** и изменения данных.

Источник: https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/

## 4. Контроль перед публикацией

- [ ] Все обязательные GitHub Actions на текущем HEAD успешны.
- [ ] Проверены `staging-live-verification` и `staging-desktop-tablet-visual-check` — HTML, фото, overflow, меню, каталог, товар, локальная корзина.
- [ ] Четыре реальные товарные страницы на Preview прошли проверки цен и фото на 390/1440 px.
- [ ] Проверена **ручная** навигация по Preview с реального iPhone и компьютера; заказ **не** отправляем.
- [ ] Сохранены **production** backup и ID действующего Cloudflare Worker; подтверждено, что можно восстановить.
- [ ] Зафиксированы production платёжные методы, доставка, покупательская корзина и доступ к админке.
- [ ] Владелец явно разрешил объединить PR #18.

## 5. Выпуск и откат

1. Только после выполнения всех условий — merge PR #18 в `main` (этот merge обычно запускает production deploy).
2. Проверить после деплоя главную (ожидается 2 реальных хита и 4 новинки, если исходные данные не изменились), каталог, мобильное меню, товар, корзину, админку, контакты и доступность платежей/доставки, **без создания фальшивого заказа**.
3. При критической ошибке Cloudflare — rollback на зафиксированную рабочую версию; проверить домен и основные страницы.
4. Если проблема в данных Postgres, rollback Worker недостаточен — использовать отдельно проверенную копию базы.

**До явного разрешения:** никаких правок/удалений production БД, никаких подставных продаж, никаких merge или deploy.
