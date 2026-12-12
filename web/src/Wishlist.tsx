import type { WishlistItem } from "../../packages/contracts/src/catalog.ts";
import { formatCents } from "./api.ts";

interface WishlistProps {
  items: WishlistItem[];
  busy: boolean;
  onAddToCart(sku: string): void;
  onRemove(sku: string): void;
}

/** Products the shopper saved for later. */
export function Wishlist({ items, busy, onAddToCart, onRemove }: WishlistProps) {
  return (
    <aside className="cart" aria-label="Wishlist">
      <h2>Wishlist</h2>
      {items.length === 0 ? (
        <p className="muted">Nothing saved yet.</p>
      ) : (
        <ul className="lines">
          {items.map((item) => (
            <li key={`${item.sku}-${item.addedAt}`}>
              <span>{item.name}</span>
              <span>{formatCents(item.priceCents)}</span>
              <button disabled={busy} onClick={() => onAddToCart(item.sku)}>
                Add to cart
              </button>
              <button disabled={busy} onClick={() => onRemove(item.sku)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
