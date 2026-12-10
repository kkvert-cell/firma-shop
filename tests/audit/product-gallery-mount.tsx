import React from "react";
import { createRoot } from "react-dom/client";
import ProductGallery from "../../src/components/ProductGallery";

const image = (color: string) =>
  "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="' + color + '"/></svg>'
  );

const root = document.querySelector("#root");
if (!root) throw Error("Missing test root");
createRoot(root).render(
  <ProductGallery images={[image("red"), image("blue"), image("green")]} name="Тестер" />
);
