import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCatalogDb } from "../services/catalog/src/db.ts";
import { addToWishlist } from "../services/catalog/src/wishlist.ts";
import { ADA, GRACE, startStack, type Stack } from "./stack.ts";

let stack: Stack;
before(async () => (stack = await startStack()));
after(() => stack.stop());

test("saves a product and lists it", async () => {
  const saved = await stack.call(ADA, "PUT", "/wishlist/MUG-CERAMIC");
  assert.equal(saved.status, 200);
  const { body } = await stack.call(ADA, "GET", "/wishlist");
  assert.deepEqual(
    body.map((item: { sku: string; priceCents: number }) => [item.sku, item.priceCents]),
    [["MUG-CERAMIC", 1500]],
  );
});

test("rejects unknown products", async () => {
  assert.equal((await stack.call(ADA, "PUT", "/wishlist/NOPE-123")).status, 404);
});

test("removes a saved product", async () => {
  await stack.call(ADA, "PUT", "/wishlist/STICKER-PACK");
  const { body } = await stack.call(ADA, "DELETE", "/wishlist/STICKER-PACK");
  assert.ok(!body.some((item: { sku: string }) => item.sku === "STICKER-PACK"));
});

test("requires sign-in", async () => {
  assert.equal((await stack.call(null, "GET", "/wishlist")).status, 401);
});

test("a shopper can never read another shopper's wishlist", async () => {
  const saved = await stack.call(GRACE, "PUT", "/wishlist/BOTTLE-STEEL");
  assert.equal(saved.status, 200);
  assert.equal(saved.body[0].sku, "BOTTLE-STEEL");

  const own = await stack.call(ADA, "GET", "/wishlist");
  assert.equal(own.status, 200);
  assert.ok(!own.body.some((item: { sku: string }) => item.sku === "BOTTLE-STEEL"));

  // Naming Grace in the query string is ignored: Ada still gets only her own list.
  const probed = await stack.call(ADA, "GET", "/wishlist?customerId=cus_grace01");
  assert.equal(probed.status, 200);
  assert.deepEqual(probed.body, own.body);

  // A service token is not a shopper, so it has no wishlist to read.
  const asService = await fetch(stack.catalogUrl + "/wishlist?customerId=cus_grace01", {
    headers: { "x-service-token": stack.serviceToken },
  });
  assert.equal(asService.status, 403);
});

test("repeated saves leave one entry per shopper", async () => {
  const path = "/wishlist/HOODIE-GRY-L";
  const first = await stack.call(ADA, "PUT", path);
  assert.equal(first.status, 200);
  const repeated = await stack.call(ADA, "PUT", path);
  assert.equal(repeated.status, 200);
  const savedByAda = repeated.body.filter((item: { sku: string }) => item.sku === "HOODIE-GRY-L");
  assert.equal(savedByAda.length, 1);
  assert.deepEqual(savedByAda[0], first.body.find((item: { sku: string }) => item.sku === "HOODIE-GRY-L"));

  const savedByGrace = await stack.call(GRACE, "PUT", path);
  assert.equal(savedByGrace.status, 200);
  assert.ok(savedByGrace.body.some((item: { sku: string }) => item.sku === "HOODIE-GRY-L"));
});

test("upgrades an existing wishlist with duplicates and keeps the newest entry", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "catalog-wishlist-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "catalog.sqlite");
  {
    using db = openCatalogDb(path);
    db.exec("DROP TABLE wishlist_items");
    db.exec(
      "CREATE TABLE wishlist_items (customer_id TEXT NOT NULL, sku TEXT NOT NULL REFERENCES products (sku), added_at TEXT NOT NULL)",
    );
    const insert = db.prepare("INSERT INTO wishlist_items (customer_id, sku, added_at) VALUES (?, ?, ?)");
    insert.run("cus_ada0001", "MUG-CERAMIC", "2026-01-02T00:00:00.000Z");
    insert.run("cus_ada0001", "MUG-CERAMIC", "2026-01-01T00:00:00.000Z");
    insert.run("cus_grace01", "MUG-CERAMIC", "2026-01-03T00:00:00.000Z");
  }

  using db = openCatalogDb(path);
  addToWishlist(db, "cus_ada0001", "MUG-CERAMIC");
  assert.deepEqual(
    db.prepare("SELECT customer_id, sku, added_at FROM wishlist_items ORDER BY customer_id")
      .all().map(Object.values),
    [
      ["cus_ada0001", "MUG-CERAMIC", "2026-01-02T00:00:00.000Z"],
      ["cus_grace01", "MUG-CERAMIC", "2026-01-03T00:00:00.000Z"],
    ],
  );
  assert.throws(() => addToWishlist(db, "cus_ada0001", "NOPE-123"), /FOREIGN KEY constraint failed/);
});
