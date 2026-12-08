import { ProductSpecs } from '../utils/product-specs';

/**
 * "Threadgaff Product Specifications (1).xlsx", sheet "Product Specs" (website data 3 Dec 2026).
 *
 * Column M (Product Description) is the owner's short note for every product; only Polo Shirts
 * also has the dropdown columns filled. Each row below keeps that note word for word (`raw`)
 * and turns it into a customer description, written specs and filter values, using only the
 * facts in the note. Anything unclear or contradictory is listed in `flags`, not guessed.
 */
export const SPECS_SHEET_SOURCE = 'Threadgaff Product Specifications (1).xlsx · Product Specs';

/** Filter values (existing dropdown options only; nothing new is created). */
export interface SheetAttrs {
  gender?: string;
  fit?: string;
  material?: string;
  /** Weight class option: 160 GSM (Light) / 180 GSM (Standard) / 220 GSM (Heavy). */
  gsm?: string;
  sleeve?: string;
  /** Added to the product's styles (never removes any). */
  style?: string[];
  /** Added to the product's decoration methods (never removes any). */
  decoration?: string[];
  /** Added to the product's sustainability values (never removes any). */
  sustainability?: string[];
}

export interface SpecsSheetRow {
  slug: string;
  name: string;
  raw: string;
  description: string;
  shortDescription: string;
  specs: Partial<ProductSpecs>;
  attrs: SheetAttrs;
  flags: string[];
}

const LIGHT = '160 GSM (Light)';
const STANDARD = '180 GSM (Standard)';
const HEAVY = '220 GSM (Heavy)';

export const SPECS_SHEET_ROWS: SpecsSheetRow[] = [
  {
    slug: 'polo-shirts',
    name: 'Polo Shirts',
    raw: 'short sleeve polo shirt, interlock fabric, 80% cotton 20%polyester ,gsm240.',
    description:
      'Short-sleeve polo shirt with a classic collar, made from 240 GSM interlock fabric in an 80% cotton / 20% polyester blend.',
    shortDescription: 'Interlock polo · 80% cotton / 20% polyester · 240 GSM',
    specs: { fabric: 'Interlock', composition: '80% cotton / 20% polyester', gsm: '240 GSM', neckline: 'Classic polo collar' },
    attrs: { gender: "Men's", material: 'Cotton Blend', gsm: HEAVY, sleeve: 'Short', style: ['Classic Collar'], sustainability: ['Organic Cotton'] },
    flags: [
      'The sheet\'s Material dropdown says "100% Cotton" but the description says 80% cotton / 20% polyester. Material is set to Cotton Blend to match the description.',
      'The sheet\'s GSM dropdown says 220 but the description says 240 GSM. The exact 240 GSM goes in the specs; the filter uses the Heavy class.',
      'Organic Cotton was picked in the sheet; please confirm it applies to an 80/20 blend.',
    ],
  },
  {
    slug: 'printed-t-shirts',
    name: 'Plain T-Shirts',
    raw: 'ss crew neck shirt,single jersey,100% cotton,gsm 200,enzyme wash',
    description: 'Short-sleeve crew-neck T-shirt in 200 GSM single jersey, 100% cotton, enzyme washed.',
    shortDescription: '100% cotton single jersey · 200 GSM · enzyme washed',
    specs: { fabric: 'Single jersey', composition: '100% cotton', gsm: '200 GSM', neckline: 'Crew neck', finish: 'Enzyme wash' },
    attrs: { material: '100% Cotton', gsm: STANDARD, sleeve: 'Short', style: ['crew'] },
    flags: ['Replaces the old card text "Pure cotton 100 GSM", which contradicts the sheet (200 GSM).'],
  },
  {
    slug: 'sweat-t-shirt',
    name: 'Sweat T-Shirt',
    raw: 'Ls crew neck shirt,fabric Waffle ,100%Cotton,gsm 280,',
    description: 'Long-sleeve crew-neck shirt in 280 GSM waffle fabric, 100% cotton.',
    shortDescription: '100% cotton waffle · 280 GSM · long sleeve',
    specs: { fabric: 'Waffle', composition: '100% cotton', gsm: '280 GSM', neckline: 'Crew neck' },
    attrs: { material: '100% Cotton', gsm: HEAVY, sleeve: 'Long', style: ['crew'] },
    flags: ['Replaces Material "Fleece" and GSM "160 GSM (Light)" currently set in admin, which contradict the sheet.'],
  },
  {
    slug: 'screen-printed',
    name: 'Screen Printed',
    raw: 'ss crew neck shirt,single jersey,100% cotton,gsm180,',
    description: 'Short-sleeve crew-neck T-shirt in 180 GSM single jersey, 100% cotton.',
    shortDescription: '100% cotton single jersey · 180 GSM',
    specs: { fabric: 'Single jersey', composition: '100% cotton', gsm: '180 GSM', neckline: 'Crew neck' },
    attrs: { material: '100% Cotton', gsm: STANDARD, sleeve: 'Short', style: ['crew'], decoration: ['Screen Print'] },
    flags: [],
  },
  {
    slug: 'over-sized',
    name: 'Double Layer Graphic T-Shirt',
    raw: 'Double layer sleeve sweatshirt,fabric terry and inner sleeve interlock,80%cotton 20% polyester,Gsm320,',
    description:
      'Double-layer-sleeve sweatshirt with a terry body and an interlock inner sleeve, 80% cotton / 20% polyester, 320 GSM.',
    shortDescription: 'Double-layer sleeve · terry + interlock · 320 GSM',
    specs: { fabric: 'Terry body, interlock inner sleeve', composition: '80% cotton / 20% polyester', gsm: '320 GSM' },
    attrs: { material: 'Cotton Blend', gsm: HEAVY },
    flags: ['The sheet calls this a sweatshirt while the product is named "Double Layer Graphic T-Shirt"; sleeve length is not stated, so it is left as is.'],
  },
  {
    slug: 'drop-down-shoulder',
    name: 'Drop Down Shoulder',
    raw: 'ss down shouler crew neck shirt,single jersey,100% cotton,gsm200,',
    description: 'Short-sleeve drop-shoulder crew-neck T-shirt in 200 GSM single jersey, 100% cotton.',
    shortDescription: 'Drop shoulder · 100% cotton single jersey · 200 GSM',
    specs: { fabric: 'Single jersey', composition: '100% cotton', gsm: '200 GSM', neckline: 'Crew neck, drop shoulder' },
    attrs: { material: '100% Cotton', gsm: STANDARD, sleeve: 'Short', style: ['crew'] },
    flags: [],
  },
  {
    slug: 'sleeveless-shirts',
    name: 'Sleeveless Shirts',
    raw: 'Sleeveless Shirt, single jersey,appliqué embroidery,100%cotton,gsm 200',
    description: 'Sleeveless shirt in 200 GSM single jersey, 100% cotton, with appliqué embroidery.',
    shortDescription: 'Sleeveless · 100% cotton single jersey · 200 GSM',
    specs: { fabric: 'Single jersey', composition: '100% cotton', gsm: '200 GSM', decorationDetail: 'Appliqué embroidery' },
    attrs: { material: '100% Cotton', gsm: STANDARD, sleeve: 'Sleeveless', decoration: ['Embroidery'] },
    flags: ['Replaces the old card text "Good quality sleeveless shirt".'],
  },
  {
    slug: 'hoodies',
    name: 'Simple Hoodies',
    raw: 'ls pullover hoodie,fabric fleece,front body and wearer right sleeve emb,70%cotton 30% poly,gsm 350',
    description:
      'Long-sleeve pullover hoodie in 350 GSM fleece, 70% cotton / 30% polyester, with embroidery on the front body and the wearer’s right sleeve.',
    shortDescription: 'Pullover fleece hoodie · 70/30 cotton-poly · 350 GSM',
    specs: {
      fabric: 'Fleece',
      composition: '70% cotton / 30% polyester',
      gsm: '350 GSM',
      decorationDetail: 'Embroidery on front body and wearer’s right sleeve',
    },
    attrs: { material: 'Cotton Blend', gsm: HEAVY, sleeve: 'Long', style: ['Pullover'], decoration: ['Embroidery'] },
    flags: [],
  },
  {
    slug: 'jean-hoodie',
    name: 'Jean Hoodie',
    raw: 'quarter placket pullover hoodie,acid wash,heavy jersey,100% cotton,gam 270',
    description: 'Quarter-placket pullover hoodie in 270 GSM heavy jersey, 100% cotton, acid washed.',
    shortDescription: 'Acid-wash heavy jersey hoodie · 100% cotton · 270 GSM',
    specs: { fabric: 'Heavy jersey', composition: '100% cotton', gsm: '270 GSM', closure: 'Quarter placket', finish: 'Acid wash' },
    attrs: { material: '100% Cotton', gsm: HEAVY, style: ['Pullover'] },
    flags: ['Replaces Material "Fleece" currently set in admin (the sheet says heavy jersey, 100% cotton). "gam 270" read as 270 GSM.'],
  },
  {
    slug: 'short-hoodie',
    name: 'Short Hoodie',
    raw: 'pullover fashion hoodie,fabric terry,60%cotton 40% poly,gsm 270',
    description: 'Pullover fashion hoodie in 270 GSM terry, 60% cotton / 40% polyester.',
    shortDescription: 'Terry fashion hoodie · 60/40 cotton-poly · 270 GSM',
    specs: { fabric: 'Terry', composition: '60% cotton / 40% polyester', gsm: '270 GSM' },
    attrs: { material: 'Cotton Blend', gsm: HEAVY, style: ['Pullover'] },
    flags: ['Sleeve length is not stated in the sheet, so it is left as is.'],
  },
  {
    slug: 'v-neck-zip-hoodie',
    name: 'V-Neck Zip Hoodie',
    raw: 'quarter zipper pullover hoodie,,100% cotton fleece fabric,gam 350',
    description: 'Quarter-zip pullover hoodie in 350 GSM fleece, 100% cotton.',
    shortDescription: 'Quarter-zip fleece hoodie · 100% cotton · 350 GSM',
    specs: { fabric: 'Fleece', composition: '100% cotton', gsm: '350 GSM', closure: 'Quarter zip' },
    attrs: { material: '100% Cotton', gsm: HEAVY, style: ['Pullover', 'Zip-Up'] },
    flags: ['Replaces Material "Cotton Blend" currently set in admin (the sheet says 100% cotton). "gam 350" read as 350 GSM.'],
  },
  {
    slug: 'half-zip-upper',
    name: 'Half Zip Upper',
    raw: 'quarter zipper mock neck sweatshirt,65% cotton 35%polyester, fleece fabric,gam 350',
    description: 'Quarter-zip mock-neck sweatshirt in 350 GSM fleece, 65% cotton / 35% polyester.',
    shortDescription: 'Quarter-zip mock neck · fleece · 350 GSM',
    specs: { fabric: 'Fleece', composition: '65% cotton / 35% polyester', gsm: '350 GSM', neckline: 'Mock neck', closure: 'Quarter zip' },
    attrs: { material: 'Cotton Blend', gsm: HEAVY, style: ['Zip-Up'] },
    flags: ['"gam 350" read as 350 GSM.'],
  },
  {
    slug: 'maxi-t-shirt-dress',
    name: 'Maxi T-Shirt Dress',
    raw: 'SS long Dress crew neck,heavy jersey,250 gsm',
    description: 'Short-sleeve long crew-neck T-shirt dress in 250 GSM heavy jersey.',
    shortDescription: 'Heavy jersey maxi dress · 250 GSM',
    specs: { fabric: 'Heavy jersey', gsm: '250 GSM', neckline: 'Crew neck' },
    attrs: { gsm: HEAVY, sleeve: 'Short', style: ['crew'] },
    flags: ['Fibre composition is not stated in the sheet; the current Material (100% Cotton) is kept.'],
  },
  {
    slug: 'sweat-shirts-1',
    name: 'Sweat Shirts',
    raw: 'Ls sweatshirt,fleece fabric, chenille embroidery and applique,80% cotton ,20% polyester, Gsm 380',
    description: 'Long-sleeve sweatshirt in 380 GSM fleece, 80% cotton / 20% polyester, with chenille embroidery and appliqué.',
    shortDescription: 'Fleece sweatshirt · chenille & appliqué · 380 GSM',
    specs: {
      fabric: 'Fleece',
      composition: '80% cotton / 20% polyester',
      gsm: '380 GSM',
      decorationDetail: 'Chenille embroidery and appliqué',
    },
    attrs: { material: 'Cotton Blend', gsm: HEAVY, sleeve: 'Long', decoration: ['Embroidery'] },
    flags: [],
  },
  {
    slug: 'sweat-shirts-pockets',
    name: 'Sweat Shirts (Pockets)',
    raw: 'quarter zipper mock neck sweatshirt,95% cotton,05%polyester,chenille embroidery and puff print, terry fabric,gam 300',
    description:
      'Quarter-zip mock-neck sweatshirt in 300 GSM terry, 95% cotton / 5% polyester, with chenille embroidery and puff print.',
    shortDescription: 'Quarter-zip terry sweatshirt · chenille & puff print · 300 GSM',
    specs: {
      fabric: 'Terry',
      composition: '95% cotton / 5% polyester',
      gsm: '300 GSM',
      neckline: 'Mock neck',
      closure: 'Quarter zip',
      decorationDetail: 'Chenille embroidery and puff print',
    },
    attrs: { material: 'Cotton Blend', gsm: HEAVY, style: ['Zip-Up'], decoration: ['Embroidery', 'Screen Print'] },
    flags: ['Puff print is listed under Screen Print (it is a screen-printing method). The sheet does not describe the pockets.'],
  },
  {
    slug: 'shorts',
    name: 'Shorts',
    raw: 'baggy short,fabric terry ,Silicone Wash,100%cotton,gsm280',
    description: 'Baggy shorts in 280 GSM terry, 100% cotton, silicone washed.',
    shortDescription: 'Baggy terry shorts · 100% cotton · 280 GSM',
    specs: { fabric: 'Terry', composition: '100% cotton', gsm: '280 GSM', finish: 'Silicone wash' },
    attrs: { material: '100% Cotton', gsm: HEAVY, fit: 'Relaxed' },
    flags: ['Replaces Material "Cotton Blend" (sheet: 100% cotton) and Fit "Regular" with Relaxed for "baggy".'],
  },
  {
    slug: 'trousers',
    name: 'Trousers',
    raw: 'Ss crew neck shirt, jersey  fabric ,100% cotton,gsm 170               jogger trouser,terry fabric,100% cotton,Gsm 280',
    description:
      'Short-sleeve crew-neck shirt in 170 GSM jersey with jogger trousers in 280 GSM terry, both 100% cotton.',
    shortDescription: 'Jersey tee 170 GSM + terry joggers 280 GSM · 100% cotton',
    specs: {
      fabric: 'Shirt: jersey · Trouser: terry',
      composition: '100% cotton',
      gsm: 'Shirt 170 GSM · Trouser 280 GSM',
      neckline: 'Crew neck (shirt)',
    },
    attrs: { material: '100% Cotton', style: ['crew'] },
    flags: ['The sheet describes a shirt + jogger set for the product named "Trousers"; please confirm. Two fabric weights, so the GSM filter is left as is.'],
  },
  {
    slug: 'premium',
    name: 'Premium',
    raw: 'Men’s Long Sleeve Mock Neck Sweatshirt & Trouser Tracksuit Set, 100% polester , inerlock fabric,gsm250',
    description: 'Men’s tracksuit set: long-sleeve mock-neck sweatshirt and trousers in 250 GSM interlock, 100% polyester.',
    shortDescription: 'Mock-neck tracksuit set · 100% polyester interlock · 250 GSM',
    specs: { fabric: 'Interlock', composition: '100% polyester', gsm: '250 GSM', neckline: 'Mock neck' },
    attrs: { gender: "Men's", gsm: HEAVY, sleeve: 'Long' },
    flags: ['There is no "Polyester" Material option on the site, so Material is left as is (add one under Attributes if you want it).'],
  },
  {
    slug: 'cotton-set',
    name: 'Cotton Set',
    raw: 'SS Crew Neck shirt & Shorts Set.fabric jersy, 100%cotton,gsm220',
    description: 'Short-sleeve crew-neck shirt and shorts set in 220 GSM jersey, 100% cotton.',
    shortDescription: 'Tee & shorts set · 100% cotton jersey · 220 GSM',
    specs: { fabric: 'Jersey', composition: '100% cotton', gsm: '220 GSM', neckline: 'Crew neck' },
    attrs: { material: '100% Cotton', gsm: HEAVY, sleeve: 'Short', style: ['crew'] },
    flags: [],
  },
];

/** Notes on the sheet itself, shown above the import. */
export const SPECS_SHEET_NOTES = [
  'Collar Sleeves and Jersey Hoodie are not in the sheet, so they are not changed.',
  'A loose note under the table ("Double layer pullover hoodie, terry, 100% cotton, Gsm280") is not linked to any product, so it is not imported.',
  'The GSM filter on the site only has 3 classes. The exact GSM goes in the specs; the filter is set by weight: under 170 Light, 170–209 Standard, 210 and up Heavy (the sheet itself picked Heavy for the 240 GSM polo).',
  'Filters are only changed where the sheet states the value. Styles, decoration and sustainability are only added to, never removed.',
  'The sheet has no sizes, colours, care, packaging, lead time, weights or measurements filled in; those spec fields stay empty and editable.',
];
