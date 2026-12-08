import { PricingBook, activeCosting, calcCosting } from './pricing-calc';

/**
 * The selling prices the website may show to customers.
 *
 * Only the final list prices per quantity tier are published here (in the public site settings).
 * Factory costs, shipping costs and margins stay in the private pricing calculator.
 */
export interface PublicPriceTier {
  /** Order quantity per colour from which this price applies. */
  qty: number;
  /** List price per unit, excluding VAT. */
  price: number;
}

export interface PublicProductPrice {
  id: string;
  slug: string;
  unit: 'piece' | 'set';
  /** Sorted by quantity; the first one is the MOQ. */
  tiers: PublicPriceTier[];
}

export interface PublicPrices {
  /** Master switch: prices are shown on the website at all. */
  show: boolean;
  /** Show VAT and the total including VAT in the order summary. */
  showVat: boolean;
  currency: string;
  vatRate: number;
  /** Product ids whose price is kept off the website (they show "Quote on request"). */
  hidden: string[];
  /** Published prices of the products that have a calculator and are not hidden. */
  items: PublicProductPrice[];
  updatedAt: string;
}

export const DEFAULT_PUBLIC_PRICES: PublicPrices = {
  show: false,
  showVat: true,
  currency: 'USD',
  vatRate: 0.2,
  hidden: [],
  items: [],
  updatedAt: '',
};

/** Works out what to publish from the private book plus the admin's on/off choices. */
export function buildPublicPrices(
  book: PricingBook,
  opts: Pick<PublicPrices, 'show' | 'showVat' | 'hidden'>,
): PublicPrices {
  const items: PublicProductPrice[] = [];
  for (const p of book.products) {
    if (opts.hidden.includes(p.productId)) continue;
    const c = activeCosting(p);
    if (!c) continue;
    const tiers = calcCosting(c, book.inputs)
      .filter((r) => r.listEx > 0)
      .map((r) => ({ qty: r.qty, price: r.listEx }));
    if (tiers.length) items.push({ id: p.productId, slug: p.slug, unit: c.unit, tiers });
  }
  return {
    show: opts.show,
    showVat: opts.showVat,
    currency: book.inputs.currency || 'USD',
    vatRate: Number(book.inputs.vatRate) || 0,
    hidden: [...new Set(opts.hidden)],
    items,
    updatedAt: new Date().toISOString(),
  };
}

export function parsePublicPrices(raw: unknown): PublicPrices {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_PUBLIC_PRICES };
  const r = raw as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v));
  const items: PublicProductPrice[] = [];
  if (Array.isArray(r['items'])) {
    for (const e of r['items'] as unknown[]) {
      if (!e || typeof e !== 'object') continue;
      const o = e as Record<string, unknown>;
      const id = typeof o['id'] === 'string' ? o['id'].slice(0, 80) : '';
      const tiers = (Array.isArray(o['tiers']) ? (o['tiers'] as unknown[]) : [])
        .map((t) => {
          const x = (t || {}) as Record<string, unknown>;
          return { qty: Math.round(n(x['qty'])), price: n(x['price']) };
        })
        .filter((t) => t.qty > 0 && Number.isFinite(t.price) && t.price > 0)
        .sort((a, b) => a.qty - b.qty)
        .slice(0, 20);
      if (!id || !tiers.length) continue;
      items.push({
        id,
        slug: typeof o['slug'] === 'string' ? o['slug'].slice(0, 160) : '',
        unit: o['unit'] === 'set' ? 'set' : 'piece',
        tiers,
      });
      if (items.length >= 1000) break;
    }
  }
  const vat = n(r['vatRate']);
  return {
    show: r['show'] === true,
    showVat: r['showVat'] !== false,
    currency: typeof r['currency'] === 'string' && r['currency'].trim() ? r['currency'].trim().slice(0, 8) : 'USD',
    vatRate: Number.isFinite(vat) && vat >= 0 && vat < 1 ? vat : 0.2,
    hidden: Array.isArray(r['hidden'])
      ? [...new Set((r['hidden'] as unknown[]).filter((x): x is string => typeof x === 'string'))].slice(0, 2000)
      : [],
    items,
    updatedAt: typeof r['updatedAt'] === 'string' ? r['updatedAt'] : '',
  };
}

/** The published prices of one product, when prices are switched on and it has some. */
export function publicPriceOf(pp: PublicPrices | null | undefined, productId: string | null | undefined): PublicProductPrice | null {
  if (!pp?.show || !productId) return null;
  return pp.items.find((i) => i.id === productId) || null;
}

/**
 * True once the pricing calculator drives the website prices (switched on, or prices published).
 * Older per-product £ prices are then not shown: products without a published price say "Quote on request".
 */
export function calculatorPricesInUse(pp: PublicPrices | null | undefined): boolean {
  return !!pp && (pp.show || pp.items.length > 0);
}

/** Smallest order per colour. */
export function moqOf(item: PublicProductPrice): number {
  return item.tiers[0]?.qty || 0;
}

/** The tier that applies to `qty` units per colour; below the MOQ the MOQ tier is used. */
export function tierAt(item: PublicProductPrice, qty: number): PublicPriceTier {
  let pick = item.tiers[0];
  for (const t of item.tiers) if (qty >= t.qty) pick = t;
  return pick;
}

const SYMBOLS: Record<string, string> = { USD: '$', GBP: '£', EUR: '€', PKR: 'Rs ' };

export function formatMoney(amount: number, currency = 'USD'): string {
  const code = (currency || 'USD').toUpperCase();
  const sym = SYMBOLS[code];
  const fixed = (Math.round(amount * 100) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return sym ? `${sym}${fixed}` : `${fixed} ${code}`;
}

/** Short card label, e.g. "$11.27 / piece · MOQ 250". */
export function cardPriceLabel(item: PublicProductPrice, currency: string): string {
  const first = item.tiers[0];
  return `${formatMoney(first.price, currency)} / ${item.unit} · MOQ ${first.qty}`;
}
