import type { Metadata } from "next";
import SitePageView from "@/components/SitePageView";
import { SELLER } from "@/lib/legal";
import { SHOP_PHONE, SITE_URL } from "@/lib/site";

// Текст сторінки редагується в адмінці (Сторінки → Про нас) і читається з бази під час запиту
export const dynamic = "force-dynamic";

const URL = `${SITE_URL}/about`;

export const metadata: Metadata = {
  title: "Про нас — Firma SHOP",
  description: "Firma SHOP — український інтернет-магазин. Як ми працюємо, способи оплати та доставки, наші принципи та інформація про продавця.",
  alternates: { canonical: URL },
};

export default function AboutPage() {
  const ld = {
    "@context": "https://schema.org",
    "@type": "AboutPage",
    name: "Про нас",
    url: URL,
    inLanguage: "uk",
    mainEntity: { "@type": "Organization", name: "Firma SHOP", url: SITE_URL, telephone: SHOP_PHONE, email: SELLER.email },
  };
  return <SitePageView slug="about" ld={ld} />;
}
