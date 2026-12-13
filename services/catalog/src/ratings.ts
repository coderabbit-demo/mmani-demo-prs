import type { DatabaseSync } from "node:sqlite";

/**
 * Save a shopper's rating for a product. A shopper has one rating per product, so
 * rating again replaces the earlier one (SC-61 S1).
 */
export function rateProduct(db: DatabaseSync, customerId: string, sku: string, rating: number): void {
  db.prepare(
    "INSERT INTO product_ratings (customer_id, sku, rating, rated_at) VALUES (?, ?, ?, ?) ON CONFLICT (customer_id, sku) DO UPDATE SET rating = excluded.rating, rated_at = excluded.rated_at",
  ).run(customerId, sku, rating, new Date().toISOString());
}
