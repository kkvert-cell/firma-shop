import Link from "next/link";
import FrostFooterOrnament from "./FrostFooterOrnament";
import { legalPages } from "@/lib/legal-pages";
import CopyrightYear from "@/components/CopyrightYear";
import { SHOP_PHONE, SHOP_PHONE_TEXT, SITE_NAME } from "@/lib/site";

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      {/* Invisible outside the chosen frost concept; no commercial claims or offers. */}
      <div className="frost-footer-wish">
        <FrostFooterOrnament side="left" />
        <div className="frost-footer-message">
          <span className="frost-footer-label">❄ СВЯТКОВИЙ НАСТРІЙ</span>
          <strong>З прийдешнім Новим роком та Різдвом!</strong>
          <span>Нехай у новому році буде більше натхнення, тепла і вдалих проєктів.</span>
        </div>
        <FrostFooterOrnament side="right" />
      </div>
      <div className="footer-brand" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/mark-64.png" width={28} height={28} alt="" />
        <span className="brand-text"><small>FIRMA</small><b>SHOP</b></span>
      </div>
      <nav aria-label="Умови">
        <Link href="/about">Про нас</Link>
        <Link href="/contacts">Контакти</Link>
        {legalPages().filter((p) => p.slug !== "black-friday").map((p) => (
          <Link key={p.slug} href={`/info/${p.slug}`}>{p.title.replace(" (договір купівлі-продажу)", "")}</Link>
        ))}
      </nav>
      <p className="muted small">
        {SITE_NAME} · <a href={`tel:${SHOP_PHONE}`}>{SHOP_PHONE_TEXT}</a>
      </p>
      <p className="footer-copy">
        <CopyrightYear serverYear={new Date().getFullYear()} name={SITE_NAME} />
      </p>
    </footer>
  );
}
