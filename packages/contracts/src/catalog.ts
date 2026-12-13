/** Catalog service contract (services/catalog). */

export type Category = "apparel" | "drinkware" | "accessories";

export interface Product {
  sku: string;
  name: string;
  category: Category;
  priceCents: number;
  stock: number;
  /** How many shoppers rated the product (SC-61). */
  ratingCount: number;
  /** Mean rating rounded to one decimal place, or null when nobody has rated it. */
  ratingAverage: number | null;
}

/** A product a shopper saved for later. */
export interface WishlistItem {
  sku: string;
  name: string;
  priceCents: number;
  addedAt: string;
}

export interface ReservationLine {
  sku: string;
  quantity: number;
}
