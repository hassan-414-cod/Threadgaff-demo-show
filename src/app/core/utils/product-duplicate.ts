import { Product, ProductImage } from '../models/catalog.models';
import { ProductColorInput, ProductWritePayload } from '../services/catalog.service';
import { SiteSettings } from '../services/site-settings.service';

/** Lower-case, dash-separated slug from a name ("Polo Shirt (Navy)" → "polo-shirt-navy"). */
export function slugify(text: string): string {
  return (
    (text || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'product'
  );
}

/** The first of base, base-2, base-3 … that is not taken. */
export function uniqueValue(base: string, taken: Set<string>, sep = '-'): string {
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; n < 1000; n++) {
    const next = `${base}${sep}${n}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
  return `${base}${sep}${Date.now()}`;
}

const imageInput = (i: ProductImage) => ({
  url: i.url,
  altText: i.altText || undefined,
  role: i.role,
  angle: i.angle,
  sortOrder: i.sortOrder,
});

const usable = (i: ProductImage | null | undefined): i is ProductImage =>
  !!i && typeof i.url === 'string' && !!i.url.trim() && !i.url.startsWith('data:');

/**
 * Everything needed to create a copy of `src`: details, categories, tags, sizes, attributes
 * (specs included), colours and every picture. Pictures are shared by URL, so nothing is
 * uploaded again. Lists the source did not load are left out rather than sent empty.
 */
export function buildDuplicatePayload(
  src: Product,
  opts: { name: string; slug: string; sku?: string; sortOrder?: number },
): ProductWritePayload {
  const all = (src.images || []).filter(usable);
  const productImages = all.filter((i) => !i.productColorId);

  const colors: ProductColorInput[] = [...(src.colors || [])]
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((c, i) => {
      const own = (c.images || []).filter(usable);
      const imgs = own.length ? own : all.filter((x) => x.productColorId === c.id);
      const price = c.priceOverride != null && c.priceOverride !== '' ? Number(c.priceOverride) : undefined;
      return {
        name: c.name,
        hex: c.hex,
        isDefault: !!c.isDefault,
        sortOrder: i,
        priceOverride: Number.isFinite(price) ? price : undefined,
        description: c.description || undefined,
        images: imgs.length ? [...imgs].sort((a, b) => a.sortOrder - b.sortOrder).map(imageInput) : undefined,
      };
    });

  const base = Number(src.basePrice);
  const payload: ProductWritePayload = {
    name: opts.name,
    slug: opts.slug,
    sku: opts.sku || undefined,
    description: src.description ?? '',
    shortDescription: src.shortDescription || undefined,
    categoryId: src.categoryId ?? src.category?.id ?? null,
    extraCategoryIds: [...(src.extraCategoryIds || [])],
    template: src.template || undefined,
    badge: src.badge || undefined,
    ecoTag: src.ecoTag || undefined,
    basePrice: Number.isFinite(base) ? base : undefined,
    sortOrder: opts.sortOrder ?? src.sortOrder ?? 0,
    // Created live: the API cannot read a new hidden product back. Hidden afterwards if asked.
    isActive: true,
    isFeatured: !!src.isFeatured,
    isStandalone: !(src.categoryId ?? src.category?.id),
  };
  if (src.tags) payload.tagIds = src.tags.map((t) => t.id);
  if (src.sizes) {
    payload.sizes = src.sizes.map((s, i) => ({ sizeId: s.sizeId, isAvailable: s.isAvailable !== false, sortOrder: s.sortOrder ?? i }));
  }
  if (src.attributeValues) {
    payload.attributes = src.attributeValues
      .filter((a) => !!a.attributeDefinitionId)
      .map((a) => ({
        attributeDefinitionId: a.attributeDefinitionId,
        valueText: a.valueText ?? undefined,
        optionId: a.optionId ?? undefined,
        optionIds: a.optionIds?.length ? [...a.optionIds] : undefined,
      }));
  }
  if (colors.length) payload.colors = colors;
  if (productImages.length) {
    payload.images = [...productImages].sort((a, b) => a.sortOrder - b.sortOrder).map(imageInput);
  }
  return payload;
}

/**
 * The per-product settings kept in the site settings (filter ticks, colour tones, hidden
 * swatches, "show all variants"), copied from one product id to another. Returns only the
 * lists that changed, or null when the source has none.
 */
export function copyProductSettings(s: SiteSettings, fromId: string, toId: string): Partial<SiteSettings> | null {
  const pre = `${fromId}|`;
  const remap = (key: string): string | null =>
    key === fromId ? toId : key.startsWith(pre) ? `${toId}|${key.slice(pre.length)}` : null;
  const copyList = <T extends { key: string }>(list: T[]): T[] | null => {
    const extra = list.flatMap((e) => {
      const key = remap(e.key);
      return key ? [{ ...structuredClone(e), key }] : [];
    });
    if (!extra.length) return null;
    const taken = new Set(extra.map((e) => e.key));
    return [...list.filter((e) => !taken.has(e.key)), ...extra];
  };
  const patch: Partial<SiteSettings> = {};
  const vf = copyList(s.variantFilters);
  if (vf) patch.variantFilters = vf;
  const pf = copyList(s.productFilters);
  if (pf) patch.productFilters = pf;
  const vg = copyList(s.variantGenders);
  if (vg) patch.variantGenders = vg;
  const hs = copyList(s.hiddenSwatches);
  if (hs) patch.hiddenSwatches = hs;
  const ct = copyList(s.colourTones);
  if (ct) patch.colourTones = ct;
  if (s.openVariants.includes(fromId) && !s.openVariants.includes(toId)) {
    patch.openVariants = [...s.openVariants, toId];
  }
  return Object.keys(patch).length ? patch : null;
}
