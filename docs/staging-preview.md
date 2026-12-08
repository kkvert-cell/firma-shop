# Firmashop: isolated Cloudflare Preview (PR #18)

This guide is for **Worker Preview builds only**. It does **not** deploy to
`firmashop.com.ua`, modify the production Supabase database, or merge PR #18.

## 1. Create a separate Supabase database

Preferred for a Free plan: create a **new Supabase project**, e.g.
`firmashop-staging` (Supabase Free allows up to two projects across
organizations where you are an owner/admin, subject to current limits).

For Pro, Supabase Branching is an option, but branch compute is billed.
Do **not** enable `Include data` (no customer or order records in Preview).
Unlike a separate project, Supabase Branching can have merge-to-production
controls, so be careful which project/branch is selected.

If using a new, empty Supabase project, open its **SQL Editor** and apply,
**in this order and only in the test project**:

1. `sql/supabase-schema.sql` — database structure.
2. `sql/supabase-security.sql` — close public table access.

Confirm that `Category`, `Product`, `ProductImage`, `Brand`, and other
tables exist. The empty catalog won't show product cards: populate **only
non-personal demo/catalog records** (categories, products, product images,
brands, attributes). Never copy `Order`, `User`, `Customer`,
`CustomerAddress`, `Payment`, `Admin`, tokens, passwords, or personal data.

### Demo homepage collections in an isolated staging sample

The public Merchant feed contains product prices/categories/images, but **does not contain** the `homeFlags` used by the homepage for Hits and New Arrivals, nor real sales stats. A newly imported snapshot gets products of almost identical `createdAt`, so the deliberate first-import exclusion for new arrivals also applies. Consequently the homepage correctly hides empty collections and shows the available-products fallback.

**To test those UI sections** (not to claim real sales or real arrival dates), run
[`sql/staging-demo-home-collections.sql`](../sql/staging-demo-home-collections.sql)
manually **ONLY in `firmashop-staging`**, after the imported catalog and the
`staging_seed_confirmed = firmashop-staging` marker. It changes only the
`homeFlags` field on a small sample of public in-stock seeded products; it
does not copy any production data or create orders. Expected verification:
`demo_hits >= 4` and `demo_new >= 4`. The script is repeatable and
refuses to run without the marker. Never apply it in production.

Once applied, reload the Preview homepage and `/collection/hits` and
`/collection/new`; no worker redeploy is necessary because the homepage
is dynamic. This is staging data repair, not a production design change.

## 2. Create a staging Cloudflare Hyperdrive

Cloudflare Dashboard → **Hyperdrive** → **Create Configuration**.
Name: `firmashop-staging`.

Select the **Direct connection** string from the *staging* Supabase
Database/Connect page (not production; not Transaction Pooler).
Enter it in Cloudflare's private UI, never in GitHub, screenshots, or chat.
Hyperdrive verifies connection on creation.

Copy **only the new Hyperdrive ID** (32 hex characters). Verify it differs
from the production binding ID in `wrangler.json`.

## 3. Configure Cloudflare Workers Builds

Cloudflare → Workers & Pages → `firma-shop` → Settings → **Builds**:

- Production branch stays `main`, deploy command stays unchanged.
- Enable **Preview Builds** for the design branch.
- Build command stays `npm run build:worker`.
- The **default** Preview command, `npx wrangler preview`, is sufficient.
- `wrangler.json` in this design branch already contains **only Preview**
  bindings under `previews.hyperdrive` (staging ID) and the runtime
  `FIRMA_PREVIEW=on`, `DB_DRIVER=hyperdrive`, `SYNC_ENABLED=off`,
  `PAGE_CACHE=off` variables.
- A custom command, `node scripts/prepare-preview.mjs && npx wrangler preview`,
  is also supported, but is **not required**. The script now reads the
  committed staging ID when build variables are absent. If the optional
  `STAGING_HYPERDRIVE_ID` build variable exists, it **must match**.
- A Hyperdrive ID is not a database password, so keeping the staging ID in
  the **Preview-only** Wrangler block is safe. Never commit the Supabase
  connection string, database password, or any production API keys.

**Observed Cloudflare failure:** the build log for commit `850fdbe` still
used `npx wrangler preview`, with `Build variables: None`, then failed
because `previews` was missing in its Wrangler checkout. The fix is to
commit the `previews` block **to this branch**; no Cloudflare build-variable
or custom Preview command is necessary. The production `hyperdrive` block
has not changed.

If Preview Base has any secrets, **do not import production secrets**.
The staging Preview should have no production `DATABASE_URL`,
`KEYCRM_API_KEY`, payment secrets, SMTP credentials, Prom tokens, or
notification tokens. Keep third-party side effects disabled.

After saving these settings, retry the most recent Cloudflare Preview build
for PR #18. Check the build log for the printed preview URL, or locate
it in the Previews tab. Use a private Access policy before sharing the URL:
Worker Previews are public by default.

## 4. Preview safety behavior

For requests with the runtime `FIRMA_PREVIEW=on` flag, `worker.ts`:

- Uses only Preview Hyperdrive, not production legacy redirects.
- Adds `X-Robots-Tag: noindex, nofollow, noarchive`; serves
  `robots.txt` with `Disallow: /`.
- Disables server-side page caching.
- Blocks customer/account/admin/order pages and non-allowlisted APIs.
- Allows only GET/HEAD storefront browsing plus the **read-only**
  `POST /api/cart/check`. Real order submission is **blocked (403)**.
- Cron triggers do not fire on Worker Previews. This doesn't excuse
  copying production API keys: never copy them.

This is a design/functional Preview, **not an order-taking site**.

## 5. Acceptance checks

- Browse the Preview homepage and real seeded categories/products.
- Desktop and mobile 390, 768, 1024, 1440, 1920 px.
- Confirm no horizontal scrolling, filters/sort/subcategories work, and
  product images, price and cart interactions are correct.
- `/robots.txt` returns `Disallow: /`; HTML sends `X-Robots-Tag: noindex`.
- `POST /api/orders` returns HTTP 403; **never submit actual orders**.
- Preview staging Hyperdrive ID != production ID.
- `firmashop.com.ua` stays unchanged until a separate release decision.
- Before releasing, test real catalog against staging and prepare Cloudflare
  rollback. Production build must not use Preview-only variables.

## Costs

A second Supabase Free project is free only if an eligible slot remains.
Pro projects/branches incur compute charges; review pricing before creation.

## Related docs

Cloudflare: https://developers.cloudflare.com/workers/previews/configuration/
Cloudflare + Supabase Hyperdrive:
https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/supabase/
Supabase: https://supabase.com/docs/guides/deployment/branching
