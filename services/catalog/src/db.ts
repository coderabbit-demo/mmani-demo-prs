import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS products (
    sku         TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    category    TEXT NOT NULL CHECK (category IN ('apparel', 'drinkware', 'accessories')),
    price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
    stock       INTEGER NOT NULL CHECK (stock >= 0)
  );
`;

const WISHLIST_SCHEMA =
  "CREATE TABLE IF NOT EXISTS wishlist_items (customer_id TEXT NOT NULL, sku TEXT NOT NULL REFERENCES products (sku), added_at TEXT NOT NULL)";

const SEED: Array<[string, string, string, number, number]> = [
  ["TSHIRT-BLK-M", "Logo tee, black (M)", "apparel", 2500, 40],
  ["TSHIRT-WHT-M", "Logo tee, white (M)", "apparel", 2500, 25],
  ["HOODIE-GRY-L", "Burrow hoodie, grey (L)", "apparel", 6000, 12],
  ["MUG-CERAMIC", "Ceramic carrot mug", "drinkware", 1500, 60],
  ["BOTTLE-STEEL", "Steel water bottle", "drinkware", 2800, 30],
  ["STICKER-PACK", "Sticker pack", "accessories", 500, 200],
];

function ensureWishlistUniqueness(db: DatabaseSync): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'index' AND name = 'wishlist_customer_sku'").get()) {
      // Keep the same row that sorted first in the old wishlist.
      db.exec(
        "DELETE FROM wishlist_items WHERE rowid IN (SELECT rowid FROM (SELECT rowid, ROW_NUMBER() OVER (PARTITION BY customer_id, sku ORDER BY added_at DESC, rowid DESC) AS rank FROM wishlist_items) WHERE rank > 1)",
      );
      db.exec("CREATE UNIQUE INDEX wishlist_customer_sku ON wishlist_items (customer_id, sku)");
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Open the catalog database, creating and seeding it on first use. */
export function openCatalogDb(path = process.env.CATALOG_DB ?? ":memory:"): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  db.exec(WISHLIST_SCHEMA);
  ensureWishlistUniqueness(db);
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number };
  if (n === 0) {
    const insert = db.prepare(
      "INSERT INTO products (sku, name, category, price_cents, stock) VALUES (?, ?, ?, ?, ?)",
    );
    for (const row of SEED) insert.run(...row);
  }
  return db;
}
