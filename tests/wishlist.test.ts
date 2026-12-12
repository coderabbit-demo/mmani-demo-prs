import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openCatalogDb } from "../services/catalog/src/db.ts";
import { addToWishlist, listWishlist } from "../services/catalog/src/wishlist.ts";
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

test("repeated saves return one entry per shopper for the same SKU", async () => {
  const path = "/wishlist/HOODIE-GRY-L";
  const first = await stack.call(ADA, "PUT", path);
  assert.equal(first.status, 200);
  const repeated = await stack.call(ADA, "PUT", path);
  assert.equal(repeated.status, 200);
  assert.deepEqual(repeated.body, first.body);

  const other = await stack.call(GRACE, "PUT", path);
  assert.equal(other.status, 200);
  assert.deepEqual(other.body.map((item: { sku: string }) => item.sku), ["HOODIE-GRY-L"]);

  const listed = await stack.call(ADA, "GET", "/wishlist");
  assert.equal(listed.status, 200);
  assert.equal(listed.body.filter((item: { sku: string }) => item.sku === "HOODIE-GRY-L").length, 1);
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

test("a shopper can never read or change another shopper's wishlist", async () => {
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

  // Ada's saves and removals only ever touch her own list, whatever the query says.
  await stack.call(ADA, "PUT", "/wishlist/BOTTLE-STEEL?customerId=cus_grace01");
  await stack.call(ADA, "DELETE", "/wishlist/BOTTLE-STEEL?customerId=cus_grace01");
  const graces = await stack.call(GRACE, "GET", "/wishlist");
  assert.deepEqual(graces.body, saved.body);

  // A service token is not a shopper, so it has no wishlist to read.
  const asService = await fetch(stack.catalogUrl + "/wishlist?customerId=cus_grace01", {
    headers: { "x-service-token": stack.serviceToken },
  });
  assert.equal(asService.status, 403);
});

test("upgrades a file-backed wishlist with duplicates", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "wishlist-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "catalog.sqlite");
  const sku = "MUG-CERAMIC";
  const earlier = "2026-01-01T00:00:00.000Z";
  const later = "2026-01-02T00:00:00.000Z";

  {
    using legacy = new DatabaseSync(path);
    legacy.exec("CREATE TABLE products (sku TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, price_cents INTEGER NOT NULL, stock INTEGER NOT NULL)");
    legacy.exec("CREATE TABLE wishlist_items (customer_id TEXT NOT NULL, sku TEXT NOT NULL REFERENCES products (sku), added_at TEXT NOT NULL)");
    legacy.prepare("INSERT INTO products VALUES (?, ?, ?, ?, ?)").run(sku, "Mug", "drinkware", 1500, 10);
    const save = legacy.prepare("INSERT INTO wishlist_items VALUES (?, ?, ?)");
    save.run("ada", sku, later);
    save.run("ada", sku, earlier);
    save.run("grace", sku, earlier);
  }

  {
    using upgraded = openCatalogDb(path);
    addToWishlist(upgraded, "ada", sku);
  }

  using reopened = openCatalogDb(path);
  assert.deepEqual(listWishlist(reopened, "ada").map((item) => item.addedAt), [later]);
  assert.deepEqual(listWishlist(reopened, "grace").map((item) => item.addedAt), [earlier]);
});
