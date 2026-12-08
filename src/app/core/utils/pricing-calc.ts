/**
 * UK sea-delivered pricing calculator (the client's "Threadgaff UK Sea Cost and Selling" workbook).
 *
 *   factory cost   = sum of the cost lines + setup per colour ÷ quantity per colour
 *   logistics      = this product's share of one shared sea shipment (ocean, Pakistan side, UK
 *                    handling, documents, customs, road delivery, insurance) + contingency
 *   landed cost    = factory + logistics + duty + irrecoverable import VAT
 *   minimum price  = landed ÷ (1 − target margin)            rounded up to the cent
 *   list price     = minimum ÷ (1 − discount allowance)      rounded up to the cent
 *   VAT            = list × VAT rate; list incl. VAT = list + VAT
 *
 * All amounts are in the book's currency (USD in the workbook).
 */

/** Shared settings: the workbook's "UK Sea Inputs" tab. */
export interface PricingInputs {
  currency: string;
  /** Exchange rate for the admin's converter: how many GBP one USD buys. Prices are not converted by it. */
  gbpPerUsd: number;
  /** Gross profit ÷ sales ex VAT, after the permitted discount (0.3 = 30%). */
  targetMargin: number;
  /** Largest discount a salesperson may give off the list price (0.1 = 10%). */
  discountAllowance: number;
  vatRate: number;
  dutyRate: number;
  /** The shared (mixed) shipment the fixed costs are spread over. Sets count as one unit. */
  shipmentUnits: number;
  shipmentCbm: number;
  shipmentKg: number;
  oceanRatePerCbm: number;
  oceanMinCbm: number;
  /** Weight rule: every this many kg counts as one chargeable CBM. */
  weightLimitKgPerCbm: number;
  originPerShipment: number;
  ukCfsPerCbm: number;
  ukDocsPerShipment: number;
  ukClearancePerShipment: number;
  extraTariffLines: number;
  perTariffLine: number;
  ukRoadPerShipment: number;
  insuranceRate: number;
  insuranceMinPerShipment: number;
  contingencyRate: number;
  irrecoverableVatPerUnit: number;
  deliveryPlace: string;
  importerStatus: string;
  shipmentStatus: string;
  notes: string;
}

export interface CostLine {
  id: string;
  label: string;
  /** Cost per piece / set. */
  amount: number;
}

/** One way of making a product (the workbook has a main costing and, for two products, an alternative). */
export interface Costing {
  id: string;
  name: string;
  unit: 'piece' | 'set';
  costLines: CostLine[];
  setupPerColour: number;
  grossKgPerUnit: number;
  cbmPerUnit: number;
  /** Quantities per style per colour that get their own price (the first is the minimum order). */
  tiers: number[];
  /** Blank = use the shared setting. */
  marginOverride: number | null;
  discountOverride: number | null;
  notes: string;
  /** The costing whose prices the product uses. */
  active: boolean;
}

export interface ProductPricing {
  productId: string;
  slug: string;
  productName: string;
  costings: Costing[];
  updatedAt: string;
  /** Where the numbers came from, e.g. "Excel sheet, 4 Dec 2026". */
  source: string;
}

export interface PricingBook {
  inputs: PricingInputs;
  products: ProductPricing[];
  updatedAt: string;
}

export interface TierResult {
  qty: number;
  variableCost: number;
  setupShare: number;
  factory: number;
  ocean: number;
  origin: number;
  cfs: number;
  docs: number;
  customs: number;
  road: number;
  insurance: number;
  contingency: number;
  logistics: number;
  duty: number;
  irrecoverableVat: number;
  landed: number;
  minNet: number;
  listEx: number;
  vat: number;
  listIncl: number;
  netAfterDiscount: number;
  /** Margin left when the full discount is given; should stay at or above the target. */
  gmAfterDiscount: number;
  margin: number;
  discount: number;
}

export const DEFAULT_PRICING_INPUTS: PricingInputs = {
  currency: 'USD',
  gbpPerUsd: 0.77,
  targetMargin: 0.3,
  discountAllowance: 0.1,
  vatRate: 0.2,
  dutyRate: 0,
  shipmentUnits: 1000,
  shipmentCbm: 5,
  shipmentKg: 500,
  oceanRatePerCbm: 170,
  oceanMinCbm: 2,
  weightLimitKgPerCbm: 250,
  originPerShipment: 400,
  ukCfsPerCbm: 110,
  ukDocsPerShipment: 120,
  ukClearancePerShipment: 200,
  extraTariffLines: 5,
  perTariffLine: 15,
  ukRoadPerShipment: 350,
  insuranceRate: 0.005,
  insuranceMinPerShipment: 50,
  contingencyRate: 0.1,
  irrecoverableVatPerUnit: 0,
  deliveryPlace: 'Mainland England, postcode pending',
  importerStatus: 'Pending confirmation',
  shipmentStatus: 'Pending confirmation',
  notes: '',
};

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'string' ? Number(v.trim()) : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** Rounds to the cent, ignoring float noise (10.1400000001 → 10.14). */
export function round2(x: number): number {
  return Math.round(Math.round(x * 1e6) / 1e4) / 100;
}

/** Rounds up to the next cent, ignoring float noise. */
export function roundUp2(x: number): number {
  return Math.ceil(Math.round(x * 1e6) / 1e4) / 100;
}

/** Chargeable CBM ÷ packed CBM of the shared shipment (minimum and weight uplift). */
export function chargeableFactor(i: PricingInputs): number {
  const cbm = num(i.shipmentCbm);
  if (cbm <= 0) return 1;
  const byWeight = num(i.weightLimitKgPerCbm) > 0 ? num(i.shipmentKg) / num(i.weightLimitKgPerCbm) : 0;
  return Math.max(cbm, num(i.oceanMinCbm), byWeight) / cbm;
}

export function customsTotal(i: PricingInputs): number {
  return num(i.ukClearancePerShipment) + num(i.extraTariffLines) * num(i.perTariffLine);
}

export function variableCost(c: Costing): number {
  return c.costLines.reduce((s, l) => s + num(l.amount), 0);
}

export function calcTier(c: Costing, inputs: PricingInputs, qty: number): TierResult {
  const units = num(inputs.shipmentUnits) > 0 ? num(inputs.shipmentUnits) : 1;
  const q = num(qty) > 0 ? num(qty) : 1;
  const factor = chargeableFactor(inputs);
  const cbm = num(c.cbmPerUnit);

  const variable = variableCost(c);
  const setupShare = num(c.setupPerColour) / q;
  const factory = variable + setupShare;

  const ocean = cbm * num(inputs.oceanRatePerCbm) * factor;
  const origin = num(inputs.originPerShipment) / units;
  const cfs = cbm * num(inputs.ukCfsPerCbm) * factor;
  const docs = num(inputs.ukDocsPerShipment) / units;
  const customs = customsTotal(inputs) / units;
  const road = num(inputs.ukRoadPerShipment) / units;
  const insurance = Math.max(factory * num(inputs.insuranceRate), num(inputs.insuranceMinPerShipment) / units);
  const contingency = (ocean + origin + cfs + docs + customs + road + insurance) * num(inputs.contingencyRate);
  const logistics = ocean + origin + cfs + docs + customs + road + insurance + contingency;
  // Customs value taken as goods + freight + insurance to the UK border.
  const duty = (factory + origin + ocean + insurance) * num(inputs.dutyRate);
  const irrecoverableVat = num(inputs.irrecoverableVatPerUnit);
  const landed = factory + logistics + duty + irrecoverableVat;

  const margin = c.marginOverride != null && Number.isFinite(c.marginOverride) ? c.marginOverride : num(inputs.targetMargin);
  const discount =
    c.discountOverride != null && Number.isFinite(c.discountOverride) ? c.discountOverride : num(inputs.discountAllowance);
  const minNet = margin < 1 ? roundUp2(landed / (1 - margin)) : 0;
  const listEx = discount < 1 ? roundUp2(minNet / (1 - discount)) : 0;
  const vat = round2(listEx * num(inputs.vatRate));
  const listIncl = round2(listEx + vat);
  const netAfterDiscount = round2(listEx * (1 - discount));
  const gmAfterDiscount = netAfterDiscount > 0 ? (netAfterDiscount - landed) / netAfterDiscount : 0;

  return {
    qty: q,
    variableCost: variable,
    setupShare,
    factory,
    ocean,
    origin,
    cfs,
    docs,
    customs,
    road,
    insurance,
    contingency,
    logistics,
    duty,
    irrecoverableVat,
    landed,
    minNet,
    listEx,
    vat,
    listIncl,
    netAfterDiscount,
    gmAfterDiscount,
    margin,
    discount,
  };
}

export function calcCosting(c: Costing, inputs: PricingInputs): TierResult[] {
  return sortedTiers(c.tiers).map((q) => calcTier(c, inputs, q));
}

export function sortedTiers(tiers: number[]): number[] {
  return [...new Set((tiers || []).map((t) => Math.round(num(t))).filter((t) => t > 0))].sort((a, b) => a - b);
}

/** The costing a product's prices come from: the one marked active, else the first. */
export function activeCosting(p: ProductPricing | null | undefined): Costing | null {
  if (!p?.costings?.length) return null;
  return p.costings.find((c) => c.active) || p.costings[0];
}

/** The tier price that applies to an order of `qty` per colour (null below the minimum). */
export function tierFor(results: TierResult[], qty: number): TierResult | null {
  let pick: TierResult | null = null;
  for (const r of results) if (qty >= r.qty) pick = r;
  return pick;
}

export function newId(prefix = 'x'): string {
  return prefix + Math.random().toString(36).slice(2, 9);
}

export const DEFAULT_COST_LINES = ['Fabric', 'Cut & sew', 'Trims / pack', 'Decor / wash', 'Overhead / QC'];

export function blankCosting(name = 'Main costing'): Costing {
  return {
    id: newId('c'),
    name,
    unit: 'piece',
    costLines: DEFAULT_COST_LINES.map((label) => ({ id: newId('l'), label, amount: 0 })),
    setupPerColour: 0,
    grossKgPerUnit: 0,
    cbmPerUnit: 0,
    tiers: [250, 300],
    marginOverride: null,
    discountOverride: null,
    notes: '',
    active: true,
  };
}

/* ---------- reading saved JSON safely ---------- */

const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
const optNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function parseInputs(raw: unknown): PricingInputs {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out = { ...DEFAULT_PRICING_INPUTS };
  for (const k of Object.keys(out) as (keyof PricingInputs)[]) {
    const d = DEFAULT_PRICING_INPUTS[k];
    if (typeof d === 'number') (out as Record<string, unknown>)[k] = num(r[k], d);
    else (out as Record<string, unknown>)[k] = typeof r[k] === 'string' ? str(r[k], 500) : d;
  }
  return out;
}

export function parseCosting(raw: unknown): Costing | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const lines = Array.isArray(r['costLines'])
    ? (r['costLines'] as unknown[])
        .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object')
        .map((l) => ({ id: str(l['id'], 40) || newId('l'), label: str(l['label'], 80), amount: num(l['amount']) }))
        .slice(0, 40)
    : [];
  const tiers = Array.isArray(r['tiers']) ? sortedTiers(r['tiers'] as number[]).slice(0, 20) : [];
  return {
    id: str(r['id'], 40) || newId('c'),
    name: str(r['name'], 120) || 'Costing',
    unit: r['unit'] === 'set' ? 'set' : 'piece',
    costLines: lines,
    setupPerColour: num(r['setupPerColour']),
    grossKgPerUnit: num(r['grossKgPerUnit']),
    cbmPerUnit: num(r['cbmPerUnit']),
    tiers,
    marginOverride: optNum(r['marginOverride']),
    discountOverride: optNum(r['discountOverride']),
    notes: str(r['notes'], 2000),
    active: r['active'] === true,
  };
}

export function parseProductPricing(raw: unknown): ProductPricing | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const productId = str(r['productId'], 80);
  if (!productId) return null;
  const costings = Array.isArray(r['costings'])
    ? (r['costings'] as unknown[]).map(parseCosting).filter((c): c is Costing => !!c).slice(0, 20)
    : [];
  if (costings.length && !costings.some((c) => c.active)) costings[0].active = true;
  return {
    productId,
    slug: str(r['slug'], 160),
    productName: str(r['productName'], 200),
    costings,
    updatedAt: str(r['updatedAt'], 40),
    source: str(r['source'], 200),
  };
}

export function parseBook(raw: unknown): PricingBook {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const products = Array.isArray(r['products'])
    ? (r['products'] as unknown[]).map(parseProductPricing).filter((p): p is ProductPricing => !!p)
    : [];
  return { inputs: parseInputs(r['inputs']), products, updatedAt: str(r['updatedAt'], 40) };
}

export function cloneCosting(c: Costing): Costing {
  return JSON.parse(JSON.stringify(c)) as Costing;
}
