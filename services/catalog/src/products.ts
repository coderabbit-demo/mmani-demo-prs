import type { DatabaseSync } from "node:sqlite";
import type { Category, Product, ReservationLine } from "../../../packages/contracts/src/catalog.ts";
import { HttpError } from "../../../packages/service-kit/src/http.ts";

interface ProductRow {
  sku: string;
  name: string;
  category: Category;
  price_cents: number;
  stock: number;
  rating_count: number | null;
  rating_average: number | null;
}

function toProduct(row: ProductRow): Product {
  return {
    sku: row.sku,
    name: row.name,
    category: row.category,
    priceCents: row.price_cents,
    stock: row.stock,
    ratingCount: row.rating_count ?? 0,
    ratingAverage: row.rating_average ?? null,
  };
}

// Each product joined to its rating summary (see product_rating_summary in db.ts).
const SELECT_ALL_PRODUCTS =
  "SELECT p.*, r.rating_count, r.rating_average FROM products p LEFT JOIN product_rating_summary r ON r.sku = p.sku ORDER BY p.name";
const SELECT_PRODUCTS_IN_CATEGORY =
  "SELECT p.*, r.rating_count, r.rating_average FROM products p LEFT JOIN product_rating_summary r ON r.sku = p.sku WHERE p.category = ? ORDER BY p.name";
const SELECT_PRODUCT =
  "SELECT p.*, r.rating_count, r.rating_average FROM products p LEFT JOIN product_rating_summary r ON r.sku = p.sku WHERE p.sku = ?";

const CATEGORIES = new Set<string>(["apparel", "drinkware", "accessories"]);

/** All products, optionally limited to one category, in name order. */
export function listProducts(db: DatabaseSync, category?: string): Product[] {
  if (category !== undefined && !CATEGORIES.has(category)) {
    throw new HttpError(400, "Unknown category");
  }
  const rows = category
    ? db.prepare(SELECT_PRODUCTS_IN_CATEGORY).all(category)
    : db.prepare(SELECT_ALL_PRODUCTS).all();
  return (rows as unknown as ProductRow[]).map(toProduct);
}

/** One product with its rating summary, or undefined for an unknown SKU. */
export function getProduct(db: DatabaseSync, sku: string): Product | undefined {
  const row = db.prepare(SELECT_PRODUCT).get(sku);
  return row ? toProduct(row as unknown as ProductRow) : undefined;
}

/**
 * Reserve stock for every line or none of them. Runs in one transaction so a
 * shortage on the last line cannot leave earlier lines decremented.
 */
export function reserveStock(db: DatabaseSync, lines: ReservationLine[]): void {
  const decrement = db.prepare(
    "UPDATE products SET stock = stock - ? WHERE sku = ? AND stock >= ?",
  );
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const line of lines) {
      const { changes } = decrement.run(line.quantity, line.sku, line.quantity);
      if (changes !== 1) {
        throw new HttpError(409, `Insufficient stock for ${line.sku}`);
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
