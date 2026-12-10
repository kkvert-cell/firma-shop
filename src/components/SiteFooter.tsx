import Link from "next/link";
import { legalPages } from "@/lib/legal-pages";
import CopyrightYear from "@/components/CopyrightYear";
import { SHOP_PHONE, SHOP_PHONE_TEXT, SITE_NAME } from "@/lib/site";

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      {/* Invisible outside the chosen frost concept; no commercial claims or offers. */}
      <div className="frost-footer-wish">
        <svg className="frost-footer-branches" viewBox="0 0 156 92" fill="none" aria-hidden="true" focusable="false">
          <path d="M0 65C32 58 62 46 116 10" stroke="#8DB8C4" strokeWidth="3" strokeLinecap="round" />
          <path d="M18 61L3 36M18 61L12 87M35 56L20 24M35 56L32 87M54 48L48 18M54 48L74 80M74 39L80 12M74 39L106 60M95 25L108 6M95 25L128 36" stroke="#639C96" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M8 42L4 38M12 83L10 88M21 28L17 20M35 83L35 89M48 22L47 15M74 77L79 86M80 16L84 9M106 57L113 64" stroke="#D9F8F9" strokeWidth="2" strokeLinecap="round" />
          <g fill="#DAF1F7" stroke="#BBDDE8" strokeWidth="1.1">
            <circle cx="72" cy="59" r="5" />
            <circle cx="121" cy="19" r="8" />
            <circle cx="145" cy="52" r="5" />
          </g>
          <path d="M133 7v12m-6-6h12M144 76v10m-5-5h10" stroke="#8FBBCB" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <div className="frost-footer-message">
          <span className="frost-footer-label">❄ СВЯТКОВИЙ НАСТРІЙ</span>
          <strong>З прийдешнім Новим роком та Різдвом!</strong>
          <span>Нехай у новому році буде більше натхнення, тепла і вдалих проєктів.</span>
        </div>
        <svg className="frost-footer-branches frost-footer-branches-right" viewBox="0 0 156 92" fill="none" aria-hidden="true" focusable="false">
          <path d="M0 65C32 58 62 46 116 10" stroke="#8DB8C4" strokeWidth="3" strokeLinecap="round" />
          <path d="M18 61L3 36M18 61L12 87M35 56L20 24M35 56L32 87M54 48L48 18M54 48L74 80M74 39L80 12M74 39L106 60M95 25L108 6M95 25L128 36" stroke="#639C96" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M8 42L4 38M12 83L10 88M21 28L17 20M35 83L35 89M48 22L47 15M74 77L79 86M80 16L84 9M106 57L113 64" stroke="#D9F8F9" strokeWidth="2" strokeLinecap="round" />
          <g fill="#DAF1F7" stroke="#BBDDE8" strokeWidth="1.1"><circle cx="72" cy="59" r="5" /><circle cx="121" cy="19" r="8" /><circle cx="145" cy="52" r="5" /></g>
          <path d="M133 7v12m-6-6h12M144 76v10m-5-5h10" stroke="#8FBBCB" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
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
