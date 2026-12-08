import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CatalogService, PRICING_BOOK_SLUG } from './catalog.service';
import { Product } from '../models/catalog.models';
import {
  DEFAULT_PRICING_INPUTS,
  PricingBook,
  PricingInputs,
  ProductPricing,
  parseBook,
} from '../utils/pricing-calc';
import { PublicPrices, buildPublicPrices } from '../utils/public-prices';
import { SiteSettingsService } from './site-settings.service';

/**
 * The pricing calculators (factory costs, shipping settings, margins).
 *
 * The API has no settings endpoint, so the whole book is kept as JSON in the description of one
 * hidden system product (slug "pricing-calculator"). That product is saved as INACTIVE: the API
 * only serves inactive products to signed-in admins, so customers can never read the costs.
 */
@Injectable({ providedIn: 'root' })
export class PricingService {
  private readonly catalog = inject(CatalogService);
  private readonly site = inject(SiteSettingsService);
  readonly book = signal<PricingBook | null>(null);
  readonly loading = signal(false);
  private productId: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  /** Reads the saved book (admin only). Returns an empty book when none is saved yet. */
  async load(): Promise<PricingBook> {
    this.loading.set(true);
    try {
      const book = await this.fetch();
      this.book.set(book);
      return book;
    } finally {
      this.loading.set(false);
    }
  }

  /** The saved calculator of one product, or null. */
  forProduct(productId: string): ProductPricing | null {
    return this.book()?.products.find((p) => p.productId === productId) || null;
  }

  /** Saves the shared settings, keeping every product's calculator as saved on the server. */
  saveInputs(inputs: PricingInputs): Promise<PricingBook> {
    return this.change((b) => ({ ...b, inputs }));
  }

  /** Saves (adds or replaces) one product's calculator. */
  saveProduct(entry: ProductPricing): Promise<PricingBook> {
    const stamped = { ...entry, updatedAt: new Date().toISOString() };
    return this.change((b) => ({
      ...b,
      products: [...b.products.filter((p) => p.productId !== entry.productId), stamped],
    }));
  }

  /** Saves several product calculators at once (the Excel import). */
  saveProducts(entries: ProductPricing[]): Promise<PricingBook> {
    const now = new Date().toISOString();
    const ids = new Set(entries.map((e) => e.productId));
    return this.change((b) => ({
      ...b,
      products: [...b.products.filter((p) => !ids.has(p.productId)), ...entries.map((e) => ({ ...e, updatedAt: now }))],
    }));
  }

  /** Deletes one product's calculator. */
  removeProduct(productId: string): Promise<PricingBook> {
    return this.change((b) => ({ ...b, products: b.products.filter((p) => p.productId !== productId) }));
  }

  /** What the website currently shows (switches + published prices). */
  publicPrices(): PublicPrices {
    return this.site.settings().publicPrices;
  }

  /**
   * Changes the website switches (show prices, show VAT, products kept off the site) and
   * publishes the selling prices worked out from the saved calculators.
   */
  async setPublic(patch: Partial<Pick<PublicPrices, 'show' | 'showVat' | 'hidden'>>): Promise<PublicPrices> {
    const run = this.queue.then(async () => {
      const book = await this.fetch();
      this.book.set(book);
      return this.publish(book, patch);
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Read the latest from the server, apply the change, write it back; one change at a time. */
  private change(fn: (b: PricingBook) => PricingBook): Promise<PricingBook> {
    const run = this.queue.then(async () => {
      const latest = await this.fetch();
      const next = { ...fn(latest), updatedAt: new Date().toISOString() };
      await this.persist(next);
      this.book.set(next);
      // Keep the prices customers see in step with the calculators.
      await this.publish(next);
      return next;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Writes only the selling prices (never costs) into the public site settings. */
  private async publish(
    book: PricingBook,
    patch: Partial<Pick<PublicPrices, 'show' | 'showVat' | 'hidden'>> = {},
  ): Promise<PublicPrices> {
    const current = (await this.site.current()).publicPrices;
    const next = buildPublicPrices(book, {
      show: patch.show ?? current.show,
      showVat: patch.showVat ?? current.showVat,
      hidden: patch.hidden ?? current.hidden,
    });
    await this.site.update({ publicPrices: next });
    return next;
  }

  private async fetch(): Promise<PricingBook> {
    const p = await this.find();
    if (p?.id) this.productId = p.id;
    if (!p?.description) return { inputs: { ...DEFAULT_PRICING_INPUTS }, products: [], updatedAt: '' };
    try {
      return parseBook(JSON.parse(p.description));
    } catch {
      return { inputs: { ...DEFAULT_PRICING_INPUTS }, products: [], updatedAt: '' };
    }
  }

  private async persist(book: PricingBook): Promise<void> {
    const description = JSON.stringify(book);
    const id = this.productId || (await this.find())?.id || null;
    try {
      if (id) {
        await firstValueFrom(this.catalog.updateProduct(id, { description, isActive: false }));
        this.productId = id;
        return;
      }
      const created = await firstValueFrom(
        this.catalog.createProduct({
          name: 'Pricing calculator (system, do not delete)',
          slug: PRICING_BOOK_SLUG,
          description,
          // Inactive on purpose: only signed-in admins can read it, so costs and margins stay private.
          isActive: false,
          isStandalone: true,
          categoryId: null,
          extraCategoryIds: [],
          tagIds: [],
          sizes: [],
          attributes: [],
        }),
      );
      this.productId = created?.id || null;
    } catch (err) {
      // The API saves an inactive product, then answers "Product not found" because it reads it
      // back the public way. Only a 404 whose data really reached the server counts as saved.
      if ((err as { status?: number })?.status !== 404) throw err;
      const after = await this.find();
      if (after?.description !== description) throw err;
      this.productId = after.id;
    }
  }

  private async find(): Promise<Product | null> {
    return (
      (await firstValueFrom(this.catalog.getProductBySlug(PRICING_BOOK_SLUG)).catch(() => null)) ||
      (await firstValueFrom(this.catalog.getProducts({ limit: 100, isActive: false, search: PRICING_BOOK_SLUG }, true))
        .then((r) => (r.items || []).find((p) => p.slug === PRICING_BOOK_SLUG) || null)
        .catch(() => null))
    );
  }
}
