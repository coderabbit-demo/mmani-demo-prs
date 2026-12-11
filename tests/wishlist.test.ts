import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { ADA, startStack, type Stack } from "./stack.ts";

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
