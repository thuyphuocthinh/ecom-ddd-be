// Reads what visitors can browse from the running API and writes load-test/ccu/catalog.json:
// the products (with one in-stock SKU each, for the cart), the categories and the words people search for.
// k6 cannot do this itself: the list is thousands of items long and every virtual user would get its own copy.
//
//   node load-test/ccu/prepare-catalog.mjs                          (BASE defaults to http://localhost/api/v1)
//   BASE=http://localhost:4100/api/v1 node load-test/ccu/prepare-catalog.mjs
import { writeFileSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost/api/v1";
const PAGE_SIZE = 50; // the most the API allows
const MAX_PAGES = Number(process.env.MAX_PAGES ?? 200);

async function getJson(path) {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`GET ${path} answered ${res.status}`);
  return res.json();
}

const products = [];
const words = new Map();
// Numbered pages stop at 1,000 products (page 21 is refused), so the whole list is read with the cursor ("load more")
let cursor = "";
for (let page = 1; page <= MAX_PAGES; page++) {
  const { data = [], meta = {} } = await getJson(`/catalog/products?limit=${PAGE_SIZE}${cursor}`);
  cursor = meta.hasMore && meta.nextCursor ? `&cursor=${encodeURIComponent(meta.nextCursor)}` : "";
  for (const product of data) {
    const sku = (product.skus ?? []).find((item) => item.inStock);
    if (!sku) continue;
    products.push({ id: product.id, skuId: sku.id });
    for (const word of String(product.name ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      if (word.length >= 3) words.set(word, (words.get(word) ?? 0) + 1);
    }
  }
  if (!cursor) break;
}

// The most common words of the product names are what people would type; the rarer ones fill the long tail
const terms = [...words.entries()].sort((a, b) => b[1] - a[1]).slice(0, 80).map(([word]) => word);

// Roots first, then the children of each root: the filter on a category page accepts either
const categories = [];
const { data: roots = [] } = await getJson("/catalog/categories");
for (const root of roots) {
  categories.push(root.id);
  const { data: children = [] } = await getJson(`/catalog/categories?parentId=${encodeURIComponent(root.id)}`);
  for (const child of children) categories.push(child.id);
}

if (products.length < 50 || terms.length < 5 || categories.length < 3) {
  console.error(`Too little to browse: ${products.length} products, ${terms.length} search words, ${categories.length} categories`);
  process.exit(1);
}
writeFileSync(new URL("./catalog.json", import.meta.url), JSON.stringify({ products, terms, categories }));
console.log(`${products.length} products, ${terms.length} search words, ${categories.length} categories -> load-test/ccu/catalog.json`);
