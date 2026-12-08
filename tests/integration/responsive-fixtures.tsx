import React from "react";
import { createRoot } from "react-dom/client";
import CategorySubcategories from "../../src/components/CategorySubcategories";
import ProductGallery from "../../src/components/ProductGallery";

const categories = Array.from({length: 27}, (_, i) => ({
  id: "id-" + i, slug: "category-" + i,
  name: "Інструмент " + (i+1), n: 20 + i, image: null
}));
const photo = (color: string) =>
  "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="'+color+'"/></svg>');
const images = [photo("#d9e8f5"), photo("#d6e5d9"), photo("#f9e4ce")];

const holder = document.querySelector("#react-root");
if (!holder) throw Error("Missing fixture container");
createRoot(holder).render(
  <div>
    <main className="catalog-category-page" id="fixture-catalog">
      <div className="catalog-category-heading"><h1 className="page-title">Каталог інструментів</h1></div>
      <CategorySubcategories subs={categories}/>
      <div className="catalog-layout category-catalog-layout">
        <aside className="catalog-sidebar"><div className="filters-panel">Фільтри</div></aside>
        <section className="catalog-results"><div className="product-grid catalog-product-grid"><a className="product-card">Товар</a></div></section>
      </div>
    </main>
    <main className="product-detail-page" id="fixture-product">
      <div className="pdp pdp-compact-mobile">
        <section className="pdp-gallery-column pdp-media" aria-label="Фотографії товару">
          <ProductGallery images={images} name="Промисловий тестер"/>
        </section>
        <section className="pdp-info pdp-details" aria-label="Інформація та замовлення">
          <div className="pdp-summary">
            <p className="pdp-eyebrow">Інформація про товар</p>
            <h1 className="heading page-title">Промисловий тестер для контролю</h1>
            <div className="pdp-meta">Арт. TEST-001</div>
            <div className="pdp-purchase-panel">
              <div className="pdp-price"><span className="price pdp-price-main">1 275 ₴</span></div>
              <p className="stock-in">В наявності</p>
            </div>
          </div>
          <div className="card buy-box pdp-buy-box">
            <div className="pdp-buy-controls">
              <button className="btn-primary add-btn" type="button">Додати в кошик</button>
              <p><button type="button" className="wish-btn">♡ В обране</button></p>
            </div>
            <ul className="benefits pdp-benefits">
              <li><span><b>Доставка</b>Нова пошта або Укрпошта</span></li>
              <li><span><b>Оплата</b>При отриманні</span></li>
              <li><span><b>Повернення</b>Умови повернення</span></li>
              <li><span><b>Консультація</b>Телефон магазину</span></li>
            </ul>
          </div>
          <nav className="pdp-jump-links"><a href="#specs">Характеристики ↓</a></nav>
        </section>
      </div>
    </main>
  </div>
);
