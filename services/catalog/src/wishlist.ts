import type { DatabaseSync } from "node:sqlite";
import type { WishlistItem } from "../../../packages/contracts/src/catalog.ts";

interface WishlistRow {
  sku: string;
  name: string;
  price_cents: number;
  added_at: string;
}

/** A shopper's saved products, newest first. */
export function listWishlist(db: DatabaseSync, customerId: string): WishlistItem[] {
  const rows = db
    .prepare(
      "SELECT w.sku, p.name, p.price_cents, w.added_at FROM wishlist_items w JOIN products p ON p.sku = w.sku WHERE w.customer_id = ? ORDER BY w.added_at DESC, w.rowid DESC",
    )
    .all(customerId) as unknown as WishlistRow[];
  return rows.map((row) => ({
    sku: row.sku,
    name: row.name,
    priceCents: row.price_cents,
    addedAt: row.added_at,
  }));
}

/** Save a product to a shopper's wishlist if it is not already saved. */
export function addToWishlist(db: DatabaseSync, customerId: string, sku: string): void {
  db.prepare(
    "INSERT INTO wishlist_items (customer_id, sku, added_at) VALUES (?, ?, ?) ON CONFLICT (customer_id, sku) DO NOTHING",
  ).run(customerId, sku, new Date().toISOString());
}

/** Remove a product from a shopper's wishlist. */
export function removeFromWishlist(db: DatabaseSync, customerId: string, sku: string): void {
  db.prepare("DELETE FROM wishlist_items WHERE customer_id = ? AND sku = ?").run(customerId, sku);
}
