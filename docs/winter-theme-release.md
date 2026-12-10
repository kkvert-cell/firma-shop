# Firma SHOP — winter design release (December 2026)
- **Selected design:** Срібний іній (frost). No experimental selector or other themes on production.
- **Activation:** 01 Dec 2026 00:00 Europe/Kyiv. **Automatic deactivation:** 15 Jan 2027 00:00 Europe/Kyiv. Uses fixed UTC+02 offsets (Kyiv winter time).
- **Code:** `src/lib/winter-season.ts` controls `<html data-holiday-theme="frost">` and the optional server-rendered `WinterRibbon` in the root layout. All holiday styles are scoped to the HTML attribute. Existing product, catalogue, basket, checkout, order API and SEO content are unchanged.
- **Manual emergency off:** remove `data-holiday-theme` on `src/app/layout.tsx` and the `WinterRibbon` rendering line in a hotfix, or roll back Cloudflare Worker to the previous version. No database migration.
- **Testing:** PR #19 tests use staging Hyperdrive only. Production uses its existing Hyperdrive. Order submission is disabled in Preview.
- **Google Merchant Center:** this release does not alter item prices, stock, shipping/payment, terms or merchant identity.
- **Backup:** no database backup created; owner explicitly chose release without one. Worker rollback does not restore database data.
