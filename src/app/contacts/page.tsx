import type { Metadata } from "next";
import SitePageView from "@/components/SitePageView";
import { SELLER } from "@/lib/legal";
import { SHOP_PHONE, SITE_URL } from "@/lib/site";

// Текст сторінки редагується в адмінці (Сторінки → Контакти) і читається з бази під час запиту
export const dynamic = "force-dynamic";

const URL = `${SITE_URL}/contacts`;

export const metadata: Metadata = {
  title: "Контакти — Firma SHOP",
  description: "Контакти інтернет-магазину Firma SHOP: телефон, електронна пошта, графік роботи, інформація про продавця, доставку та повернення.",
  alternates: { canonical: URL },
};

export default function ContactsPage() {
  const ld = {
    "@context": "https://schema.org",
    "@type": "ContactPage",
    name: "Контакти",
    url: URL,
    inLanguage: "uk",
    mainEntity: { "@type": "Organization", name: "Firma SHOP", url: SITE_URL, telephone: SHOP_PHONE, email: SELLER.email },
  };
  return <SitePageView slug="contacts" ld={ld} />;
}
