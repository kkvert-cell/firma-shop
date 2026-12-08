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
- Preview command changes to:
  `node scripts/prepare-preview.mjs && npx wrangler preview`
- Add **Build variable** `STAGING_HYPERDRIVE_ID` with the staging
  Hyperdrive ID (no DB connection password).

The script updates `wrangler.json` **only inside Cloudflare's ephemeral
build checkout**, adding `previews.hyperdrive` with the separate ID,
`previews.vars.DB_DRIVER=hyperdrive`,
`previews.vars.FIRMA_PREVIEW=on`,
`previews.vars.PAGE_CACHE=off`, and
`previews.vars.SYNC_ENABLED=off`. The repository's production settings
are not edited.

The script **refuses to run** with an absent/invalid ID or the production
Hyperdrive ID. Do not bypass this check.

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

**Preview rebuild trigger (2026-12-08):** staging Supabase and a separate staging Hyperdrive were created. After setting the build variable and Preview command in Cloudflare, this documentation update requests a fresh Preview build for PR #18. It must not publish to production.\n\n## 5. Acceptance checks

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
