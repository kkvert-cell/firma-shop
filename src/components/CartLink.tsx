"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cartCount, readCart, subscribeCart } from "@/lib/cart";

export default function CartLink() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const update = () => setN(cartCount(readCart()));
    update();
    return subscribeCart(update);
  }, []);
  return (
    <Link href="/cart" className="header-link cart-link" aria-label={n > 0 ? `Кошик, товарів: ${n}` : "Кошик"}>
      <svg className="header-cart-icon" width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 4h2l2.1 11.5h11.7L21 8H6" />
        <circle cx="9" cy="20" r="1" /><circle cx="18" cy="20" r="1" />
      </svg>
      <span className="cart-link-text">Кошик</span>
      {n > 0 && <span className="cart-badge">{n}</span>}
    </Link>
  );
}
