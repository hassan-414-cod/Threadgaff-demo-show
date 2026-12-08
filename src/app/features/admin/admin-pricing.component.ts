import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Product } from '../../core/models/catalog.models';
import { PricingService } from '../../core/services/pricing.service';
import { SHEET_INPUTS, SHEET_SLUGS, SHEET_SOURCE, sheetCostingsFor } from '../../core/data/pricing-sheet';
import {
  DEFAULT_PRICING_INPUTS,
  PricingInputs,
  ProductPricing,
  TierResult,
  activeCosting,
  calcCosting,
  chargeableFactor,
  customsTotal,
} from '../../core/utils/pricing-calc';
import { PRICING_UI_STYLES } from './pricing-ui.styles';
import { SiteSettingsService } from '../../core/services/site-settings.service';
import { DEFAULT_PUBLIC_PRICES, PublicPrices } from '../../core/utils/public-prices';

type NumKey = { [K in keyof PricingInputs]: PricingInputs[K] extends number ? K : never }[keyof PricingInputs];
type TextKey = { [K in keyof PricingInputs]: PricingInputs[K] extends string ? K : never }[keyof PricingInputs];

interface Field {
  key: NumKey;
  label: string;
  hint: string;
  /** Shown and typed as a percentage; stored as a fraction. */
  pct?: boolean;
  step?: number;
}

interface Row {
  product: Product;
  pricing: ProductPricing | null;
  costingName: string;
  results: TierResult[];
  inSheet: boolean;
}

/**
 * Admin → Products → Pricing. The shared settings every calculator uses (the workbook's
 * "UK Sea Inputs" tab) and an overview of every product's prices, with the Excel import.
 */
@Component({
  selector: 'tg-admin-pricing',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="head">
      <p class="kicker">Products / Pricing</p>
      <h1>Pricing calculator</h1>
      <p class="lede">
        UK sea-delivered prices in {{ form.currency }}. The shared settings below apply to every product;
        each product's own costs are in its editor under <b>Details &amp; Pricing</b>. Only admins can see
        these numbers; customers never receive costs or margins.
      </p>
    </div>

    @if (msg()) {
      <div class="note" [class.err]="msgErr()" role="status">{{ msg() }}</div>
    }

    @if (pricing.loading() && !loaded()) {
      <div class="empty">Loading…</div>
    } @else {
      <section class="pc-card site-card">
        <div class="pc-h">
          <div>
            <h2>Prices on the website</h2>
            <p>
              Customers only ever see the selling price (list price ex VAT) per quantity tier, the MOQ and VAT.
              Costs and margins are never published. Saving any calculator updates the website prices at once.
            </p>
          </div>
          <span class="state" [class.on]="pub().show">{{ pub().show ? 'Shown on the website' : 'Hidden from the website' }}</span>
        </div>
        <div class="switches">
          <label class="switch">
            <input type="checkbox" [checked]="pub().show" (change)="setShow($any($event.target).checked)" [disabled]="busy()" />
            <span>
              <b>Show prices on the website</b>
              <small>Product cards show "price / piece · MOQ", and the Custom Designer shows the unit price and total as the customer picks quantities. Off: everything says "Quote on request".</small>
            </span>
          </label>
          <label class="switch">
            <input type="checkbox" [checked]="pub().showVat" (change)="setShowVat($any($event.target).checked)" [disabled]="busy()" />
            <span>
              <b>Show VAT and total incl. VAT at checkout</b>
              <small>Adds "VAT {{ pct(form.vatRate) }}%" and "Total incl. VAT" under the subtotal. Off: totals are shown ex VAT only.</small>
            </span>
          </label>
        </div>
        <p class="hint">
          {{ shownCount() }} product(s) show a price. Untick "On site" in the table below to keep a product's price off the website.
          @if (pub().updatedAt) { Last published {{ when(pub().updatedAt) }}. }
        </p>
      </section>

      <section class="pc-card fx-card">
        <div class="pc-h">
          <div>
            <h2>Currency exchange (USD ⇄ GBP)</h2>
            <p>
              Convert any amount between US dollars and pounds sterling. The rate is saved with the shared settings and
              shows the {{ otherCode() }} value next to every price in the table below. Website prices are not changed.
            </p>
          </div>
          <div class="row">
            @if (dirty()) { <span class="unsaved">Unsaved changes</span> }
            <button type="button" class="btn btn-ghost" (click)="fetchRate()" [disabled]="fxBusy()">
              {{ fxBusy() ? 'Getting rate…' : "Get today's rate" }}
            </button>
            <button type="button" class="btn btn-main" (click)="saveInputs()" [disabled]="!dirty() || busy()">
              {{ busy() ? 'Saving…' : 'Save rate' }}
            </button>
          </div>
        </div>
        <div class="grid g4 fx-grid">
          <div>
            <label for="fx-rate">1 USD = GBP</label>
            <input id="fx-rate" type="number" step="0.0001" min="0" [ngModel]="form.gbpPerUsd" (ngModelChange)="setRate($event)" name="gbpPerUsd" />
            <p class="hint">1 GBP = {{ usdPerGbp() ? usdPerGbp().toFixed(4) : '—' }} USD{{ fxNote() ? ' · ' + fxNote() : '' }}</p>
          </div>
          <div>
            <label for="fx-amount">Amount</label>
            <input id="fx-amount" type="number" step="0.01" min="0" [ngModel]="fxAmount()" (ngModelChange)="fxAmount.set(+$event || 0)" name="fxAmount" />
          </div>
          <div>
            <label for="fx-dir">Convert</label>
            <div class="fx-dir">
              <select id="fx-dir" [ngModel]="fxFrom()" (ngModelChange)="fxFrom.set($event)" name="fxFrom">
                <option value="USD">$ USD → £ GBP</option>
                <option value="GBP">£ GBP → $ USD</option>
              </select>
              <button type="button" class="btn btn-ghost swap" (click)="swapFx()" title="Swap direction" aria-label="Swap direction">⇄</button>
            </div>
          </div>
          <div>
            <span class="lbl">Result</span>
            <div class="fx-out" aria-live="polite">
              {{ fmt(fxAmount(), fxFrom()) }} = <b>{{ fmt(fxResult(), fxFrom() === 'USD' ? 'GBP' : 'USD') }}</b>
            </div>
          </div>
        </div>
      </section>

      <section class="pc-card">
        <div class="pc-h">
          <div>
            <h2>Products</h2>
            <p>
              {{ withCalc() }} of {{ rows().length }} products have a calculator. List prices are ex VAT, per piece or set, for the active costing.
              @if (fxOn()) { Grey "≈" amounts are in {{ otherCode() }} at the exchange rate above. }
            </p>
          </div>
          <div class="row">
            <button type="button" class="btn btn-main" (click)="importSheet()" [disabled]="busy() || !importable().length">
              Import Excel sheet ({{ importable().length }} products)
            </button>
          </div>
        </div>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Costing used</th>
                <th class="num">MOQ</th>
                <th>List ex VAT by quantity</th>
                <th class="num">Incl VAT (MOQ)</th>
                <th class="num">Landed (MOQ)</th>
                <th>On site</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.product.id) {
                <tr>
                  <td><b>{{ r.product.name }}</b><div class="slug">{{ r.product.slug }}</div></td>
                  @if (r.pricing) {
                    <td>{{ r.costingName }}@if ((r.pricing.costings.length || 0) > 1) { <span class="muted"> (+{{ r.pricing.costings.length - 1 }} more)</span> }</td>
                    <td class="num">{{ r.results.length ? r.results[0].qty : '—' }}</td>
                    <td>
                      @for (t of r.results; track t.qty) {
                        <span class="tierp">&#64;{{ t.qty }} <b>{{ money(t.listEx) }}</b>@if (fxOn()) { <span class="fxv">≈ {{ other(t.listEx) }}</span> }</span>
                      }
                    </td>
                    <td class="num">{{ r.results[0] ? money(r.results[0].listIncl) : '—' }}@if (fxOn() && r.results[0]) { <div class="fxv">≈ {{ other(r.results[0].listIncl) }}</div> }</td>
                    <td class="num muted">{{ r.results[0] ? money(r.results[0].landed) : '—' }}</td>
                  } @else {
                    <td colspan="5" class="muted">No calculator yet{{ r.inSheet ? ' (in the Excel sheet)' : '' }}</td>
                  }
                  <td>
                    @if (r.pricing) {
                      <label class="onsite" [title]="pub().show ? '' : 'Prices are switched off for the whole website'">
                        <input type="checkbox" [checked]="!pub().hidden.includes(r.product.id)" (change)="setOnSite(r.product.id, $any($event.target).checked)" [disabled]="busy()" />
                        {{ !pub().hidden.includes(r.product.id) ? (pub().show ? 'Shown' : 'Ready') : 'Hidden' }}
                      </label>
                    } @else {
                      <span class="muted">Quote only</span>
                    }
                  </td>
                  <td class="num"><button type="button" class="btn btn-ghost" (click)="edit.emit(r.product)">Edit</button></td>
                </tr>
              } @empty {
                <tr><td colspan="8" class="muted">No products loaded.</td></tr>
              }
            </tbody>
          </table>
        </div>
        <p class="hint">
          Import fills every product the Excel sheet covers (matched by slug), including the two alternative costings.
          Products that already have a calculator are only replaced if you confirm.
        </p>
      </section>

      <section class="pc-card">
        <div class="pc-h">
          <div>
            <h2>Shared settings (UK Sea Inputs)</h2>
            <p>Change a value and every product's prices recalculate. Save to keep it.</p>
          </div>
          <div class="row">
            @if (dirty()) { <span class="unsaved">Unsaved changes</span> }
            <button type="button" class="btn btn-ghost" (click)="resetToSheet()">Reset to Excel values</button>
            <button type="button" class="btn btn-ghost" (click)="discard()" [disabled]="!dirty() || busy()">Discard</button>
            <button type="button" class="btn btn-main" (click)="saveInputs()" [disabled]="!dirty() || busy()">
              {{ busy() ? 'Saving…' : 'Save settings' }}
            </button>
          </div>
        </div>

        @for (g of groups; track g.title) {
          <div class="pc-sub">{{ g.title }}</div>
          <div class="grid g4">
            @for (f of g.fields; track f.key) {
              <div>
                <label [for]="'pi-' + f.key">{{ f.label }}{{ f.pct ? ' (%)' : '' }}</label>
                <input
                  [id]="'pi-' + f.key"
                  type="number"
                  [step]="f.step ?? 1"
                  min="0"
                  [ngModel]="f.pct ? pctOf(form[f.key]) : form[f.key]"
                  (ngModelChange)="setNum(f, $event)"
                  [name]="f.key"
                />
                <p class="hint">{{ f.hint }}</p>
              </div>
            }
          </div>
        }
        <p class="hint derived">
          Chargeable CBM factor: <b>{{ factor().toFixed(2) }}</b> · Import clearance total:
          <b>{{ money(customs()) }}</b> per shipment
        </p>

        <div class="pc-sub">Currency and status</div>
        <div class="grid g4">
          <div>
            <label for="pi-currency">Currency</label>
            <select id="pi-currency" [ngModel]="form.currency" (ngModelChange)="setText('currency', $event)" name="currency">
              <option value="USD">USD ($)</option>
              <option value="GBP">GBP (£)</option>
              <option value="EUR">EUR</option>
            </select>
            <p class="hint">Label only; amounts are not converted. Use Currency exchange above to see the other currency.</p>
          </div>
          @for (t of textFields; track t.key) {
            <div>
              <label [for]="'pi-' + t.key">{{ t.label }}</label>
              <input [id]="'pi-' + t.key" type="text" [ngModel]="form[t.key]" (ngModelChange)="setText(t.key, $event)" [name]="t.key" />
            </div>
          }
        </div>
        <label for="pi-notes" class="gap-top">Notes and exclusions</label>
        <textarea id="pi-notes" rows="3" [ngModel]="form.notes" (ngModelChange)="setText('notes', $event)" name="notes"></textarea>
      </section>
    }
  `,
  styles: [
    PRICING_UI_STYLES,
    `
      .head { margin-bottom: 4px; }
      .kicker { margin: 0; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #6b6f63; }
      .head h1 { margin: 4px 0 0; font-size: 1.5rem; }
      .lede { margin: 6px 0 12px; color: #6b6f63; max-width: 80ch; font-size: 0.88rem; }
      .slug { font-size: 0.72rem; color: #8a8e83; }
      .muted { color: #8a8e83; }
      .tierp { display: inline-block; margin-right: 12px; white-space: nowrap; }
      .unsaved { font-size: 0.74rem; color: #6d5313; font-weight: 700; }
      .derived { margin-top: 10px; }
      .gap-top { margin-top: 14px; }
      .state { font-size: 0.74rem; font-weight: 700; padding: 5px 10px; border-radius: 999px; background: #f1efe9; color: #6b6f63; }
      .state.on { background: #e3eedd; color: #2f6b2f; }
      .switches { display: grid; gap: 10px; }
      .switch { display: flex; gap: 10px; align-items: flex-start; text-transform: none; letter-spacing: 0; font-size: 0.86rem; font-weight: 400; color: #1c1f1b; cursor: pointer; }
      .switch input { margin-top: 3px; width: 16px; height: 16px; accent-color: #3d4b37; }
      .switch small { display: block; color: #6b6f63; font-size: 0.76rem; margin-top: 2px; }
      .onsite { display: inline-flex; gap: 6px; align-items: center; text-transform: none; letter-spacing: 0; font-size: 0.8rem; font-weight: 600; margin: 0; cursor: pointer; }
      .onsite input { accent-color: #3d4b37; }
      .fxv { color: #8a8e83; font-size: 0.74rem; font-weight: 400; margin-left: 4px; }
      td .fxv { margin-left: 0; }
      .fx-grid { align-items: start; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.35fr) minmax(0, 1.2fr); }
      @media (max-width: 760px) { .fx-grid { grid-template-columns: 1fr 1fr; } }
      .fx-dir { display: flex; gap: 6px; }
      .fx-dir select { flex: 1; min-width: 0; }
      .swap { padding: 0 12px; font-size: 1rem; }
      .lbl { display: block; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #6b6f63; margin-bottom: 6px; }
      .fx-out { font-size: 1.05rem; padding: 9px 0; }
      .fx-out b { font-size: 1.25rem; color: #2f3a2b; }
    `,
  ],
})
export class AdminPricingComponent implements OnInit {
  readonly pricing = inject(PricingService);
  private readonly site = inject(SiteSettingsService);

  readonly products = input<Product[]>([]);
  readonly edit = output<Product>();

  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly msg = signal('');
  readonly msgErr = signal(false);
  private readonly rev = signal(0);
  form: PricingInputs = { ...DEFAULT_PRICING_INPUTS };
  private savedJson = JSON.stringify(DEFAULT_PRICING_INPUTS);

  readonly groups: { title: string; fields: Field[] }[] = [
    {
      title: 'Margin and tax',
      fields: [
        { key: 'targetMargin', label: 'Target gross margin', hint: 'Gross profit ÷ sales ex VAT, after the permitted discount.', pct: true, step: 0.5 },
        { key: 'discountAllowance', label: 'Maximum discount', hint: 'List price leaves room for this discount.', pct: true, step: 0.5 },
        { key: 'vatRate', label: 'Sales VAT rate', hint: 'UK VAT-registered sale of adult clothing.', pct: true, step: 0.5 },
        { key: 'dutyRate', label: 'Customs duty rate', hint: 'DCTS preference assumed. Confirm commodity codes.', pct: true, step: 0.5 },
      ],
    },
    {
      title: 'Shared shipment',
      fields: [
        { key: 'shipmentUnits', label: 'Units in shipment', hint: 'Mixed LCL consignment; sets count as one unit.' },
        { key: 'shipmentCbm', label: 'Packed CBM', hint: 'Replace with actual carton dimensions.', step: 0.1 },
        { key: 'shipmentKg', label: 'Gross kg', hint: 'Replace with the actual packing list.', step: 1 },
        { key: 'irrecoverableVatPerUnit', label: 'Irrecoverable import VAT / unit', hint: '0 if the importer recovers import VAT.', step: 0.01 },
      ],
    },
    {
      title: 'Ocean freight',
      fields: [
        { key: 'oceanRatePerCbm', label: 'Ocean rate / chargeable CBM', hint: 'Budget allowance, not a firm quote.' },
        { key: 'oceanMinCbm', label: 'Minimum chargeable CBM', hint: 'Confirm consolidator terms.', step: 0.5 },
        { key: 'weightLimitKgPerCbm', label: 'Weight limit kg / CBM', hint: 'Weight-or-measure rule.' },
        { key: 'originPerShipment', label: 'Pakistan inland + export / shipment', hint: 'Lahore–Karachi, export clearance, CFS, documents.' },
      ],
    },
    {
      title: 'UK side',
      fields: [
        { key: 'ukCfsPerCbm', label: 'UK CFS + handling / chargeable CBM', hint: 'Excludes release documents.' },
        { key: 'ukDocsPerShipment', label: 'UK release documents / shipment', hint: 'Planning allowance.' },
        { key: 'ukClearancePerShipment', label: 'UK import clearance / shipment', hint: 'One entry, up to 5 tariff lines.' },
        { key: 'ukRoadPerShipment', label: 'UK road delivery / shipment', hint: 'One mainland England commercial address.' },
        { key: 'extraTariffLines', label: 'Additional tariff lines', hint: 'Mixed assortment.' },
        { key: 'perTariffLine', label: 'Cost per additional tariff line', hint: 'Confirm broker tariff.' },
      ],
    },
    {
      title: 'Insurance and contingency',
      fields: [
        { key: 'insuranceRate', label: 'Insurance rate on factory value', hint: 'Provisional premium basis.', pct: true, step: 0.05 },
        { key: 'insuranceMinPerShipment', label: 'Insurance minimum / shipment', hint: 'Spread across the shipment units.' },
        { key: 'contingencyRate', label: 'Logistics contingency', hint: 'Added to all logistics costs above.', pct: true, step: 0.5 },
      ],
    },
  ];

  readonly textFields: { key: TextKey; label: string }[] = [
    { key: 'deliveryPlace', label: 'Delivery place' },
    { key: 'importerStatus', label: 'Importer / VAT status' },
    { key: 'shipmentStatus', label: 'Shipment quantities / dimensions' },
  ];

  readonly dirty = computed(() => {
    this.rev();
    return JSON.stringify(this.form) !== this.savedJson;
  });
  readonly factor = computed(() => {
    this.rev();
    return chargeableFactor(this.form);
  });
  readonly customs = computed(() => {
    this.rev();
    return customsTotal(this.form);
  });

  readonly rows = computed<Row[]>(() => {
    this.rev();
    const book = this.pricing.book();
    return this.products()
      .filter((p) => !!p.id)
      .map((product) => {
        const pricing = book?.products.find((x) => x.productId === product.id) || null;
        const c = activeCosting(pricing);
        return {
          product,
          pricing,
          costingName: c?.name || '',
          results: c ? calcCosting(c, this.form) : [],
          inSheet: SHEET_SLUGS.includes(product.slug),
        };
      })
      .sort((a, b) => Number(!!b.pricing) - Number(!!a.pricing) || a.product.name.localeCompare(b.product.name));
  });
  readonly withCalc = computed(() => this.rows().filter((r) => !!r.pricing).length);
  /** What the website shows (switches + published prices). */
  readonly pub = signal<PublicPrices>(DEFAULT_PUBLIC_PRICES);
  readonly shownCount = computed(() => (this.pub().show ? this.pub().items.length : 0));
  readonly importable = computed(() => this.rows().filter((r) => r.inSheet));

  /** Currency converter (USD ⇄ GBP). The rate lives in the shared settings (form.gbpPerUsd). */
  readonly fxAmount = signal(100);
  readonly fxFrom = signal<'USD' | 'GBP'>('USD');
  readonly fxBusy = signal(false);
  readonly fxNote = signal('');
  private readonly rate = computed(() => {
    this.rev();
    const r = Number(this.form.gbpPerUsd);
    return Number.isFinite(r) && r > 0 ? r : 0;
  });
  readonly usdPerGbp = computed(() => (this.rate() ? 1 / this.rate() : 0));
  readonly fxResult = computed(() => {
    const r = this.rate();
    if (!r) return 0;
    return this.fxFrom() === 'USD' ? this.fxAmount() * r : this.fxAmount() / r;
  });
  /** The currency the table's "≈" amounts are shown in (the other one of USD / GBP). */
  readonly otherCode = computed(() => {
    this.rev();
    return this.form.currency === 'GBP' ? 'USD' : 'GBP';
  });
  readonly fxOn = computed(() => {
    this.rev();
    return !!this.rate() && (this.form.currency === 'USD' || this.form.currency === 'GBP');
  });

  async ngOnInit() {
    try {
      this.site.current().then((s) => this.pub.set(s.publicPrices)).catch(() => undefined);
      const book = await this.pricing.load();
      this.setForm(book.inputs, true);
      if (!book.updatedAt) {
        this.setForm(SHEET_INPUTS, false);
        this.flash('No shared settings saved yet: the Excel values are filled in below. Press Save settings to keep them.');
      }
    } catch {
      this.flash('Could not load the pricing calculator. Check that you are signed in.', true);
    } finally {
      this.loaded.set(true);
    }
  }

  private setForm(i: PricingInputs, asSaved: boolean) {
    this.form = { ...i };
    if (asSaved) this.savedJson = JSON.stringify(this.form);
    this.rev.update((n) => n + 1);
  }

  setNum(f: Field, v: unknown) {
    const n = v === null || v === '' ? 0 : Number(v);
    (this.form[f.key] as number) = Number.isFinite(n) ? (f.pct ? n / 100 : n) : 0;
    this.rev.update((x) => x + 1);
  }

  setText(k: TextKey, v: string) {
    (this.form[k] as string) = v ?? '';
    this.rev.update((x) => x + 1);
  }

  setRate(v: unknown) {
    const n = Number(v);
    this.form.gbpPerUsd = Number.isFinite(n) && n > 0 ? n : 0;
    this.fxNote.set('');
    this.rev.update((x) => x + 1);
  }

  swapFx() {
    const result = Math.round(this.fxResult() * 100) / 100;
    this.fxFrom.set(this.fxFrom() === 'USD' ? 'GBP' : 'USD');
    if (result > 0) this.fxAmount.set(result);
  }

  /**
   * Fills in today's reference rate: the European Central Bank rate via the free Frankfurter
   * service, else the free ExchangeRate-API feed. Nothing is saved until the admin presses Save.
   */
  async fetchRate() {
    this.fxBusy.set(true);
    try {
      const sources: { url: string; read: (d: any) => { rate: number; date: string } }[] = [
        { url: 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=GBP', read: (d) => ({ rate: Number(d?.rates?.GBP), date: `ECB rate of ${d?.date || 'today'}` }) },
        { url: 'https://open.er-api.com/v6/latest/USD', read: (d) => ({ rate: Number(d?.rates?.GBP), date: `market rate of ${String(d?.time_last_update_utc || 'today').slice(5, 16)}` }) },
      ];
      let got: { rate: number; date: string } | null = null;
      for (const s of sources) {
        try {
          const res = await fetch(s.url);
          if (!res.ok) continue;
          const v = s.read(await res.json());
          if (Number.isFinite(v.rate) && v.rate > 0) {
            got = v;
            break;
          }
        } catch {
          /* try the next source */
        }
      }
      if (!got) throw new Error('no rate');
      this.setRate(Math.round(got.rate * 10000) / 10000);
      this.fxNote.set(`${got.date}, not saved yet`);
      this.flash('Today\'s rate is filled in. Press Save rate to keep it.');
    } catch {
      this.flash('Could not get today\'s rate. Type it in by hand instead.', true);
    } finally {
      this.fxBusy.set(false);
    }
  }

  /** Amount in the book's currency → the other currency, formatted. */
  other(n: number): string {
    const r = this.rate();
    const v = this.form.currency === 'GBP' ? n / r : n * r;
    return this.fmt(v, this.otherCode());
  }

  fmt(n: number, code: string): string {
    const v = Number.isFinite(n) ? n : 0;
    return (code === 'USD' ? '$' : code === 'GBP' ? '£' : code + ' ') +
      v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  pctOf(f: number): number {
    return Math.round(f * 100000) / 1000;
  }

  resetToSheet() {
    if (!confirm('Put back the Excel sheet values in every shared setting? (Nothing is saved until you press Save settings.)')) return;
    // The exchange rate is not part of the Excel sheet: keep the one in use.
    this.setForm({ ...SHEET_INPUTS, gbpPerUsd: this.form.gbpPerUsd }, false);
  }

  discard() {
    this.setForm(JSON.parse(this.savedJson) as PricingInputs, true);
    this.msg.set('');
  }

  async saveInputs() {
    this.busy.set(true);
    try {
      const book = await this.pricing.saveInputs({ ...this.form });
      this.setForm(book.inputs, true);
      this.pub.set(this.site.settings().publicPrices);
      this.flash('Shared settings saved. Every product now uses them, and the website prices were updated.');
    } catch {
      this.flash('Saving failed; try again.', true);
    } finally {
      this.busy.set(false);
    }
  }

  async importSheet() {
    const rows = this.importable();
    const existing = rows.filter((r) => !!r.pricing);
    let targets = rows;
    if (existing.length) {
      const replace = confirm(
        `${existing.length} of these ${rows.length} products already have a calculator.\n\n` +
          `OK = replace them with the Excel values too.\nCancel = only fill the ${rows.length - existing.length} without one.`,
      );
      if (!replace) targets = rows.filter((r) => !r.pricing);
    } else if (!confirm(`Fill the pricing calculator of ${rows.length} products from the Excel sheet?`)) {
      return;
    }
    if (!targets.length) {
      this.flash('Nothing to import: every product in the sheet already has a calculator.');
      return;
    }
    const entries: ProductPricing[] = targets.map((r) => ({
      productId: r.product.id,
      slug: r.product.slug,
      productName: r.product.name,
      costings: sheetCostingsFor(r.product.slug),
      updatedAt: '',
      source: SHEET_SOURCE,
    }));
    this.busy.set(true);
    try {
      await this.pricing.saveProducts(entries);
      this.pub.set(this.site.settings().publicPrices);
      this.rev.update((n) => n + 1);
      const missing = SHEET_SLUGS.filter((s) => !this.products().some((p) => p.slug === s));
      this.flash(
        `Imported ${entries.length} products from the Excel sheet.` +
          (missing.length ? ` Not found on the site: ${missing.join(', ')}.` : ''),
      );
    } catch {
      this.flash('Import failed; nothing was changed. Try again.', true);
    } finally {
      this.busy.set(false);
    }
  }

  async setShow(on: boolean) {
    await this.publish({ show: on }, on ? 'Prices are now shown on the website.' : 'Prices are now hidden: the website says "Quote on request".');
  }

  async setShowVat(on: boolean) {
    await this.publish({ showVat: on }, on ? 'Checkout now shows VAT and the total incl. VAT.' : 'Checkout now shows totals ex VAT only.');
  }

  async setOnSite(productId: string, on: boolean) {
    const hidden = this.pub().hidden.filter((id) => id !== productId);
    if (!on) hidden.push(productId);
    const name = this.products().find((p) => p.id === productId)?.name || 'Product';
    await this.publish({ hidden }, on ? `${name}: price shown on the website.` : `${name}: price kept off the website.`);
  }

  private async publish(patch: Partial<Pick<PublicPrices, 'show' | 'showVat' | 'hidden'>>, done: string) {
    this.busy.set(true);
    try {
      this.pub.set(await this.pricing.setPublic(patch));
      this.flash(done);
    } catch {
      this.flash('Could not update the website prices; try again.', true);
      this.pub.set((await this.site.current().catch(() => null))?.publicPrices ?? this.pub());
    } finally {
      this.busy.set(false);
    }
  }

  pct(f: number): number {
    return Math.round((Number(f) || 0) * 1000) / 10;
  }

  when(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  }

  money(n: number): string {
    const c = this.form.currency;
    return (c === 'USD' ? '$' : c === 'GBP' ? '£' : c + ' ') + (Number.isFinite(n) ? n : 0).toFixed(2);
  }

  private flash(text: string, err = false) {
    this.msg.set(text);
    this.msgErr.set(err);
  }
}
