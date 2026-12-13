import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { ADA, GRACE, startStack, type Stack } from "./stack.ts";

let stack: Stack;
before(async () => (stack = await startStack()));
after(() => stack.stop());

async function product(sku: string) {
  const { body } = await stack.call(ADA, "GET", `/products/${sku}`);
  return body as { ratingCount: number; ratingAverage: number | null };
}

test("an unrated product has no average", async () => {
  const sticker = await product("STICKER-PACK");
  assert.equal(sticker.ratingCount, 0);
  assert.equal(sticker.ratingAverage, null);
});

test("rating again replaces the shopper's earlier rating", async () => {
  const first = await stack.call(ADA, "PUT", "/products/MUG-CERAMIC/rating", { rating: 3 });
  assert.equal(first.status, 200);
  assert.equal(first.body.ratingCount, 1);
  assert.equal(first.body.ratingAverage, 3);

  const again = await stack.call(ADA, "PUT", "/products/MUG-CERAMIC/rating", { rating: 5 });
  assert.equal(again.body.ratingCount, 1);
  assert.equal(again.body.ratingAverage, 5);
});

test("PUT, detail, and list preserve the fractional average across shoppers", async () => {
  await stack.call(ADA, "PUT", "/products/BOTTLE-STEEL/rating", { rating: 4 });
  const { body } = await stack.call(GRACE, "PUT", "/products/BOTTLE-STEEL/rating", { rating: 5 });
  assert.equal(body.ratingCount, 2);
  assert.equal(body.ratingAverage, 4.5);

  const detail = await product("BOTTLE-STEEL");
  assert.deepEqual([detail.ratingCount, detail.ratingAverage], [2, 4.5]);

  const listed = await stack.call(GRACE, "GET", "/products");
  const bottle = listed.body.find((p: { sku: string }) => p.sku === "BOTTLE-STEEL");
  assert.deepEqual([bottle.ratingCount, bottle.ratingAverage], [2, 4.5]);
});

test("rejects ratings outside 1 to 5 and stores nothing", async () => {
  for (const rating of [0, 6, 2.5, "5", null]) {
    const res = await stack.call(ADA, "PUT", "/products/HOODIE-GRY-L/rating", { rating });
    assert.equal(res.status, 400, `rating ${JSON.stringify(rating)}`);
  }
  assert.equal((await product("HOODIE-GRY-L")).ratingCount, 0);
});

test("rejects unknown products", async () => {
  const res = await stack.call(ADA, "PUT", "/products/NOPE-123/rating", { rating: 4 });
  assert.equal(res.status, 404);
});

test("requires sign-in", async () => {
  const res = await stack.call(null, "PUT", "/products/MUG-CERAMIC/rating", { rating: 4 });
  assert.equal(res.status, 401);
});

test("the database rejects out-of-range ratings", () => {
  assert.throws(() =>
    stack.catalogDb
      .prepare("INSERT INTO product_ratings (customer_id, sku, rating, rated_at) VALUES (?, ?, ?, ?)")
      .run("cus_check01", "MUG-CERAMIC", 9, new Date().toISOString()),
  );
});
