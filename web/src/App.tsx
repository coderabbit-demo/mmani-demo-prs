import { useEffect, useRef, useState } from "react";
import type { Product, WishlistItem } from "../../packages/contracts/src/catalog.ts";
import type { Order } from "../../packages/contracts/src/orders.ts";
import { api, formatCents, type Shopper } from "./api.ts";
import { Cart } from "./Cart.tsx";
import { Wishlist } from "./Wishlist.tsx";

export function App() {
  const [shoppers, setShoppers] = useState<Shopper[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [order, setOrder] = useState<Order | null>(null);
  const [saved, setSaved] = useState<WishlistItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selection = useRef({ token, revision: 0 });
  const pendingWrites = useRef(new Map<string, Promise<void>>());

  function selectShopper(nextToken: string | null) {
    if (selection.current.token === nextToken) return;
    selection.current = { token: nextToken, revision: 0 };
    setSaved([]);
    setError(null);
    setToken(nextToken);
  }

  useEffect(() => {
    api.shoppers().then((list) => {
      setShoppers(list);
      selectShopper(list[0]?.token ?? null);
    }, (err) => setError(String(err.message)));
  }, []);

  useEffect(() => {
    const scope = selection.current;
    if (!token || scope.token !== token) return;
    let active = true;
    const isCurrent = () => active && selection.current === scope;
    setOrder(null);
    api.products(token).then(
      (items) => { if (isCurrent()) setProducts(items); },
      (err) => { if (isCurrent()) setError(String(err.message)); },
    );
    const revision = scope.revision;
    const canApplyRead = () => isCurrent() && scope.revision === revision;
    // Returning to a shopper must include any writes still finishing for them.
    void (async () => {
      try {
        await pendingWrites.current.get(token);
        if (!canApplyRead()) return;
        const items = await api.wishlist(token);
        if (canApplyRead()) setSaved(items);
      } catch (err) {
        if (canApplyRead()) setError((err as Error).message);
      }
    })();
    return () => { active = false; };
  }, [token]);

  async function run(action: () => Promise<Order>) {
    setBusy(true);
    setError(null);
    try {
      setOrder(await action());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function cartId(): Promise<string> {
    if (order && order.status === "cart") return order.id;
    const created = await api.createOrder(token!);
    setOrder(created);
    return created.id;
  }

  function addToCart(product: Pick<Product, "sku">) {
    const current = order?.status === "cart" ? order.lines.find((l) => l.sku === product.sku) : undefined;
    void run(async () => api.setLine(token!, await cartId(), product.sku, (current?.quantity ?? 0) + 1));
  }

  function updateWishlist(action: (shopperToken: string) => Promise<WishlistItem[]>) {
    const scope = selection.current;
    if (!token || scope.token !== token) return;
    const isCurrent = () => selection.current === scope;
    // Invalidate the initial read as soon as a write is queued.
    scope.revision++;
    const writes = pendingWrites.current;
    const previous = writes.get(token) ?? Promise.resolve();
    const pending = previous.then(async () => {
      if (isCurrent()) setError(null);
      try {
        const items = await action(token);
        if (isCurrent()) setSaved(items);
      } catch (err) {
        if (!isCurrent()) return;
        setError((err as Error).message);
        // The initial read may have been skipped or the write may have reached the server.
        try {
          const items = await api.wishlist(token);
          if (isCurrent()) setSaved(items);
        } catch {
          // Keep the original mutation error.
        }
      }
    });
    writes.set(token, pending);
    void pending.then(() => {
      if (writes.get(token) === pending) writes.delete(token);
    });
  }

  return (
    <div className="shell">
      <header>
        <h1>Rabbit Outfitters</h1>
        <label>
          Shopping as{" "}
          <select value={token ?? ""} onChange={(e) => selectShopper(e.target.value)}>
            {shoppers.map((s) => (
              <option key={s.token} value={s.token}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </header>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <main>
        <section className="products" aria-label="Products">
          {products.map((product) => (
            <article key={product.sku} className="product">
              <h3>{product.name}</h3>
              <p className="muted">{product.category}</p>
              <p className="price">{formatCents(product.priceCents)}</p>
              <p className="muted">{product.stock} in stock</p>
              <button disabled={busy || product.stock === 0} onClick={() => addToCart(product)}>
                Add to cart
              </button>
              <button disabled={busy || !token} onClick={() => updateWishlist((shopperToken) => api.saveForLater(shopperToken, product.sku))}>
                Save for later
              </button>
            </article>
          ))}
        </section>
        <div className="side">
        <Cart
          order={order}
          busy={busy}
          onQuantity={(sku, quantity) =>
            quantity >= 1 && void run(() => api.setLine(token!, order!.id, sku, quantity))
          }
          onRemove={(sku) => void run(() => api.removeLine(token!, order!.id, sku))}
          onApplyCode={(code) => void run(() => api.applyDiscount(token!, order!.id, code))}
          onCheckout={() =>
            void run(async () => {
              const placed = await api.checkout(token!, order!.id);
              setProducts(await api.products(token!));
              return placed;
            })
          }
        />
        <Wishlist
          items={saved}
          busy={busy}
          onAddToCart={(sku) => addToCart({ sku })}
          onRemove={(sku) => updateWishlist((shopperToken) => api.removeSaved(shopperToken, sku))}
        />
        </div>
      </main>
    </div>
  );
}
