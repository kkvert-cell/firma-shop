import { getRunner } from "@/lib/catalog";
import { buildGoogleFeed, loadFeedRows } from "@/lib/google-feed";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

// Товарный фид для Google Merchant Center. Обновляется сам: данные берутся из базы при каждом формировании,
// а готовый файл кэшируется на 30 минут (src/lib/page-cache.ts), поэтому нового деплоя для обновления не нужно.
export async function GET() {
  try {
    const rows = await loadFeedRows(getRunner());
    const { xml, stats } = buildGoogleFeed(rows, { siteUrl: SITE_URL, siteName: SITE_NAME });
    return new Response(xml, {
      status: 200,
      headers: {
        "content-type": "application/xml; charset=utf-8",
        "x-feed-items": String(stats.included),
        "x-feed-sale": String(stats.withSale),
      },
    });
  } catch (e) {
    console.error("google feed:", e);
    return new Response("Фід тимчасово недоступний", { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "300", "cache-control": "no-store" } });
  }
}
