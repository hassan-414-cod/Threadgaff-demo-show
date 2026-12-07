import { Component, OnChanges, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PricingService } from '../../core/services/pricing.service';
import { SHEET_SLUGS, SHEET_SOURCE, sheetCostingsFor } from '../../core/data/pricing-sheet';
import {
  Costing,
  DEFAULT_PRICING_INPUTS,
  PricingInputs,
  ProductPricing,
  TierResult,
  blankCosting,
  calcCosting,
  cloneCosting,
  newId,
  sortedTiers,
  variableCost,
} from '../../core/utils/pricing-calc';
import { PRICING_UI_STYLES } from './pricing-ui.styles';

/**
 * One product's pricing calculator (Admin → product → Details & Pricing).
 * Every number is editable; it saves on its own (not with the product's Save button), to the
 * admin-only pricing book, so costs and margins are never served to customers.
 */
@Component({
  selector: 'tg-admin-pricing-calculator',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="pc-card" id="cardPricingCalc">
      <div class="pc-h">
        <div>
          <h2>Pricing calculator <span class="cur">({{ inputs().currency }}, UK sea delivered)</span></h2>
          <p>
            Factory costs → shipping to the UK → landed cost → minimum and list price per quantity.
            Only admins can see this. Shared settings (margin, VAT, freight rates) are on
            <button type="button" class="link" (click)="openSettings.emit()">Products → Pricing</button>.
          </p>
        </div>
        @if (draft()) {
          <div class="row">
            @if (dirty()) { <span class="unsaved">Unsaved changes</span> }
            <button type="button" class="btn btn-ghost" (click)="discard()" [disabled]="!dirty() || busy()">Discard</button>
            <button type="button" class="btn btn-main" (click)="save()" [disabled]="!dirty() || busy()">
              {{ busy() ? 'Saving…' : 'Save calculator' }}
            </button>
          </div>
        }
      </div>

      @if (msg()) {
        <div class="note" [class.err]="msgErr()" role="status">{{ msg() }}</div>
      }

      @if (!productId()) {
        <div class="empty">Save the product first, then its pricing calculator appears here.</div>
      } @else if (loading()) {
        <div class="empty">Loading the calculator…</div>
      } @else if (!draft()) {
        <div class="empty">
          This product has no pricing calculator yet.
          <div class="row">
            @if (inSheet()) {
              <button type="button" class="btn btn-main" (click)="fillFromSheet()">Fill from Excel sheet</button>
            }
            <button type="button" class="btn btn-ghost" (click)="startBlank()">Start blank</button>
          </div>
          @if (!inSheet()) {
            <p class="hint">The Excel sheet has no row for the slug "{{ slug() }}".</p>
          }
        </div>
      } @else {
        @let d = draft()!;
        @if (d.source) { <p class="hint src">Source: {{ d.source }}</p> }

        <div class="pc-sub">Costings</div>
        <div class="row">
          @for (c of d.costings; track c.id) {
            <button type="button" class="chip" [class.on]="c.id === selectedId()" (click)="selectedId.set(c.id)">
              {{ c.name || 'Untitled' }}
              @if (c.active) { <span class="tag">Used for prices</span> }
            </button>
          }
          <button type="button" class="btn btn-ghost" (click)="addCosting()">+ Add costing</button>
        </div>
        <p class="hint">A product can hold more than one way of making it (e.g. an alternative fabric). The one marked "Used for prices" sets the product's prices.</p>

        @if (selected(); as c) {
          <div class="pc-sub">Costing details</div>
          <div class="grid g3">
            <div>
              <label for="pc-name">Costing name</label>
              <input id="pc-name" type="text" [(ngModel)]="c.name" (ngModelChange)="touch()" name="pcName" />
            </div>
            <div>
              <label for="pc-unit">Priced per</label>
              <select id="pc-unit" [(ngModel)]="c.unit" (ngModelChange)="touch()" name="pcUnit">
                <option value="piece">Piece</option>
                <option value="set">Set (counts as one unit)</option>
              </select>
            </div>
            <div class="row end">
              @if (!c.active) {
                <button type="button" class="btn btn-ghost" (click)="makeActive(c)">Use for prices</button>
              }
              <button type="button" class="btn btn-ghost" (click)="duplicate(c)">Duplicate</button>
              <button type="button" class="btn btn-danger" (click)="removeCosting(c)" [disabled]="d.costings.length < 2">Delete costing</button>
            </div>
          </div>

          <div class="pc-sub">Factory cost per {{ c.unit }} ({{ inputs().currency }})</div>
          <table class="lines">
            <thead><tr><th>Cost line</th><th class="num">Amount</th><th></th></tr></thead>
            <tbody>
              @for (l of c.costLines; track l.id) {
                <tr>
                  <td><input type="text" [(ngModel)]="l.label" (ngModelChange)="touch()" [name]="'ll' + l.id" placeholder="e.g. Fabric" /></td>
                  <td class="num amt"><input type="number" step="0.01" min="0" [(ngModel)]="l.amount" (ngModelChange)="touch()" [name]="'la' + l.id" /></td>
                  <td class="num"><button type="button" class="btn btn-x" (click)="removeLine(c, l.id)" aria-label="Delete cost line">✕</button></td>
                </tr>
              }
              <tr class="key"><td>Variable cost (sum)</td><td class="num">{{ money(variable(c)) }}</td><td></td></tr>
            </tbody>
          </table>
          <button type="button" class="btn btn-ghost add" (click)="addLine(c)">+ Add cost line</button>

          <div class="grid g3 gap-top">
            <div>
              <label for="pc-setup">Setup per colour</label>
              <input id="pc-setup" type="number" step="1" min="0" [(ngModel)]="c.setupPerColour" (ngModelChange)="touch()" name="pcSetup" />
              <p class="hint">One-off cost per colour, spread over the order quantity.</p>
            </div>
            <div>
              <label for="pc-kg">Gross kg per {{ c.unit }}</label>
              <input id="pc-kg" type="number" step="0.01" min="0" [(ngModel)]="c.grossKgPerUnit" (ngModelChange)="touch()" name="pcKg" />
              <p class="hint">Packed weight, for the shipment weight check.</p>
            </div>
            <div>
              <label for="pc-cbm">Packed CBM per {{ c.unit }}</label>
              <input id="pc-cbm" type="number" step="0.0005" min="0" [(ngModel)]="c.cbmPerUnit" (ngModelChange)="touch()" name="pcCbm" />
              <p class="hint">Carton volume share (m³). Drives ocean and UK handling cost.</p>
            </div>
          </div>

          <div class="pc-sub">Quantity tiers (per style, per colour)</div>
          <div class="row">
            @for (t of c.tiers; track $index) {
              <span class="tier">
                <input type="number" min="1" step="1" [ngModel]="t" (ngModelChange)="setTier(c, $index, $event)" [name]="'tier' + $index" aria-label="Quantity" />
                <button type="button" class="btn btn-x" (click)="removeTier(c, $index)" [disabled]="c.tiers.length < 2" aria-label="Delete tier">✕</button>
              </span>
            }
            <button type="button" class="btn btn-ghost" (click)="addTier(c)">+ Add tier</button>
          </div>
          <p class="hint">The smallest tier is the minimum order per colour. Each tier gets its own price.</p>

          <div class="grid g2 gap-top">
            <div>
              <label for="pc-margin">Target margin for this product (%)</label>
              <input id="pc-margin" type="number" step="0.5" min="0" max="95" [ngModel]="pct(c.marginOverride)" (ngModelChange)="c.marginOverride = fromPct($event); touch()" name="pcMargin" [placeholder]="'Shared: ' + pct(inputs().targetMargin) + '%'" />
              <p class="hint">Leave blank to use the shared setting.</p>
            </div>
            <div>
              <label for="pc-disc">Discount allowance for this product (%)</label>
              <input id="pc-disc" type="number" step="0.5" min="0" max="95" [ngModel]="pct(c.discountOverride)" (ngModelChange)="c.discountOverride = fromPct($event); touch()" name="pcDisc" [placeholder]="'Shared: ' + pct(inputs().discountAllowance) + '%'" />
              <p class="hint">Leave blank to use the shared setting.</p>
            </div>
          </div>

          <label for="pc-notes" class="gap-top">Assumptions / confirmations needed</label>
          <textarea id="pc-notes" rows="3" [(ngModel)]="c.notes" (ngModelChange)="touch()" name="pcNotes"></textarea>

          <div class="pc-sub">Result per {{ c.unit }} ({{ inputs().currency }})</div>
          @let rs = results();
          @if (!rs.length) {
            <p class="hint">Add a quantity tier to see prices.</p>
          } @else {
            <div class="scroll">
              <table class="res">
                <thead>
                  <tr>
                    <th></th>
                    @for (r of rs; track r.qty) { <th class="num">&#64; {{ r.qty }}</th> }
                  </tr>
                </thead>
                <tbody>
                  <tr><td>Factory cost</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.factory) }}</td> }</tr>
                  <tr class="sub"><td>of which setup share</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.setupShare) }}</td> }</tr>
                  <tr>
                    <td><button type="button" class="link" (click)="showLogistics.set(!showLogistics())">{{ showLogistics() ? '▾' : '▸' }} Shipping &amp; UK costs</button></td>
                    @for (r of rs; track r.qty) { <td class="num">{{ money(r.logistics) }}</td> }
                  </tr>
                  @if (showLogistics()) {
                    <tr class="sub"><td>Ocean freight</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.ocean) }}</td> }</tr>
                    <tr class="sub"><td>Pakistan inland + export</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.origin) }}</td> }</tr>
                    <tr class="sub"><td>UK CFS + handling</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.cfs) }}</td> }</tr>
                    <tr class="sub"><td>UK release documents</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.docs) }}</td> }</tr>
                    <tr class="sub"><td>UK customs clearance</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.customs) }}</td> }</tr>
                    <tr class="sub"><td>UK road delivery</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.road) }}</td> }</tr>
                    <tr class="sub"><td>Insurance</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.insurance) }}</td> }</tr>
                    <tr class="sub"><td>Contingency</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.contingency) }}</td> }</tr>
                  }
                  <tr><td>Duty</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.duty) }}</td> }</tr>
                  <tr><td>Irrecoverable import VAT</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.irrecoverableVat) }}</td> }</tr>
                  <tr class="key"><td>Landed cost</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.landed) }}</td> }</tr>
                  <tr><td>Minimum price ex VAT</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.minNet) }}</td> }</tr>
                  <tr class="key big"><td>List price ex VAT</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.listEx) }}</td> }</tr>
                  <tr><td>VAT ({{ pct(inputs().vatRate) }}%)</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.vat) }}</td> }</tr>
                  <tr class="key"><td>List price incl VAT</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.listIncl) }}</td> }</tr>
                  <tr><td>Net after max discount ({{ pct(rs[0].discount) }}%)</td>@for (r of rs; track r.qty) { <td class="num">{{ money(r.netAfterDiscount) }}</td> }</tr>
                  <tr>
                    <td>Margin after discount (target {{ pct(rs[0].margin) }}%)</td>
                    @for (r of rs; track r.qty) {
                      <td class="num" [class.ok]="r.gmAfterDiscount >= r.margin - 0.0005" [class.bad]="r.gmAfterDiscount < r.margin - 0.0005">
                        {{ (r.gmAfterDiscount * 100).toFixed(1) }}%
                      </td>
                    }
                  </tr>
                </tbody>
              </table>
            </div>
          }
        }

        <div class="foot row">
          @if (inSheet()) {
            <button type="button" class="btn btn-ghost" (click)="fillFromSheet()">Reset from Excel sheet</button>
          }
          <span class="spacer"></span>
          @if (saved()) {
            <button type="button" class="btn btn-danger" (click)="deleteCalculator()" [disabled]="busy()">Delete calculator</button>
          } @else {
            <button type="button" class="btn btn-ghost" (click)="cancelNew()">Cancel</button>
          }
        </div>
      }
    </section>
  `,
  styles: [
    PRICING_UI_STYLES,
    `
      .cur { font-weight: 500; color: #6b6f63; font-size: 0.85rem; }
      .link { background: none; border: 0; padding: 0; color: #3d4b37; font: inherit; font-weight: 700; cursor: pointer; text-decoration: underline; }
      .unsaved { font-size: 0.74rem; color: #6d5313; font-weight: 700; }
      .src { margin: -6px 0 6px; }
      .end { justify-content: flex-end; align-self: end; }
      .gap-top { margin-top: 14px; }
      .lines input { margin: 0; }
      .lines td.amt { width: 140px; }
      .lines td.amt input { text-align: right; }
      .add { margin-top: 8px; }
      .tier { display: inline-flex; align-items: center; gap: 4px; }
      .tier input { width: 90px; }
      .res tr.big td { font-size: 0.95rem; color: #2f3b2a; }
      .res td.num { min-width: 90px; }
      .foot { margin-top: 18px; padding-top: 14px; border-top: 1px solid #efece4; }
      .spacer { flex: 1; }
    `,
  ],
})
export class AdminPricingCalculatorComponent implements OnChanges {
  private readonly pricing = inject(PricingService);

  readonly productId = input<string | null>(null);
  readonly slug = input('');
  readonly productName = input('');
  readonly openSettings = output<void>();

  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly msg = signal('');
  readonly msgErr = signal(false);
  readonly draft = signal<ProductPricing | null>(null);
  readonly selectedId = signal('');
  readonly showLogistics = signal(false);
  /** Bumped on every edit so computed values recalculate (the draft is edited in place). */
  private readonly rev = signal(0);
  private savedJson = '';

  readonly inputs = computed<PricingInputs>(() => this.pricing.book()?.inputs || DEFAULT_PRICING_INPUTS);
  readonly inSheet = computed(() => SHEET_SLUGS.includes(this.slug()));
  readonly saved = computed(() => {
    const id = this.productId();
    return !!id && !!this.pricing.book()?.products.some((p) => p.productId === id);
  });
  readonly selected = computed(() => {
    this.rev();
    const d = this.draft();
    return d?.costings.find((c) => c.id === this.selectedId()) || d?.costings[0] || null;
  });
  readonly results = computed<TierResult[]>(() => {
    this.rev();
    const c = this.selected();
    return c ? calcCosting(c, this.inputs()) : [];
  });
  readonly dirty = computed(() => {
    this.rev();
    const d = this.draft();
    return !!d && JSON.stringify(d) !== this.savedJson;
  });

  private loadedFor: string | null = null;

  ngOnChanges() {
    const id = this.productId();
    if (!id || id === this.loadedFor) return;
    this.loadedFor = id;
    void this.load(id);
  }

  private async load(id: string) {
    this.loading.set(true);
    this.msg.set('');
    try {
      await this.pricing.load();
      this.setDraft(this.pricing.forProduct(id), true);
    } catch {
      this.flash('Could not load the pricing calculator. Check that you are signed in.', true);
    } finally {
      this.loading.set(false);
    }
  }

  private setDraft(p: ProductPricing | null, asSaved: boolean) {
    const copy = p ? (JSON.parse(JSON.stringify(p)) as ProductPricing) : null;
    if (asSaved) this.savedJson = copy ? JSON.stringify(copy) : '';
    this.draft.set(copy);
    this.selectedId.set(copy?.costings.find((c) => c.active)?.id || copy?.costings[0]?.id || '');
    this.touch();
  }

  touch() {
    this.rev.update((n) => n + 1);
  }

  fillFromSheet() {
    const costings = sheetCostingsFor(this.slug());
    if (!costings.length) return;
    if (this.draft() && !confirm('Replace the costings below with the Excel sheet values? Unsaved edits are lost.')) return;
    this.setDraft(
      {
        productId: this.productId()!,
        slug: this.slug(),
        productName: this.productName(),
        costings,
        updatedAt: '',
        source: SHEET_SOURCE,
      },
      false,
    );
    this.flash('Filled from the Excel sheet. Review the numbers, then press Save calculator.');
  }

  startBlank() {
    this.setDraft(
      { productId: this.productId()!, slug: this.slug(), productName: this.productName(), costings: [blankCosting()], updatedAt: '', source: '' },
      false,
    );
  }

  cancelNew() {
    this.setDraft(null, false);
    this.msg.set('');
  }

  discard() {
    const saved = this.savedJson ? (JSON.parse(this.savedJson) as ProductPricing) : null;
    this.setDraft(saved, true);
    this.msg.set('');
  }

  async save() {
    const d = this.draft();
    if (!d) return;
    for (const c of d.costings) c.tiers = sortedTiers(c.tiers);
    if (d.costings.some((c) => !c.tiers.length)) {
      this.flash('Every costing needs at least one quantity tier.', true);
      return;
    }
    d.slug = this.slug() || d.slug;
    d.productName = this.productName() || d.productName;
    this.busy.set(true);
    try {
      await this.pricing.saveProduct(d);
      this.setDraft(this.pricing.forProduct(d.productId), true);
      this.flash('Pricing calculator saved.');
    } catch {
      this.flash('Saving failed. Nothing was changed on the server; try again.', true);
    } finally {
      this.busy.set(false);
    }
  }

  async deleteCalculator() {
    const id = this.productId();
    if (!id || !confirm('Delete this product\'s pricing calculator? Its costings are removed for good.')) return;
    this.busy.set(true);
    try {
      await this.pricing.removeProduct(id);
      this.setDraft(null, true);
      this.flash('Pricing calculator deleted.');
    } catch {
      this.flash('Deleting failed; try again.', true);
    } finally {
      this.busy.set(false);
    }
  }

  addCosting() {
    const d = this.draft();
    if (!d) return;
    const c = blankCosting('New costing');
    c.active = false;
    d.costings.push(c);
    this.selectedId.set(c.id);
    this.touch();
  }

  duplicate(c: Costing) {
    const d = this.draft();
    if (!d) return;
    const copy = cloneCosting(c);
    copy.id = newId('c');
    copy.name = c.name + ' (copy)';
    copy.active = false;
    copy.costLines.forEach((l) => (l.id = newId('l')));
    d.costings.push(copy);
    this.selectedId.set(copy.id);
    this.touch();
  }

  removeCosting(c: Costing) {
    const d = this.draft();
    if (!d || d.costings.length < 2 || !confirm(`Delete the costing "${c.name}"?`)) return;
    d.costings = d.costings.filter((x) => x.id !== c.id);
    if (!d.costings.some((x) => x.active)) d.costings[0].active = true;
    this.selectedId.set(d.costings[0].id);
    this.touch();
  }

  makeActive(c: Costing) {
    this.draft()?.costings.forEach((x) => (x.active = x.id === c.id));
    this.touch();
  }

  addLine(c: Costing) {
    c.costLines.push({ id: newId('l'), label: '', amount: 0 });
    this.touch();
  }

  removeLine(c: Costing, id: string) {
    c.costLines = c.costLines.filter((l) => l.id !== id);
    this.touch();
  }

  addTier(c: Costing) {
    const last = c.tiers.length ? Math.max(...c.tiers) : 200;
    c.tiers.push(last + 50);
    this.touch();
  }

  setTier(c: Costing, i: number, v: unknown) {
    c.tiers[i] = Math.max(0, Math.round(Number(v) || 0));
    this.touch();
  }

  removeTier(c: Costing, i: number) {
    if (c.tiers.length < 2) return;
    c.tiers.splice(i, 1);
    this.touch();
  }

  variable(c: Costing): number {
    return variableCost(c);
  }

  money(n: number): string {
    const sym = this.inputs().currency === 'USD' ? '$' : this.inputs().currency === 'GBP' ? '£' : this.inputs().currency + ' ';
    return sym + (Number.isFinite(n) ? n : 0).toFixed(2);
  }

  pct(f: number | null): string | null {
    if (f === null || f === undefined || !Number.isFinite(f)) return null;
    return String(Math.round(f * 10000) / 100);
  }

  fromPct(v: unknown): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n / 100 : null;
  }

  private flash(text: string, err = false) {
    this.msg.set(text);
    this.msgErr.set(err);
  }
}
