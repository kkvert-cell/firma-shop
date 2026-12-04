import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { getRunner, getSitemapData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/catalog`, changeFrequency: "weekly", priority: 0.8 },
    ...["sale", "hits", "new"].map((k) => ({ url: `${SITE_URL}/collection/${k}`, changeFrequency: "daily" as const, priority: 0.6 })),
    ...["oferta", "delivery-and-payment", "returns", "privacy", "akcii", "black-friday"].map((slug) => ({ url: `${SITE_URL}/info/${slug}`, changeFrequency: "yearly" as const, priority: 0.3 })),
    ...["about", "contacts"].map((slug) => ({
      url: `${SITE_URL}/${slug}`,
      changeFrequency: "yearly" as const,
      priority: 0.3,
    })),
  ];
  // Если база не ответила, НЕ отдаём урезанную карту (только статические адреса) как успешную: Google решил бы,
  // что все товары и категории из сайта исчезли. Ошибка уходит дальше → ответ 5xx; кэш страниц (src/lib/page-cache.ts)
  // в этом случае отдаст последнюю хорошую копию sitemap.xml (до 24 часов) или 503 с Retry-After.
  let data: Awaited<ReturnType<typeof getSitemapData>>;
  try {
    data = await getSitemapData(getRunner());
  } catch (err) {
    console.error("Не вдалося зібрати карту сайту:", err);
    throw err;
  }
  for (const slug of data.categories) entries.push({ url: `${SITE_URL}/catalog/${slug}`, changeFrequency: "daily", priority: 0.7 });
  for (const p of data.products) entries.push({ url: `${SITE_URL}/product/${p.slug}`, lastModified: p.updatedAt, changeFrequency: "daily", priority: 0.6 });
  return entries;
}
