import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCatalogDb } from "../services/catalog/src/db.ts";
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

test("lists only the authenticated shopper's saved items", async () => {
  assert.equal((await stack.call(ADA, "PUT", "/wishlist/MUG-CERAMIC")).status, 200);
  assert.equal((await stack.call(GRACE, "PUT", "/wishlist/BOTTLE-STEEL")).status, 200);

  const ada = await stack.call(ADA, "GET", "/wishlist?customerId=cus_grace01");
  const grace = await stack.call(GRACE, "GET", "/wishlist?customerId=cus_ada0001");
  assert.equal(ada.status, 200);
  assert.equal(grace.status, 200);
  assert.deepEqual(ada.body.map((item: { sku: string }) => item.sku), ["MUG-CERAMIC"]);
  assert.deepEqual(grace.body.map((item: { sku: string }) => item.sku), ["BOTTLE-STEEL"]);
});

test("repeated saves return one item and preserve its original timestamp", async () => {
  const first = await stack.call(GRACE, "PUT", "/wishlist/MUG-CERAMIC");
  assert.equal(first.status, 200);
  for (const repeated of await Promise.all([
    stack.call(GRACE, "PUT", "/wishlist/MUG-CERAMIC"),
    stack.call(GRACE, "PUT", "/wishlist/MUG-CERAMIC"),
  ])) {
    assert.equal(repeated.status, 200);
    assert.deepEqual(repeated.body, first.body);
  }
  const listed = await stack.call(GRACE, "GET", "/wishlist");
  assert.equal(listed.body.filter((item: { sku: string }) => item.sku === "MUG-CERAMIC").length, 1);
});

test("upgrades an existing wishlist with duplicates", () => {
  const directory = mkdtempSync(join(tmpdir(), "catalog-wishlist-"));
  const path = join(directory, "catalog.sqlite");
  try {
    using legacy = openCatalogDb(path);
    legacy.exec("DROP INDEX wishlist_customer_sku");
    const insert = legacy.prepare("INSERT INTO wishlist_items (customer_id, sku, added_at) VALUES (?, ?, ?)");
    insert.run("ada", "MUG-CERAMIC", "2026-01-02T00:00:00.000Z");
    insert.run("ada", "MUG-CERAMIC", "2026-01-01T00:00:00.000Z");
    insert.run("grace", "MUG-CERAMIC", "2026-01-01T00:00:00.000Z");

    using upgraded = openCatalogDb(path);
    const rows = upgraded.prepare("SELECT customer_id, added_at FROM wishlist_items ORDER BY customer_id").all();
    assert.deepEqual(rows.map((row) => [row.customer_id, row.added_at]), [
      ["ada", "2026-01-02T00:00:00.000Z"],
      ["grace", "2026-01-01T00:00:00.000Z"],
    ]);
    assert.throws(() => upgraded.prepare(
      "INSERT INTO wishlist_items (customer_id, sku, added_at) VALUES (?, ?, ?)",
    ).run("ada", "MUG-CERAMIC", "2026-01-03T00:00:00.000Z"), /UNIQUE constraint failed/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("removes a saved product", async () => {
  await stack.call(ADA, "PUT", "/wishlist/STICKER-PACK");
  const { body } = await stack.call(ADA, "DELETE", "/wishlist/STICKER-PACK");
  assert.ok(!body.some((item: { sku: string }) => item.sku === "STICKER-PACK"));
});

test("requires sign-in", async () => {
  assert.equal((await stack.call(null, "GET", "/wishlist")).status, 401);
});
