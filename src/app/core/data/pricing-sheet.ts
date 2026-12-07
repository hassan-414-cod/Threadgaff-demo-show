import { Costing, DEFAULT_PRICING_INPUTS, PricingInputs, newId } from '../utils/pricing-calc';

/**
 * The client's workbook "Threadgaff_UK_Sea_Cost_and_Selling.xlsx" (estimating inputs dated
 * 4 Dec 2026), tabs Estimated Pricing, UK Sea Pricing and UK Sea Inputs, in USD.
 * Used once by the admin's "Fill from Excel sheet" buttons; after that the admin edits freely.
 */
export const SHEET_SOURCE = 'Excel sheet: UK Sea Cost and Selling, 4 Dec 2026';

export const SHEET_INPUTS: PricingInputs = {
  ...DEFAULT_PRICING_INPUTS,
  notes:
    'Planning allowances, not firm quotes. Excluded: storage/demurrage, customs examination, special delivery, ' +
    'UK warehousing, pick/pack, returns and selling overhead. 0% duty assumes a valid DCTS preference. ' +
    'Import VAT assumed fully recoverable by a VAT-registered importer.',
};

interface SheetRow {
  /** Website slug (Product Specs tab, column E). */
  slug: string;
  name: string;
  unit: 'piece' | 'set';
  /** Fabric, cut & sew, trims / pack, decor / wash, overhead / QC (USD). */
  lines: [number, number, number, number, number];
  setup: number;
  kg: number;
  cbm: number;
  notes: string;
  /** The sheet's own list prices ex VAT at 250 / 300, kept to check the calculator against. */
  expected: [number, number];
  alternative?: boolean;
}

export const SHEET_ROWS: SheetRow[] = [
  { slug: 'polo-shirts', name: 'Polo shirt', unit: 'piece', lines: [2.3, 1.15, 0.45, 0, 0.6], setup: 50, kg: 0.32, cbm: 0.0035, expected: [11.27, 11.22],
    notes: '80/20 interlock 240 GSM per description. Confirm 220 vs 240 GSM, composition and organic claim.' },
  { slug: 'printed-t-shirts', name: 'Plain T-shirt', unit: 'piece', lines: [1.65, 0.65, 0.3, 0.25, 0.4], setup: 35, kg: 0.25, cbm: 0.0025, expected: [8.7, 8.66],
    notes: '200 GSM cotton jersey, enzyme wash. Website 100 GSM ignored in favour of supplied description.' },
  { slug: 'sweat-t-shirt', name: 'Waffle long-sleeve', unit: 'piece', lines: [2.6, 1.05, 0.35, 0, 0.55], setup: 45, kg: 0.44, cbm: 0.0045, expected: [11.8, 11.76],
    notes: '280 GSM cotton waffle crew as written and second photo. First photo is a striped long-sleeve polo: separately estimated as an alternative.' },
  { slug: 'screen-printed', name: 'Screen printed tee', unit: 'piece', lines: [1.5, 0.65, 0.3, 0.65, 0.4], setup: 60, kg: 0.23, cbm: 0.0025, expected: [9.26, 9.19],
    notes: '180 GSM cotton. Allowance for front multicolour screen graphic shown. Confirm colour count and print dimensions.' },
  { slug: 'over-sized', name: 'Double sleeve sweatshirt', unit: 'piece', lines: [3.65, 1.45, 0.4, 0.7, 0.7], setup: 70, kg: 0.65, cbm: 0.007, expected: [16.92, 16.84],
    notes: '320 GSM 80/20 terry body plus interlock inner sleeves. Front graphic allowance. Confirm inner sleeve GSM and construction.' },
  { slug: 'drop-down-shoulder', name: 'Drop shoulder tee', unit: 'piece', lines: [1.9, 0.75, 0.3, 0.55, 0.45], setup: 55, kg: 0.29, cbm: 0.003, expected: [10.18, 10.13],
    notes: '200 GSM cotton oversized jersey. Front graphic shown included as screen-print allowance.' },
  { slug: 'sleeveless-shirts', name: 'Sleeveless applique top', unit: 'piece', lines: [1.65, 0.85, 0.3, 1.25, 0.5], setup: 75, kg: 0.23, cbm: 0.0025, expected: [11.02, 10.94],
    notes: '200 GSM cotton with large number/star applique. Confirm applique sizes and stitch count.' },
  { slug: 'hoodies', name: 'Embroidered hoodie', unit: 'piece', lines: [4.5, 1.8, 0.65, 1.8, 0.9], setup: 90, kg: 0.85, cbm: 0.009, expected: [22.38, 22.29],
    notes: '350 GSM 70/30 fleece, lined hood and front/right sleeve embroidery allowance. Confirm stitch count.' },
  { slug: 'jean-hoodie', name: 'Acid-wash placket hoodie', unit: 'piece', lines: [3.1, 1.7, 0.55, 1.1, 0.75], setup: 70, kg: 0.6, cbm: 0.0065, expected: [17.15, 17.07],
    notes: '270 GSM cotton heavy jersey, quarter placket and acid wash. It is not denim despite the product name.' },
  { slug: 'short-hoodie', name: 'Cropped fashion hoodie', unit: 'piece', lines: [2.7, 1.45, 0.5, 0.45, 0.65], setup: 60, kg: 0.56, cbm: 0.006, expected: [14.54, 14.47],
    notes: '270 GSM 60/40 terry, cropped body, small front decoration allowance. Confirm decoration method.' },
  { slug: 'v-neck-zip-hoodie', name: 'Quarter zip hoodie', unit: 'piece', lines: [4.5, 1.8, 0.85, 0, 0.85], setup: 60, kg: 0.85, cbm: 0.009, expected: [19.57, 19.52],
    notes: '350 GSM cotton fleece, quarter zip and hood. No decoration assumed.' },
  { slug: 'half-zip-upper', name: 'Quarter zip mock-neck', unit: 'piece', lines: [3.6, 1.5, 0.7, 0, 0.7], setup: 55, kg: 0.7, cbm: 0.0075, expected: [16.43, 16.37],
    notes: '350 GSM 65/35 fleece mock-neck, per description and second image. First image is a double-layer hoodie: priced as an alternative.' },
  { slug: 'maxi-t-shirt-dress', name: 'Maxi T-shirt dress', unit: 'piece', lines: [4.15, 1.4, 0.35, 0, 0.7], setup: 50, kg: 0.65, cbm: 0.0065, expected: [16.07, 16.02],
    notes: '250 GSM heavy jersey. 100% cotton assumed because composition missing. Confirm dress length and side slit.' },
  { slug: 'sweat-shirts-1', name: 'Chenille sweatshirt', unit: 'piece', lines: [3.8, 1.5, 0.5, 1.65, 0.8], setup: 90, kg: 0.76, cbm: 0.008, expected: [19.67, 19.58],
    notes: '380 GSM 80/20 fleece, chenille and applique front design. Confirm artwork size and patch construction.' },
  { slug: 'sweat-shirts-pockets', name: 'Decorated quarter-zip', unit: 'piece', lines: [3.65, 1.7, 0.7, 1.8, 0.8], setup: 90, kg: 0.76, cbm: 0.008, expected: [20.3, 20.22],
    notes: '300 GSM 95/5 terry. Written mock-neck conflicts with hood shown. Base allowance includes hood and quarter zip, chenille and puff print. Confirm construction.' },
  { slug: 'shorts', name: 'Baggy shorts', unit: 'piece', lines: [2.2, 1, 0.55, 0.25, 0.5], setup: 45, kg: 0.4, cbm: 0.004, expected: [11.48, 11.44],
    notes: '280 GSM cotton terry, pockets, elastic/drawcord and silicone wash. No graphic assumed.' },
  { slug: 'trousers', name: 'Jogger trouser only', unit: 'piece', lines: [3.15, 1.35, 0.6, 0.85, 0.65], setup: 65, kg: 0.59, cbm: 0.006, expected: [15.92, 15.85],
    notes: '280 GSM cotton terry jogger plus leg graphic. White 170 GSM T-shirt excluded. Confirm if intended as a complete set.' },
  { slug: 'premium', name: 'Polyester tracksuit', unit: 'set', lines: [4.7, 2.8, 1, 0, 1], setup: 70, kg: 1.05, cbm: 0.01, expected: [22.5, 22.44],
    notes: '250 GSM polyester interlock long-sleeve zip/mock-neck top plus trousers. Confirm top closure and trims.' },
  { slug: 'cotton-set', name: 'Cotton tee and shorts', unit: 'set', lines: [3.9, 1.7, 0.7, 0, 0.75], setup: 60, kg: 0.53, cbm: 0.0055, expected: [16.36, 16.29],
    notes: '220 GSM cotton jersey T-shirt plus shorts. Pockets, elastic and drawcord included.' },
  { slug: 'sweat-t-shirt', name: 'Alternative: striped LS polo', unit: 'piece', lines: [3.1, 1.5, 0.55, 0.45, 0.7], setup: 65, kg: 0.5, cbm: 0.005, expected: [14.95, 14.88], alternative: true,
    notes: 'Extra first photo on this product. Assumed 280 GSM cotton waffle, contrast chest panel and button placket. Confirm actual fabric.' },
  { slug: 'half-zip-upper', name: 'Alternative: double-layer hoodie', unit: 'piece', lines: [5.1, 2.1, 0.75, 0.5, 1], setup: 75, kg: 1.15, cbm: 0.012, expected: [23.44, 23.36], alternative: true,
    notes: 'Extra first photo on this product: double-layer 280 GSM cotton terry hoodie. Assumed two body layers, simple chest detail. Confirm layers and mapping.' },
];

const LINE_LABELS = ['Fabric', 'Cut & sew', 'Trims / pack', 'Decor / wash', 'Overhead / QC'];

export function sheetRowToCosting(row: SheetRow): Costing {
  return {
    id: newId('c'),
    name: row.name,
    unit: row.unit,
    costLines: row.lines.map((amount, i) => ({ id: newId('l'), label: LINE_LABELS[i], amount })),
    setupPerColour: row.setup,
    grossKgPerUnit: row.kg,
    cbmPerUnit: row.cbm,
    tiers: [250, 300],
    marginOverride: null,
    discountOverride: null,
    notes: row.notes,
    active: !row.alternative,
  };
}

/** The sheet's costings for one website slug (main first, then alternatives); empty if the sheet has none. */
export function sheetCostingsFor(slug: string): Costing[] {
  return SHEET_ROWS.filter((r) => r.slug === slug)
    .sort((a, b) => Number(!!a.alternative) - Number(!!b.alternative))
    .map(sheetRowToCosting);
}

export const SHEET_SLUGS: string[] = [...new Set(SHEET_ROWS.map((r) => r.slug))];
