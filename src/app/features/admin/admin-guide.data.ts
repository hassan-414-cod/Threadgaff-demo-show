/**
 * The admin guide: a short manual of the admin console, chapter by chapter.
 * Plain data, so it is easy to keep up to date: change the text here and the Admin guide
 * screen (admin-guide.component.ts) shows it, searchable.
 */

/** Where an "Open this screen" button takes the admin. */
export interface GuideTarget {
  view:
    | 'home'
    | 'overview'
    | 'products'
    | 'add'
    | 'brands'
    | 'categories'
    | 'attributes'
    | 'pricing'
    | 'specs'
    | 'enquiries'
    | 'quotations'
    | 'invoices'
    | 'orders'
    | 'settings';
  /** A tab of the Home page screen. */
  tab?: 'catalogues' | 'slider' | 'texts' | 'filters';
  label: string;
}

export interface GuideTopic {
  id: string;
  chapter: string;
  title: string;
  /** One or two sentences: what this is for. */
  summary: string;
  /** Numbered steps. */
  steps?: string[];
  /** Good to know. */
  tips?: string[];
  /** Extra words people might search for. */
  keywords?: string[];
  open?: GuideTarget;
}

export const GUIDE_CHAPTERS = [
  'Getting started',
  'Home page',
  'Products',
  'Prices & specifications',
  'Sales',
  'Settings',
  'Help & troubleshooting',
];

/** "Where do I change…?" — the quick map at the top of the guide. */
export const GUIDE_QUICK_MAP: { want: string; where: string; topic: string }[] = [
  { want: 'Change the big pictures on the home page', where: 'Home page › Slider', topic: 'home-slider' },
  { want: 'Change the catalogue cards on the home page', where: 'Home page › Catalogues', topic: 'home-catalogues' },
  { want: 'Change the top banner, tagline or footer text', where: 'Home page › Texts', topic: 'home-texts' },
  { want: 'Choose which filters customers see in the shop', where: 'Home page › Filters', topic: 'home-filters' },
  { want: 'Add a new product', where: 'Products › Add New Product', topic: 'product-add' },
  { want: 'Edit a product, its description or specs', where: 'Products › All Products › Edit', topic: 'product-edit' },
  { want: 'Hide a product from the website', where: 'Products › All Products › Live switch', topic: 'product-live' },
  { want: 'Copy a product to make a new one', where: 'Products › All Products › Duplicate', topic: 'product-duplicate' },
  { want: 'Put a product in two catalogues', where: 'Product editor › Product categories panel', topic: 'categories' },
  { want: 'Add a neckline, GSM or decoration option', where: 'Products › Attributes', topic: 'attributes' },
  { want: 'Show or hide prices on the website', where: 'Products › Pricing', topic: 'pricing-website' },
  { want: 'Convert dollars to pounds (or back)', where: 'Products › Pricing › Currency exchange', topic: 'pricing-currency' },
  { want: 'Answer a customer’s quote request', where: 'Sales › Inquiries', topic: 'inquiries' },
  { want: 'Make a quotation, invoice or order', where: 'Sales › Quotations / Invoices / Orders', topic: 'sales-chain' },
];

export const GUIDE_TOPICS: GuideTopic[] = [
  // ───────── Getting started ─────────
  {
    id: 'start-layout',
    chapter: 'Getting started',
    title: 'Signing in and finding your way',
    summary:
      'The admin console is at /admin. The menu on the left opens every screen; the screen itself opens on the right.',
    steps: [
      'Open the website and go to /admin. Sign in with your admin email and password.',
      'Use the left menu: Home page, Overview, Products (click it to open its sub-menu), the Sales screens and Settings.',
      'Click “View storefront” at the bottom of the menu to see the website as a customer does.',
      'Click “Sign out” when you are done, especially on a shared computer.',
    ],
    tips: [
      'You stay signed in only in that browser tab. A new tab or window asks you to sign in again.',
      'Click “Admin guide” in the menu at any time to come back to this manual.',
    ],
    keywords: ['login', 'log in', 'password', 'menu', 'sidebar', 'navigation', 'logout'],
  },
  {
    id: 'start-overview',
    chapter: 'Getting started',
    title: 'Overview: your dashboard',
    summary:
      'Overview shows the numbers at a glance: catalogues, products (live and hidden), open orders, inquiries, quotations, invoices and revenue.',
    steps: [
      'Click “Overview” in the left menu.',
      'Read the tiles at the top for the totals.',
      'Use “View all” next to Recent products or Recent enquiries to jump to the full list.',
    ],
    tips: ['Numbers take a second or two to load after you open the screen.'],
    keywords: ['dashboard', 'stats', 'totals', 'summary', 'revenue'],
    open: { view: 'overview', label: 'Open Overview' },
  },
  {
    id: 'start-journey',
    chapter: 'Getting started',
    title: 'How a customer moves through the website',
    summary:
      'Customers browse products, customise one in the Custom Designer, see an estimated price, then send a quotation request that arrives in Inquiries.',
    steps: [
      'Products page: the customer browses by catalogue tab, filters and sort, and reads each product’s short description.',
      'Custom Designer: the customer picks the style, colour, branding, private label and quantities per size.',
      'Quantity & Price step: the estimated price, VAT and total show if you switched prices on (see Pricing).',
      'Review step: “Request Final Quotation” opens the quotation form, where the customer adds their details and sends it.',
      'The request arrives under Sales › Inquiries. From there you make a quotation, then an invoice, then an order.',
    ],
    keywords: ['customer flow', 'checkout', 'designer', 'quote', 'journey', 'how it works'],
  },

  // ───────── Home page ─────────
  {
    id: 'home-catalogues',
    chapter: 'Home page',
    title: 'Catalogue cards on the home page',
    summary: 'The cards that lead customers into each catalogue (T-Shirts, Hoodies…), with their pictures and order.',
    steps: [
      'Click “Home page” in the left menu, then the “Catalogues” tab.',
      'Change a card’s picture or text, or change the order of the cards.',
      'Use “Use my collections automatically” to rebuild the cards from your catalogues.',
      'Save your changes; “Discard changes” throws away what you have not saved.',
    ],
    keywords: ['collections', 'cards', 'home', 'front page', 'categories on home'],
    open: { view: 'home', tab: 'catalogues', label: 'Open Home page › Catalogues' },
  },
  {
    id: 'home-slider',
    chapter: 'Home page',
    title: 'Slider pictures',
    summary: 'The large rotating pictures at the top of the home page.',
    steps: [
      'Click “Home page”, then the “Slider” tab.',
      'Add a picture, change one, or press “Remove” to take one out.',
      'Put the slides in the order they should play.',
      'Save your changes.',
    ],
    tips: ['Use wide, sharp pictures. Large files make the home page slower; keep them reasonably small.'],
    keywords: ['banner image', 'hero', 'carousel', 'slideshow', 'pictures', 'photos'],
    open: { view: 'home', tab: 'slider', label: 'Open Home page › Slider' },
  },
  {
    id: 'home-texts',
    chapter: 'Home page',
    title: 'Website texts: banner, tagline, shop heading, footer',
    summary:
      'The short texts around the site: the top banner, the tagline under the hero, the shop heading and intro line, the footer and the contact email.',
    steps: [
      'Click “Home page”, then the “Texts” tab.',
      'Edit the field you want (Top banner, Tagline under the hero, Shop heading, Shop intro line, Footer, Contact email).',
      'Save. “Restore default texts” puts the original wording back.',
    ],
    tips: ['In the top banner, separate short phrases with “ • ”.'],
    keywords: ['banner text', 'announcement', 'tagline', 'footer', 'email', 'contact', 'wording', 'copy'],
    open: { view: 'home', tab: 'texts', label: 'Open Home page › Texts' },
  },
  {
    id: 'home-filters',
    chapter: 'Home page',
    title: 'Shop filters',
    summary:
      'Choose which filter checklists customers see on the Products page (Gender, Material, Sustainability… plus Fit, Sleeve and Style), and add your own.',
    steps: [
      'Click “Home page”, then the “Filters” tab.',
      'Hide a filter you do not want customers to see, or “Add a filter” with a heading and checklist items.',
      'Save. The Products page shows the change on the next visit.',
    ],
    tips: [
      'A filter only finds a product when that product has the value ticked (in the product editor or on a colour variant).',
      'Filters match whole values: “V-Neck” finds V-Neck products only, not every “Neck” product.',
    ],
    keywords: ['filter', 'checklist', 'facets', 'gender filter', 'material filter'],
    open: { view: 'home', tab: 'filters', label: 'Open Home page › Filters' },
  },

  // ───────── Products ─────────
  {
    id: 'product-find',
    chapter: 'Products',
    title: 'Finding a product',
    summary: 'All Products lists every product, live and hidden, with its picture, catalogue and switches.',
    steps: [
      'Click “Products” in the left menu, then “All Products”.',
      'Type in the search box or choose a category to narrow the list.',
      'Click “Edit” on a row to open the product editor.',
    ],
    keywords: ['search product', 'list', 'all products', 'find'],
    open: { view: 'products', label: 'Open All Products' },
  },
  {
    id: 'product-add',
    chapter: 'Products',
    title: 'Adding a new product (5 steps)',
    summary: 'The product editor walks you through five steps. You can go back and forth before saving.',
    steps: [
      'Step 1 · Basic Information: the name customers see, SKU and web address (slug). You can also start from an existing product. Tick its categories and brand in the “Product categories” and “Product brands” panels beside the form.',
      'Step 2 · Details & Pricing: fit, base price, badge, status (Live or hidden), short description (shop cards), full description (Designer), specifications, sizes and filter values.',
      'Step 3 · Decoration: the decoration methods, GSM options, logo placements, private-label options and any custom attributes the customer may choose.',
      'Step 4 · Colours & Media: add each colour with its name and HEX colour, its pictures and angles, and per-colour sleeve, style/neckline, filters and description.',
      'Step 5 · Review: check everything, then save. Set the product Live when it is ready for customers.',
    ],
    tips: [
      'A product with no picture shows “No picture yet” in the shop: add at least one picture per colour.',
      'Keep the short description to one line; it is shown on every shop card.',
      'Saving keeps you on the product so you can carry on; a message confirms it was saved. Use “Cancel” or the menu to go back to the list.',
    ],
    keywords: ['new product', 'create product', 'editor', 'wizard', 'steps', 'sku'],
    open: { view: 'add', label: 'Open Add New Product' },
  },
  {
    id: 'product-edit',
    chapter: 'Products',
    title: 'Editing descriptions and specifications',
    summary:
      'Each product has a short description (shop cards), a full description (Custom Designer) and a Specifications block shown to customers in the Designer.',
    steps: [
      'Open the product (All Products › Edit) and go to Step 2 · Details & Pricing.',
      'Short description: one line for the shop card. Full description: the longer text in the Designer.',
      'Specifications: fill what you know (style code, fabric, composition, GSM, neckline, closure, pockets, cuffs, wash/finish, size range, measurements, weight, lead time, sample price, care / washing instructions, packaging, notes, spec status).',
      'Empty fields are not shown to customers. Spec status (Draft / In review / Approved) is for you only and never shown.',
      'Save.',
    ],
    tips: [
      'Washing instructions go in “Care / washing instructions”.',
      'Type the sample price as it should read, for example £35.00.',
      'A product opens in steps: its details and colours show at once, then each colour’s pictures fill in one by one. Big products (many colours and pictures) can take the server 20–40 seconds; there is no time limit, it keeps loading. Save unlocks when everything is in. If the connection or the server fails, press “Try again”.',
    ],
    keywords: [
      'description', 'specs', 'specifications', 'care', 'washing', 'wash instructions', 'sample price',
      'spec status', 'approved', 'draft', 'lead time', 'measurements', 'composition', 'gsm', 'packaging',
      'loading', 'slow', 'failed to load product', 'cannot reach the api', 'try again',
    ],
    open: { view: 'products', label: 'Open All Products' },
  },
  {
    id: 'product-colours',
    chapter: 'Products',
    title: 'Colours and pictures',
    summary:
      'Every colour of a product has its own name, colour code and pictures. The first colour in the list is the one the shop shows first.',
    steps: [
      'Open the product and go to Step 4 · Colours & Media.',
      'Add a colour, give it a clear name (Navy, Heather Grey…) and its HEX colour. Its description is written for you: it copies another colour’s description with the new colour’s name swapped in, or else starts from the product’s short description. While you type the name, the description follows it. Once you edit the description yourself, it is yours and stays as you wrote it. If every other colour has the same own price, the new colour starts with that price too.',
      'Add its pictures: the first one is the shop picture (the model photo), the others are angles for the Designer.',
      'Keep the colour you want customers to see first at the top of the list.',
      'Save.',
    ],
    tips: [
      'On a product that is already saved, the photos you add to a colour go up together in one batch: a new colour is first saved once, then all its photos upload, then the colour is saved once when its last photo is done. The line under “Web shoot” shows the progress (“Uploading Navy: 2 of 5 photos done…”, then “all 5 photos saved ✓”). Up to six photos go up at the same time, across all colours; each colour finishes on its own.',
      'If the server is busy while a photo is still going up, it says “Server busy, sending again (try 2 of 3)”. The progress bar keeps its place instead of jumping back to 0%. A photo that has fully reached the server is never sent a second time: when the colour is saved, the app checks the server has it and sends it again only if it is really missing, so you never get the same photo twice.',
      'There is no time limit on uploads: a slow server is waited for. Only a real failure shows “Upload failed” with a Retry button. Pressing Save while photos are still going up waits for them first, so nothing is lost or sent twice.',
      'While a product opens, the Save button says “Loading…”, each colour in the list says “Loading…” until its pictures are in, and every picture frame shows “Loading…” until its own picture has arrived, so you never see another colour’s photo in the wrong place. Pictures cannot be added while the product is still loading.',
      'On a new product the pictures are stored when you first press Save.',
      'Saving keeps you on the product; go back to the list yourself when you are done.',
    ],
    keywords: ['colour', 'color', 'variant', 'images', 'photos', 'pictures', 'upload', 'media', 'swatch colour', 'upload failed', 'timeout', 'stuck', 'saving the photo', 'retry', 'wrong picture'],
    open: { view: 'products', label: 'Open All Products' },
  },
  {
    id: 'product-live',
    chapter: 'Products',
    title: 'Showing, hiding or deleting a product',
    summary: 'The Live switch on each row decides whether customers can see the product. Delete removes it for good.',
    steps: [
      'Go to All Products.',
      'Use the “Live” switch on a row: on = visible on the website, off = hidden (kept in the admin).',
      'To remove a product completely, click “Delete” and confirm. This cannot be undone.',
    ],
    tips: [
      'Prefer hiding over deleting: a hidden product keeps all its pictures and settings for later.',
      'Deleting also removes the product’s pricing calculator, its price on the website and its swatch and filter settings, so nothing is left behind.',
    ],
    keywords: ['hide', 'unpublish', 'publish', 'live', 'visible', 'remove', 'delete product', 'active'],
    open: { view: 'products', label: 'Open All Products' },
  },
  {
    id: 'product-duplicate',
    chapter: 'Products',
    title: 'Duplicating a product',
    summary:
      'Make a full copy of a product to start a new one from it: details, categories, colours and pictures, sizes, specifications, filters and its pricing calculator are all copied.',
    steps: [
      'Go to All Products (or open a catalogue under Categories).',
      'Click “Duplicate” on the product’s row (between Edit and Delete).',
      'Choose “Same name” to keep the name, or “Different name” and type the new name.',
      'Leave “Keep the copy hidden (Off) until I’ve edited it” ticked so customers do not see two identical products.',
      'Click “Duplicate”. The copy appears in the list; click “Edit” on it to change what is different.',
      'When the copy is ready, switch it “Live”.',
    ],
    tips: [
      'The copy gets its own web address (slug), for example “polo-shirts-copy”, and its own SKU ending in “-COPY”. You can change both in the editor.',
      'Pictures are linked, not uploaded again, so duplicating is quick. To give the copy different pictures, upload new ones in its editor.',
      'If the original’s price is kept off the website, the copy’s price is too.',
    ],
    keywords: ['duplicate', 'copy', 'clone', 'same product', 'new from existing', 'template product', 'replicate'],
    open: { view: 'products', label: 'Open All Products' },
  },
  {
    id: 'product-swatches',
    chapter: 'Products',
    title: 'Colour dots and “Show all variants”',
    summary:
      'On the All Products list, three ticks per product decide how its colours appear to customers.',
    steps: [
      '“Products page”: show the colour dots under the product in the shop.',
      '“Custom Designer”: show the colour name and colour swatches in the Designer.',
      '“Show all variants”: ticked = every colour is its own tile in the shop; unticked = one tile with a “Show all” button.',
    ],
    tips: ['Customers can open a product with “Show all” but cannot fold it back; there is no Collapse button for them.'],
    keywords: ['swatches', 'colour dots', 'show all', 'collapse', 'tiles', 'variants', 'expand'],
    open: { view: 'products', label: 'Open All Products' },
  },
  {
    id: 'categories',
    chapter: 'Products',
    title: 'Categories (catalogues)',
    summary:
      'Categories are the catalogue tabs customers see in the shop (T-Shirts, Hoodies, Polo Shirts…). A product has one main category and can have extra ones.',
    steps: [
      'Click Products › Categories to add, rename, reorder or hide a category.',
      'To put a product in a category, open the product and tick the category in the “Product categories” panel beside the form. The first one is its main category; any others are extra.',
      'A product with an extra category appears in that category’s tab too (for example Polo Shirts is in both T-Shirts and Polo Shirts).',
    ],
    tips: ['A category tab with no products shows “No products in this catalogue yet”. Hide it or add products to it.'],
    keywords: ['catalogue', 'catalog', 'collection', 'category', 'tabs', 'extra category', 'two categories'],
    open: { view: 'categories', label: 'Open Categories' },
  },
  {
    id: 'attributes',
    chapter: 'Products',
    title: 'Attributes: the options customers pick',
    summary:
      'Attributes are the lists behind the Designer options and the shop filters: style/neckline, GSM, decoration, logo placement, private label, gender, fit, material, sleeve, sustainability.',
    steps: [
      'Click Products › Attributes.',
      'Open an attribute to add, rename or remove its options.',
      '“Add an attribute” creates a new list (name, type, options).',
      'Then tick the options a product offers in the product editor.',
    ],
    tips: [
      'Removing an option also removes it from every product that had it ticked: check first.',
      'Some built-in attributes (such as product specs) are system ones and cannot be deleted.',
    ],
    keywords: ['options', 'neckline', 'style', 'gsm', 'decoration', 'embroidery', 'print', 'placement', 'private label', 'fit', 'sleeve', 'material', 'gender'],
    open: { view: 'attributes', label: 'Open Attributes' },
  },
  {
    id: 'brands',
    chapter: 'Products',
    title: 'Brands',
    summary: 'Brands you can attach to products.',
    steps: ['Click Products › Brands.', 'Add, rename or delete a brand.', 'Attach a brand to a product in the “Product brands” panel of the product editor.'],
    keywords: ['brand', 'label', 'maker'],
    open: { view: 'brands', label: 'Open Brands' },
  },

  // ───────── Prices & specifications ─────────
  {
    id: 'pricing-calculator',
    chapter: 'Prices & specifications',
    title: 'The pricing calculator',
    summary:
      'Pricing holds each product’s cost build-up and list prices by quantity (from the pricing workbook), plus shared settings such as freight and currency, and a USD ⇄ GBP converter.',
    steps: [
      'Click Products › Pricing.',
      'Click “Edit” on a product to change its costs and quantity tiers (MOQ is the first tier).',
      'Shared settings apply to every product.',
      '“Reset to Excel values” puts back the original workbook figures.',
    ],
    tips: ['Costs are never shown on the website; only list prices per tier are, and only when you switch prices on.'],
    keywords: ['price', 'cost', 'calculator', 'moq', 'tiers', 'margin', 'freight', 'currency', 'excel'],
    open: { view: 'pricing', label: 'Open Pricing' },
  },
  {
    id: 'pricing-website',
    chapter: 'Prices & specifications',
    title: 'Showing prices on the website (and VAT)',
    summary:
      'Choose whether customers see prices (“$X / piece · MOQ N” on shop cards and live totals in the Designer), whether VAT is added, and which products show a price.',
    steps: [
      'Click Products › Pricing and find the “Prices on the website” card.',
      'Switch “Show prices on the website” on or off.',
      'Switch VAT on to show VAT and the total including VAT in the Designer and the quotation form.',
      'Untick “On site” for any product whose price should stay hidden; it shows “Quote on request”.',
    ],
    keywords: ['show price', 'hide price', 'vat', 'tax', 'quote on request', 'on site', 'public price'],
    open: { view: 'pricing', label: 'Open Pricing' },
  },
  {
    id: 'pricing-currency',
    chapter: 'Prices & specifications',
    title: 'Currency exchange (USD ⇄ GBP)',
    summary:
      'Convert any amount between US dollars and pounds sterling, and see the pound value of every price in the Pricing table. The website keeps showing prices in USD.',
    steps: [
      'Click Products › Pricing and find the “Currency exchange (USD ⇄ GBP)” card.',
      'Press “Get today’s rate” to fill in today’s official rate (European Central Bank), or type the rate yourself in “1 USD = GBP”. The reverse rate (1 GBP = … USD) shows underneath.',
      'Press “Save rate” to keep it. Until you save, the card says “Unsaved changes”.',
      'To convert: type an amount, choose “$ USD → £ GBP” or “£ GBP → $ USD”, and read the result on the right.',
      'Press ⇄ to swap the direction; the result becomes the new amount, so you can convert back.',
      'In the Products table below, the grey “≈ £” amounts are each price converted at the saved rate.',
    ],
    tips: [
      'Rates change every day: press “Get today’s rate” and Save before you quote a customer in pounds.',
      'The rate only converts for you to read. It does not change the costs, the list prices or what customers see.',
      '“Reset to Excel values” keeps your exchange rate, because the rate is not part of the workbook.',
      'If “Get today’s rate” fails (no internet or the rate service is down), type the rate in by hand.',
    ],
    keywords: ['currency', 'exchange', 'exchange rate', 'convert', 'converter', 'usd', 'gbp', 'dollar', 'pound', 'sterling', 'fx', 'rate'],
    open: { view: 'pricing', label: 'Open Pricing' },
  },
  {
    id: 'specs-import',
    chapter: 'Prices & specifications',
    title: 'Importing specifications from the workbook',
    summary:
      'Specs import reads the Product Specifications workbook and shows, product by product, what it would change before anything is saved.',
    steps: [
      'Click Products › Specs import.',
      'Open each product to read the proposed changes; untick any you do not want.',
      'Apply. A backup is kept first, so “Undo” can put the products back as they were.',
    ],
    tips: ['Only existing options are used; the import never deletes colours, pictures or options.'],
    keywords: ['import', 'workbook', 'spreadsheet', 'xlsx', 'excel', 'specs sheet', 'undo', 'backup'],
    open: { view: 'specs', label: 'Open Specs import' },
  },

  // ───────── Sales ─────────
  {
    id: 'inquiries',
    chapter: 'Sales',
    title: 'Inquiries: quote requests from customers',
    summary:
      'Every quotation request sent from the website arrives here with the customer’s details, everything they checked out with (garment, colour, decoration, sizes, placements), the prices they saw, their logo and their notes.',
    steps: [
      'Click Sales › Inquiries. The number next to it shows how many there are.',
      'Open an inquiry. “Order and prices” lists what the customer chose and the quantity, unit price, subtotal, VAT and total they saw at checkout. Their logo is shown as a picture, with a Download button.',
      'Use Export to print it, or save it as PDF, Word or CSV. The export includes the order lines, prices, logo and pictures.',
      'Set its status as you work on it and add internal notes.',
      'Click “Generate quotation”: the quotation starts with the same quantity, unit price, VAT and currency as the checkout. Check it, then Save. The finished quotation opens straight away, ready to print, export or invoice.',
      'Or click “Upload quotation file” to use a quotation you made elsewhere (PDF, Word, Excel or picture, up to 25 MB). It is saved on the Quotations page, linked to this inquiry.',
    ],
    tips: [
      'Older inquiries sent before prices were recorded fall back to the catalogue price; the line shows where its price came from.',
      'Uploaded quotation files are kept in this browser. Keep a copy, or upload again on another computer.',
    ],
    keywords: ['enquiry', 'enquiries', 'request', 'quote request', 'leads', 'customer message', 'logo files', 'print inquiry', 'export inquiry', 'pdf', 'word', 'checkout prices', 'vat', 'generate quotation', 'upload quotation'],
    open: { view: 'enquiries', label: 'Open Inquiries' },
  },
  {
    id: 'sales-chain',
    chapter: 'Sales',
    title: 'Quotation → invoice → order',
    summary: 'Sales follow one chain: a quotation becomes an invoice, and a paid invoice becomes an order.',
    steps: [
      'Quotations: fill the line items, discount, tax %, “Valid until” and notes/terms. “Save draft” or “Save as sent”. The saved quotation opens at once.',
      'To use your own quotation document, click “⤒ Upload quotation” (or “Upload file” inside the form). Line items are optional then; quotations with a file show 📎 in the list, and Open / Download in the quotation, its invoice and its order.',
      'Click any quotation in the list to see it, print it or export it as PDF, Word or CSV.',
      'When the customer accepts, click “Create invoice”.',
      'Invoices: “Mark paid” when the money arrives (“Mark unpaid” to undo).',
      'Click “Create order” to start production. Orders shows the open ones.',
    ],
    keywords: ['quotation', 'quote', 'invoice', 'order', 'paid', 'unpaid', 'discount', 'tax', 'line items', 'production', 'upload quotation', 'quotation file', 'attach'],
    open: { view: 'quotations', label: 'Open Quotations' },
  },
  {
    id: 'sales-backup',
    chapter: 'Sales',
    title: 'Backing up sales records',
    summary: 'Download a backup of quotations, invoices and orders, and restore it later or on another computer.',
    steps: [
      'Open any Sales screen.',
      'Click “Download a backup” and keep the file somewhere safe.',
      'To bring records back, click “Restore from a backup” and choose that file.',
    ],
    tips: ['Make a backup regularly, and before clearing your browser data.'],
    keywords: ['backup', 'restore', 'export', 'download', 'save records'],
    open: { view: 'invoices', label: 'Open Invoices' },
  },

  // ───────── Settings ─────────
  {
    id: 'settings',
    chapter: 'Settings',
    title: 'Settings',
    summary: 'Local preferences for this admin: the public site name, the default MOQ and the sampling note.',
    steps: ['Click “Settings” in the left menu.', 'Change the values and save.'],
    tips: ['These settings are kept in this browser only; they are not shared with other computers yet.'],
    keywords: ['settings', 'preferences', 'site name', 'default moq', 'sampling'],
    open: { view: 'settings', label: 'Open Settings' },
  },

  // ───────── Help & troubleshooting ─────────
  {
    id: 'help-not-showing',
    chapter: 'Help & troubleshooting',
    title: 'My change does not show on the website',
    summary: 'Most changes show straight away; the browser may still be showing an older copy.',
    steps: [
      'Check that you saved, and that the product is switched Live.',
      'Reload the website page (Ctrl + F5 on Windows, Cmd + Shift + R on Mac).',
      'Check the right place: shop cards use the short description; the Designer uses the full description and specs.',
      'For prices, check that “Show prices on the website” is on and the product’s “On site” is ticked.',
    ],
    keywords: ['not updating', 'not showing', 'cache', 'refresh', 'reload', 'old version', 'not visible'],
  },
  {
    id: 'help-missing-tab',
    chapter: 'Help & troubleshooting',
    title: 'A product is missing from a catalogue tab',
    summary: 'A product appears in a tab only when that category (or one under it) is its main or extra category.',
    steps: [
      'Open the product and check its ticked categories in the “Product categories” panel.',
      'Tick the missing category and save.',
      'Check the product is Live.',
    ],
    keywords: ['missing product', 'empty tab', 'not in catalogue', 'wrong category'],
    open: { view: 'products', label: 'Open All Products' },
  },
  {
    id: 'help-quote-on-request',
    chapter: 'Help & troubleshooting',
    title: 'A product shows “Quote on request”',
    summary: 'Prices are on, but this product has no published price.',
    steps: [
      'Go to Products › Pricing.',
      'Check the product has list prices, and that its “On site” box is ticked.',
    ],
    keywords: ['quote on request', 'no price', 'price missing'],
    open: { view: 'pricing', label: 'Open Pricing' },
  },
  {
    id: 'help-filter-empty',
    chapter: 'Help & troubleshooting',
    title: 'A shop filter finds nothing',
    summary: 'No live product has that value ticked yet.',
    steps: [
      'Open the products that should match and tick the value (Step 2 Filters for gender, material, sustainability and fit; Step 3 for GSM and decoration; Step 4 for a colour’s sleeve and style).',
      'Save. The filter finds them on the next visit.',
    ],
    tips: ['If nobody needs that value, remove it from the attribute so the filter list stays short.'],
    keywords: ['filter not working', 'no results', 'filter empty'],
    open: { view: 'attributes', label: 'Open Attributes' },
  },
  {
    id: 'glossary',
    chapter: 'Help & troubleshooting',
    title: 'Glossary',
    summary: 'Words used across the admin and the website.',
    steps: [
      'MOQ: minimum order quantity, the smallest number of pieces per order.',
      'GSM: grams per square metre, the fabric weight (180 GSM is standard, 220+ is heavy).',
      'VAT: value added tax, added on top of the price when switched on.',
      'Exchange rate: how many pounds (GBP) one US dollar (USD) buys; set it in Pricing › Currency exchange.',
      'Catalogue / category: a group of products, shown as a tab in the shop.',
      'Attribute: a list of options (for example Style or GSM) that products tick and customers choose.',
      'Variant / colour: one colour of a product, with its own pictures.',
      'Private label: your customer’s own neck or care label sewn into the garment.',
      'Live: visible to customers. Hidden: kept in the admin only.',
    ],
    keywords: ['meaning', 'definition', 'what is', 'terms', 'words'],
  },
];
