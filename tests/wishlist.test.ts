import { after, before, test } from "node:test";
import assert from "node:assert/strict";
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
