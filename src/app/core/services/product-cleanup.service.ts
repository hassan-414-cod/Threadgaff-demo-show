import { Injectable, inject } from '@angular/core';
import { PricingService } from './pricing.service';
import { SiteSettings, SiteSettingsService } from './site-settings.service';

/**
 * Tidies up after a product is deleted: its pricing calculator (and the price published from
 * it) and the settings kept per product id in the site settings (filter ticks, colour tones,
 * hidden swatches, "Show all", kept-off-site price). Never throws: the product is already gone,
 * so a failed tidy-up only leaves unused entries behind.
 */
@Injectable({ providedIn: 'root' })
export class ProductCleanupService {
  private readonly pricing = inject(PricingService);
  private readonly site = inject(SiteSettingsService);

  async afterDelete(productId: string): Promise<void> {
    if (!productId) return;
    // Pricing first: removing the calculator also republishes the website prices without it.
    try {
      await this.pricing.load();
      if (this.pricing.forProduct(productId)) await this.pricing.removeProduct(productId);
    } catch {
      /* leave it */
    }
    try {
      const patch = productSettingsWithout(await this.site.current(), productId);
      if (patch) await this.site.update(patch);
    } catch {
      /* leave it */
    }
  }
}

/** The per-product lists without any entry of `id`; only the lists that change, or null. */
export function productSettingsWithout(s: SiteSettings, id: string): Partial<SiteSettings> | null {
  const mine = (key: string) => key === id || key.startsWith(`${id}|`);
  const patch: Partial<SiteSettings> = {};
  const strip = <K extends 'variantFilters' | 'productFilters' | 'variantGenders' | 'hiddenSwatches' | 'colourTones'>(k: K) => {
    const list = s[k] as { key: string }[];
    if (list.some((e) => mine(e.key))) (patch as Record<string, unknown>)[k] = list.filter((e) => !mine(e.key));
  };
  strip('variantFilters');
  strip('productFilters');
  strip('variantGenders');
  strip('hiddenSwatches');
  strip('colourTones');
  if (s.openVariants.includes(id)) patch.openVariants = s.openVariants.filter((x) => x !== id);
  const pp = s.publicPrices;
  if (pp.hidden.includes(id) || pp.items.some((i) => i.id === id)) {
    patch.publicPrices = { ...pp, hidden: pp.hidden.filter((x) => x !== id), items: pp.items.filter((i) => i.id !== id) };
  }
  return Object.keys(patch).length ? patch : null;
}
