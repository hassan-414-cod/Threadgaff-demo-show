import { Product } from '../models/catalog.models';

/**
 * Written specifications of a product (the "Product Specs" sheet columns that have no
 * dropdown on the site). Kept as JSON in one text attribute, code "product_specs", so they
 * travel with the product and are edited in the product editor.
 */
export const PRODUCT_SPECS_CODE = 'product_specs';

export interface ProductSpecs {
  styleCode: string;
  fabric: string;
  composition: string;
  gsm: string;
  neckline: string;
  closure: string;
  pockets: string;
  cuffs: string;
  finish: string;
  decorationDetail: string;
  sizeRange: string;
  measurements: string;
  weightG: string;
  leadTime: string;
  care: string;
  packaging: string;
  notes: string;
  /** Price of one sample, as typed (e.g. £35.00). Shown to customers. */
  samplePrice: string;
  /** Draft / In review / Approved. Admin only: never shown on the website. */
  specStatus: string;
}

export type SpecKey = keyof ProductSpecs;

/** Spec Status choices (as in the Product Specs sheet). */
export const SPEC_STATUSES = ['Draft', 'In review', 'Approved'];

export interface SpecField {
  key: SpecKey;
  label: string;
  placeholder: string;
  wide?: boolean;
  /** A dropdown with these choices instead of free text. */
  options?: string[];
  /** Admin only: kept with the product but never shown to customers. */
  internal?: boolean;
}

/** The fields in the order the editor and the website show them. */
export const SPEC_FIELDS: SpecField[] = [
  { key: 'styleCode', label: 'Style code', placeholder: 'e.g. TG-HD-001' },
  { key: 'fabric', label: 'Fabric', placeholder: 'e.g. Fleece, single jersey, terry' },
  { key: 'composition', label: 'Fabric composition', placeholder: 'e.g. 80% cotton / 20% polyester' },
  { key: 'gsm', label: 'Fabric weight (GSM)', placeholder: 'e.g. 350 GSM' },
  { key: 'neckline', label: 'Neckline / collar', placeholder: 'e.g. Crew neck, mock neck, polo collar' },
  { key: 'closure', label: 'Closure', placeholder: 'e.g. Quarter zip, buttons, none' },
  { key: 'pockets', label: 'Pockets', placeholder: 'e.g. Kangaroo pocket' },
  { key: 'cuffs', label: 'Cuffs / hem / ribbing', placeholder: 'e.g. 1x1 rib cuffs and hem' },
  { key: 'finish', label: 'Wash / finish', placeholder: 'e.g. Enzyme wash, acid wash' },
  { key: 'decorationDetail', label: 'Decoration shown', placeholder: 'e.g. Chenille embroidery and appliqué' },
  { key: 'sizeRange', label: 'Size range', placeholder: 'e.g. XS–3XL' },
  { key: 'measurements', label: 'Key measurements (cm)', placeholder: 'e.g. Size M: chest 112, length 71' },
  { key: 'weightG', label: 'Weight per piece (g)', placeholder: 'e.g. 650' },
  { key: 'leadTime', label: 'Lead time (working days)', placeholder: 'e.g. 15–25' },
  { key: 'samplePrice', label: 'Sample price', placeholder: 'e.g. £35.00' },
  { key: 'care', label: 'Care / washing instructions', placeholder: 'e.g. Machine wash 30°C inside out', wide: true },
  { key: 'packaging', label: 'Packaging', placeholder: 'e.g. Individually polybagged, folded', wide: true },
  { key: 'notes', label: 'Notes', placeholder: 'Anything else buyers should know', wide: true },
  { key: 'specStatus', label: 'Spec status (admin only)', placeholder: 'Not set', options: SPEC_STATUSES, internal: true },
];

export function emptySpecs(): ProductSpecs {
  const out = {} as ProductSpecs;
  for (const f of SPEC_FIELDS) out[f.key] = '';
  return out;
}

export function parseSpecs(text: string | null | undefined): ProductSpecs {
  const out = emptySpecs();
  if (!text) return out;
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const f of SPEC_FIELDS) {
        const v = raw[f.key];
        if (typeof v === 'string' || typeof v === 'number') out[f.key] = String(v).slice(0, 600);
      }
    }
  } catch {
    /* not JSON: ignore */
  }
  return out;
}

/** JSON of the filled fields only; '' when nothing is filled. */
export function serializeSpecs(s: ProductSpecs): string {
  const out: Record<string, string> = {};
  for (const f of SPEC_FIELDS) {
    const v = (s[f.key] || '').trim();
    if (v) out[f.key] = v;
  }
  return Object.keys(out).length ? JSON.stringify(out) : '';
}

export function specsOf(p: Product | null | undefined): ProductSpecs {
  const av = (p?.attributeValues || []).find((a) => a.attributeDefinition?.code === PRODUCT_SPECS_CODE);
  return parseSpecs(av?.valueText);
}

/** Filled fields with their labels, for customers (admin-only fields left out). */
export function specRows(s: ProductSpecs): { label: string; value: string }[] {
  return SPEC_FIELDS.filter((f) => !f.internal && (s[f.key] || '').trim()).map((f) => ({ label: f.label, value: s[f.key].trim() }));
}
