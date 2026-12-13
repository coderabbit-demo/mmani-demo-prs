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
  const tokenRef = useRef<string | null>(null);
  const wishlistLoads = useRef(0);
  const productLoads = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.shoppers().then((list) => {
      setShoppers(list);
      setToken(list[0]?.token ?? null);
    }, (err) => setError(String(err.message)));
  }, []);

  useEffect(() => {
    if (!token) return;
    setOrder(null);
    tokenRef.current = token;
    setSaved([]);
    setError(null);
    loadProducts(token);
    loadWishlist(token);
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

  /** Load the catalog; only the latest load for the current shopper is shown. */
  function loadProducts(forToken: string) {
    const load = ++productLoads.current;
    const current = () => productLoads.current === load && tokenRef.current === forToken;
    api.products(forToken).then(
      (list) => current() && setProducts(list),
      (err) => current() && setError(String(err.message)),
    );
  }

  /** Load the shopper's wishlist; only the latest load for the current shopper is shown. */
  function loadWishlist(forToken: string) {
    const load = ++wishlistLoads.current;
    const current = () => wishlistLoads.current === load && tokenRef.current === forToken;
    api.wishlist(forToken).then(
      (items) => current() && setSaved(items),
      (err) => current() && setError(String(err.message)),
    );
  }

  async function rate(sku: string, rating: number) {
    const forToken = token!;
    setBusy(true);
    setError(null);
    try {
      const rated = await api.rate(forToken, sku, rating);
      if (tokenRef.current === forToken) {
        // Show the new rating now, and supersede any catalog load that started before it.
        setProducts((list) => list.map((p) => (p.sku === rated.sku ? rated : p)));
        loadProducts(forToken);
      }
    } catch (err) {
      if (tokenRef.current === forToken) setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function updateWishlist(action: () => Promise<unknown>) {
    const forToken = token!;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      if (tokenRef.current === forToken) setError((err as Error).message);
    } finally {
      setBusy(false);
      if (tokenRef.current === forToken) loadWishlist(forToken);
    }
  }

  return (
    <div className="shell">
      <header>
        <h1>Rabbit Outfitters</h1>
        <label>
          Shopping as{" "}
          <select value={token ?? ""} onChange={(e) => { setSaved([]); setToken(e.target.value); }}>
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
              <p className="rating">
                {product.ratingAverage === null
                  ? "No ratings yet"
                  : `★ ${product.ratingAverage.toFixed(1)} (${product.ratingCount})`}
              </p>
              <label className="muted">
                Rate{" "}
                <select
                  value=""
                  disabled={busy}
                  onChange={(e) => e.target.value && void rate(product.sku, Number(e.target.value))}
                >
                  <option value="">–</option>
                  {[1, 2, 3, 4, 5].map((stars) => (
                    <option key={stars} value={stars}>
                      {"★".repeat(stars)}
                    </option>
                  ))}
                </select>
              </label>
              <button disabled={busy || product.stock === 0} onClick={() => addToCart(product)}>
                Add to cart
              </button>
              <button disabled={busy} onClick={() => void updateWishlist(() => api.saveForLater(token!, product.sku))}>
                Save for later
              </button>
            </article>
          ))}
        </section>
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
              const currentToken = tokenRef.current;
              if (currentToken) loadProducts(currentToken);
              return placed;
            })
          }
        />
        <Wishlist
          items={saved}
          busy={busy}
          onAddToCart={(sku) => addToCart({ sku })}
          onRemove={(sku) => void updateWishlist(() => api.removeSaved(token!, sku))}
        />
      </main>
    </div>
  );
}
