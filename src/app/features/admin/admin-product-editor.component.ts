import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  CatalogService,
  AttributeDefinition,
  CatalogSize,
  ProductAttributeInput,
  ProductColorInput,
  ProductWritePayload,
} from '../../core/services/catalog.service';
import { Category, Product, ProductTag } from '../../core/models/catalog.models';
import { HttpEventType, HttpResponse } from '@angular/common/http';
import { firstValueFrom, forkJoin, from, of, timer, throwError } from 'rxjs';
import { catchError, filter, map, switchMap, retry, tap } from 'rxjs/operators';
import { UploadGate } from '../../core/utils/upload-gate';
import { AuthService } from '../../core/services/auth.service';
import { ProductCleanupService } from '../../core/services/product-cleanup.service';
import { AdminPricingCalculatorComponent } from './admin-pricing-calculator.component';
import {
  BUILTIN_FILTERS,
  customFilterDefinitions,
  filterOptionLabels,
  isCustomFilterCode,
} from '../../core/utils/filters';
import { SiteSettingsService } from '../../core/services/site-settings.service';
import { PRODUCT_SPECS_CODE, ProductSpecs, SPEC_FIELDS, emptySpecs, serializeSpecs, specsOf } from '../../core/utils/product-specs';
import { VariantFiltersService } from '../../core/services/variant-filters.service';
import { ColourTonesService } from '../../core/services/colour-tones.service';
import { MAX_EXTRA_TONES, cleanTones, normTone, toneBackground } from '../../core/utils/colour-tones';

/** The photo reached the server, but its answer got lost: it is checked, not sent again. */
class MaybeStoredError extends Error {
  constructor() {
    super('The server got the photo but did not answer; checking it was stored…');
  }
}

/** An image slot's upload: `progress` is 0–100 of the bytes sent. */
interface UploadSlotState {
  /** waiting = stored on the server, its copy is put in place when the colour's last photo is done */
  status: 'uploading' | 'failed' | 'waiting';
  message?: string;
  progress?: number;
}

/** The photos of one colour that are being uploaded together (see the upload sequence in the editor). */
interface ColourBatch {
  row: ColorFormRow;
  /** photos still on their way */
  jobs: number;
  /** > 0 while more photos are still being added to the batch */
  hold: number;
  total: number;
  failed: number;
  /** uploads whose server copy is looked up once, in the finishing step */
  lookups: Array<{
    colorId: string;
    meta: { role: string; angle: string; sortOrder: number };
    prior: Set<string>;
    /** the answer got lost after the photo arrived: if the server does not have it, it is sent again */
    verify?: boolean;
    dataUrl: string;
  }>;
  /** the one-time save of a new colour, before its photos */
  ready: Promise<void> | null;
}

type ImageRow = NonNullable<Product['images']>[number];

interface PickerGroup {
  code: string;
  title: string;
  options: string[];
  hidden: boolean;
}

/** Filters a colour variant can have its own ticks for, besides the ones in the picker above (they live in Specifications). */
const EXTRA_FILTER_GROUPS = [
  { code: 'fit', title: 'Fit' },
  { code: 'sleeve', title: 'Sleeve' },
  { code: 'style', title: 'Style' },
];

interface AngleSlot {
  label: string;
  angle: string;
  src: string;
}

/** One web shoot photo; `url` is a data URL while it is still only on this computer. */
interface WebShot {
  url: string;
  angle: string;
  sortOrder: number;
}

interface ColorFormRow {
  id: string;
  name: string;
  hex: string;
  priceOverride: string;
  description: string;
  isDefault: boolean;
  cardImage: string;
  /** Web shoot photos: what the products page shows for this colour (the designer lists them after the angles). */
  webShoot: WebShot[];
  /** This colour's own ticks by filter code (Material, Gender, Fit, …). A filter with none ticked follows the product. */
  filters: Record<string, string[]>;
  /** Extra shades for a two-tone or multi-colour garment, besides the HEX colour (kept in the site settings, by colour name). */
  tones: string[];
  views: AngleSlot[];
  selected: boolean;
  /** UI only: the description was filled in automatically and still follows the colour name (until typed in). */
  autoDesc?: boolean;
}

interface ExtraAttr {
  key: string;
  value: string;
}

/** Flattened category row for hierarchical sidebar display */
interface CategoryTreeRow {
  id: string;
  name: string;
  parentId: string | null;
  depth: number;
  hasChildren: boolean;
}

const TEMPLATES = [
  { id: 'tshirt', label: 'T-Shirt' },
  { id: 'hoodie', label: 'Hoodie' },
  { id: 'polo', label: 'Polo' },
  { id: 'sweatshirt', label: 'Sweatshirt' },
  { id: 'jogger', label: 'Joggers' },
  { id: 'tracksuit', label: 'Tracksuit' },
  { id: 'set', label: 'Set (Co-ord)' },
  { id: 'overshirt', label: 'Overshirt' },
];

const MATERIALS = [
  '100% Cotton',
  'Cotton Blend',
  'French Terry',
  'Fleece',
  'Organic Cotton',
  'Pique Cotton',
];
const GENDERS = ['Unisex', "Men's", "Women's"];
const FITS = ['Slim', 'Regular', 'Relaxed', 'Oversized'];
const DECORATIONS = ['DTG Printing', 'Embroidery', 'Screen Print'];
const SUSTAINABILITY = ['Organic Cotton', 'Recycled'];
const PRICE_RANGES = ['Under £5', '£5–£10', '£10–£20'];
const GSM_OPTIONS = ['160 GSM (Light)', '180 GSM (Standard)', '220 GSM (Heavy)'];
const PLACEMENT_OPTIONS = [
  'Front Centre',
  'Front Chest',
  'Back Centre',
  'Left Chest',
  'Right Sleeve',
];
const PRIVATE_LABEL_OPTIONS = [
  'Woven neck / care label',
  'Hangtag',
  'Branded packaging',
];
const COLOR_PRESETS: { name: string; hex: string }[] = [
  { name: 'Red', hex: '#e53935' },
  { name: 'Orange', hex: '#fb8c00' },
  { name: 'Maroon', hex: '#800000' },
  { name: 'Pink', hex: '#ec407a' },
  { name: 'Purple', hex: '#8e24aa' },
  { name: 'Blue', hex: '#1e88e5' },
  { name: 'Green', hex: '#43a047' },
  { name: 'Black', hex: '#1a1a1a' },
  { name: 'White', hex: '#ffffff' },
];
const DEFAULT_ANGLES = ['Front', 'Back', 'Sleeve', 'Collar'];
/** The API needs a #RRGGBB for every variant. Neutral grey when the name gives no clue. */
const NEUTRAL_HEX = '#9ca3af';
const COLOR_NAME_HEX: Record<string, string> = {
  black: '#1a1a1a', white: '#ffffff', ivory: '#f6f3e7', cream: '#f2ead3', beige: '#d9c8a9', sand: '#d8c3a0',
  khaki: '#b5a77a', grey: '#8a8d91', gray: '#8a8d91', charcoal: '#36393d', silver: '#c0c0c0', navy: '#1f2a44',
  blue: '#2e5a88', royal: '#2f4fb0', sky: '#87b7e0', denim: '#3b5b8a', teal: '#1f7a7a', green: '#3d7a4f',
  olive: '#6b6b2f', forest: '#2f4a35', sage: '#9caf88', mint: '#a8d8c0', lime: '#a6d13a', yellow: '#e8c94a',
  mustard: '#d4a72c', gold: '#c9a227', orange: '#e87b1e', rust: '#b5502d', brown: '#6b4a32', tan: '#c19a6b',
  chocolate: '#4a2f22', cocoa: '#5a3d31', red: '#c0392b', maroon: '#6b1f2a', burgundy: '#6e1f2f', wine: '#722f37',
  pink: '#e8a0b4', rose: '#d98ca3', fuchsia: '#c2327d', purple: '#6b3fa0', lilac: '#b79fd6', lavender: '#b9a7d9',
  violet: '#7a4fbf', coral: '#e8725c', peach: '#f2b697', stone: '#b9b2a4', oatmeal: '#d8cdb6',
};
const DEFAULT_BRAND_NAMES = [
  'Threadgaff Essentials',
  'Threadgaff Premium',
  'White Label',
];

@Component({
  selector: 'tg-admin-product-editor',
  standalone: true,
  imports: [FormsModule, AdminPricingCalculatorComponent],
  template: `
    <div class="editor">
      <div class="topbar">
        <div>
          <p class="page-kicker">03 / Product details</p>
          <h1 class="crumb-heading">
            @if (standalone || !categoryName) {
              <button type="button" class="crumb-link" (click)="cancel.emit()">Extra products</button>
            } @else {
              <button type="button" class="crumb-link" (click)="cancel.emit()">Collections</button>
              <span class="crumb-sep"> / </span>
              <button type="button" class="crumb-link" (click)="cancel.emit()">{{ categoryName }}</button>
            }
            <span class="crumb-sep"> / </span>
            <span class="crumb-current">{{ form.name || 'Product' }}</span>
          </h1>
          <p class="lede">
            {{
              productId
                ? 'Edit product details, media and variants. Save writes to the storefront catalog.'
                : 'Create a product with details, media and variants. Save writes to the storefront catalog.'
            }}
          </p>
        </div>
        <div class="toolbar">
          <button type="button" class="btn btn-ghost" (click)="cancel.emit()" [disabled]="busy()">
            Cancel
          </button>
          @if (productId) {
            <button type="button" class="btn btn-danger" (click)="onDelete()" [disabled]="busy()">
              Delete
            </button>
          }
          <button
            type="button"
            class="btn btn-gold"
            (click)="save()"
            [disabled]="busy() || !form.name.trim()"
          >
            {{ saveLabel() }}
          </button>
        </div>
      </div>

      @if (loadStage()) {
        <div class="load-stage" role="status">
          <span class="load-dot" aria-hidden="true"></span>
          {{ loadStage() }}
          @if (slowLoad()) {
            <small>This product has many colours and pictures, so the server takes a while (often 20–30 s). It keeps loading until it arrives. Save unlocks when everything is in.</small>
          }
        </div>
      }
      @if (formError()) {
        <div class="alert">
          {{ formError() }}
          @if (loadFailed()) {
            <button type="button" class="btn btn-ghost btn-retry" (click)="retryLoad()">Try again</button>
          }
        </div>
      }

      <nav class="stepper-card" aria-label="Product steps">
        <ol class="stepper">
          @for (st of steps; track st.n) {
            <li [class.done]="st.n < step()" [class.active]="st.n === step()">
              <button
                type="button"
                class="st-btn"
                (click)="goStep(st.n)"
                [attr.aria-current]="st.n === step() ? 'step' : null"
                [attr.aria-label]="'Step ' + st.n + ': ' + st.label"
              >
                <span class="st-dot">
                  @if (st.n < step()) { ✓ } @else { {{ st.n }} }
                </span>
                <span class="st-label">{{ st.label }}</span>
              </button>
            </li>
          }
        </ol>
      </nav>

      <div class="product-layout">
        <div class="product-top" [class.step-off]="step() === 4">
          <div class="product-main-top">
            <section class="ui-card" id="cardBasic" [class.step-off]="step() !== 1">
              <div class="ui-card-h">
                <div class="ch-title">
                  <span class="card-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/></svg></span>
                  <div>
                    <h2>Basic Information</h2>
                    <p>Core identity for this product on the storefront.</p>
                  </div>
                </div>
                <div class="from-existing">
                  <label>Start from Existing</label>
                  <select [(ngModel)]="cloneFromId" name="cloneFrom" (ngModelChange)="onCloneFrom($event)">
                    <option value="">Blank / keep current</option>
                    @for (p of existingProducts; track p.id) {
                      <option [value]="p.id">{{ p.name }}</option>
                    }
                  </select>
                </div>
              </div>
              <div class="grid-2">
                <div>
                  <label>Name <span class="req">*</span></label>
                  <input
                    type="text"
                    [(ngModel)]="form.name"
                    name="name"
                    (ngModelChange)="onNameChange($event)"
                  />
                  <p class="field-hint">This name will be visible to your customers</p>
                </div>
                <div>
                  <label>SKU</label>
                  <input type="text" [(ngModel)]="form.sku" name="sku" />
                  <p class="field-hint">Internal stock keeping unit</p>
                </div>
              </div>
              <div>
                <label>Slug</label>
                <input
                  type="text"
                  [(ngModel)]="form.slug"
                  name="slug"
                  (ngModelChange)="slugTouched = true"
                />
                <p class="field-hint">URL-friendly identifier</p>
              </div>
            </section>

            <section class="ui-card" id="cardDetails" [class.step-off]="step() !== 2">
              <div class="ui-card-h">
                <div class="ch-title">
                  <span class="card-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/></svg></span>
                  <div>
                    <h2>Product Details</h2>
                    <p>Template, category and merchandising attributes.</p>
                  </div>
                </div>
              </div>
              <div class="grid-3">
                <div>
                  <label>Template</label>
                  <select
                    [(ngModel)]="form.template"
                    name="template"
                    (ngModelChange)="onTemplateChange()"
                  >
                    <option value="">—</option>
                    @for (t of templates; track t.id) {
                      <option [value]="t.id">{{ t.label }}</option>
                    }
                  </select>
                </div>
                <div>
                  <label>Fit</label>
                  <select [(ngModel)]="form.fit" name="fit">
                    <option value="">—</option>
                    @for (f of attrOptionLabels('fit'); track f) {
                      <option [value]="f">{{ f }}</option>
                    }
                  </select>
                </div>
              </div>
              <div class="grid-2 row-gap">
                <div>
                  <label>Price range</label>
                  <input
                    type="text"
                    list="priceRangeList"
                    [(ngModel)]="form.priceRange"
                    name="priceRange"
                    placeholder="Pick one or type your own, e.g. £8 – £12"
                  />
                  <datalist id="priceRangeList">
                    @for (r of priceRanges; track r) {
                      <option [value]="r"></option>
                    }
                  </datalist>
                </div>
                <div>
                  <label>Base price (£)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    [(ngModel)]="form.basePrice"
                    name="basePrice"
                    placeholder="e.g. 12.50"
                  />
                  <p class="field-hint">Shown on the storefront. Variant price overrides this when set.</p>
                </div>
              </div>
              <div class="grid-2">
                <div>
                  <label>Badge</label>
                  <select [(ngModel)]="form.badge" name="badge">
                    <option value="">None</option>
                    <option value="BESTSELLER">BESTSELLER</option>
                    <option value="NEW IN">NEW IN</option>
                  </select>
                </div>
                <div>
                  <label>Eco tag</label>
                  <input
                    type="text"
                    [(ngModel)]="form.ecoTag"
                    name="ecoTag"
                    placeholder="ORGANIC COTTON"
                  />
                </div>
              </div>
              <div class="grid-2">
                <div>
                  <label>Status</label>
                  <select [(ngModel)]="form.isActive" name="isActive">
                    <option [ngValue]="true">Live</option>
                    <option [ngValue]="false">Hidden</option>
                  </select>
                </div>
                <div>
                  <label>Featured on home</label>
                  <select [(ngModel)]="form.isFeatured" name="isFeatured">
                    <option [ngValue]="false">No</option>
                    <option [ngValue]="true">Yes</option>
                  </select>
                </div>
              </div>
              <div class="row-gap">
                <label>Short description (marketing copy)</label>
                <textarea
                  [(ngModel)]="form.shortDescription"
                  name="shortDescription"
                  rows="2"
                  placeholder="Shown on product cards next to Customise"
                ></textarea>
                <p class="field-hint">This is the default card description. A variant can override it below.</p>
              </div>
              <div class="row-gap">
                <label>Product description (full)</label>
                <textarea
                  [(ngModel)]="form.description"
                  name="description"
                  rows="4"
                  placeholder="The full product description customers read in the Custom Designer"
                ></textarea>
                <p class="field-hint">Shown under the product name in the Custom Designer. Used on cards when the short description is empty.</p>
              </div>
              <div class="row-gap specs-block">
                <label>Specifications</label>
                <p class="field-hint">Fill what you know; empty fields are not shown to customers, and Spec status is never shown to them. Gender, fit, material, sleeve and GSM range are set with Filters below.</p>
                <div class="specs-grid">
                  @for (f of specFields; track f.key) {
                    <div [class.wide]="f.wide">
                      <label [attr.for]="'spec-' + f.key">{{ f.label }}</label>
                      @if (f.options) {
                        <select [id]="'spec-' + f.key" [name]="'spec-' + f.key" [(ngModel)]="specs[f.key]">
                          <option value="">{{ f.placeholder }}</option>
                          @for (o of f.options; track o) {
                            <option [value]="o">{{ o }}</option>
                          }
                          <!-- a value saved before that is not in the list stays selectable -->
                          @if (specs[f.key] && !f.options.includes(specs[f.key])) {
                            <option [value]="specs[f.key]">{{ specs[f.key] }}</option>
                          }
                        </select>
                      } @else {
                        <input
                          type="text"
                          [id]="'spec-' + f.key"
                          [name]="'spec-' + f.key"
                          [placeholder]="f.placeholder"
                          [(ngModel)]="specs[f.key]"
                        />
                      }
                    </div>
                  }
                </div>
              </div>
              <div class="row-gap">
                <label>Sizes</label>
                <div class="checks">
                  @for (s of sizeOptions(); track s.id) {
                    <label class="check">
                      <input
                        type="checkbox"
                        [checked]="selectedSizeIds.includes(s.id)"
                        (change)="toggleSize(s.id, $event)"
                      />
                      {{ s.label }}
                    </label>
                  }
                </div>
              </div>

              <div class="row-gap filters-block">
                <div class="filters-head">
                  <label>Filters</label>
                  <button type="button" class="btn btn-ghost filters-btn" (click)="openFilterPicker()">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>
                    Filters
                    @if (selectedFilterCount()) {
                      <span class="filters-count">{{ selectedFilterCount() }}</span>
                    }
                  </button>
                </div>
                @if (selectedFilterGroups().length) {
                  <div class="filter-chips">
                    @for (g of selectedFilterGroups(); track g.title) {
                      <span class="fchip"><b>{{ g.title }}</b>{{ g.values.join(', ') }}</span>
                    }
                  </div>
                } @else {
                  <p class="field-hint">No filters selected yet.</p>
                }
              </div>
            </section>

            <tg-admin-pricing-calculator
              [class.step-off]="step() !== 2"
              [productId]="productId || persistedId"
              [slug]="form.slug"
              [productName]="form.name"
              (openSettings)="openPricing.emit()"
            />

            <section class="ui-card" id="cardDecoration" [class.step-off]="step() !== 3">
              <div class="ui-card-h">
                <div class="ch-title">
                  <span class="card-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z"/></svg></span>
                  <div>
                    <h2>Decoration Methods</h2>
                    <p>How this garment can be branded.</p>
                  </div>
                </div>
              </div>
              <label>Decoration</label>
              <div class="priced-opts">
                @for (d of attrOptionLabels('decoration'); track d) {
                  <div class="priced-opt" [class.on]="isChecked(form.decoration, d)">
                    <label class="priced-opt-check">
                      <input
                        type="checkbox"
                        [checked]="isChecked(form.decoration, d)"
                        (change)="toggleCheck(form.decoration, d, $event)"
                      />
                      <span>{{ d }}</span>
                    </label>
                    @if (isChecked(form.decoration, d)) {
                      <label class="addon-mini" title="Add-on unit price for Custom Designer">
                        <span>+£</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0"
                          [ngModel]="getAddon('decoration', d)"
                          (ngModelChange)="setAddon('decoration', d, $event)"
                          [name]="'addonDec' + d"
                        />
                      </label>
                    }
                  </div>
                }
              </div>
              <div class="grid-2">
                <div>
                  <label>GSM</label>
                  <div class="gsm-row">
                    <select [(ngModel)]="form.gsm" name="gsm">
                      <option value="">—</option>
                      @for (g of attrOptionLabels('gsm'); track g) {
                        <option [value]="g">{{ g }}</option>
                      }
                    </select>
                    @if (form.gsm) {
                      <label class="addon-mini" title="Add-on unit price for this GSM">
                        <span>+£</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0"
                          [ngModel]="getAddon('gsm', form.gsm)"
                          (ngModelChange)="setAddon('gsm', form.gsm, $event)"
                          name="addonGsm"
                        />
                      </label>
                    }
                  </div>
                </div>
                <div>
                  <label>Logo placement options</label>
                  <div class="priced-opts">
                    @for (p of attrOptionLabels('placement'); track p) {
                      <div class="priced-opt" [class.on]="isChecked(form.placements, p)">
                        <label class="priced-opt-check">
                          <input
                            type="checkbox"
                            [checked]="isChecked(form.placements, p)"
                            (change)="toggleCheck(form.placements, p, $event)"
                          />
                          <span>{{ p }}</span>
                        </label>
                        @if (isChecked(form.placements, p)) {
                          <label class="addon-mini" title="Add-on unit price for this placement">
                            <span>+£</span>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder="0"
                              [ngModel]="getAddon('placement', p)"
                              (ngModelChange)="setAddon('placement', p, $event)"
                              [name]="'addonPlace' + p"
                            />
                          </label>
                        }
                      </div>
                    }
                  </div>
                </div>
              </div>
              <label>Private label options</label>
              <div class="priced-opts">
                @for (o of attrOptionLabels('private_label'); track o) {
                  <div class="priced-opt" [class.on]="isChecked(form.privateLabel, o)">
                    <label class="priced-opt-check">
                      <input
                        type="checkbox"
                        [checked]="isChecked(form.privateLabel, o)"
                        (change)="toggleCheck(form.privateLabel, o, $event)"
                      />
                      <span>{{ o }}</span>
                    </label>
                    @if (isChecked(form.privateLabel, o)) {
                      <label class="addon-mini" title="Add-on unit price for this private label option">
                        <span>+£</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0"
                          [ngModel]="getAddon('private_label', o)"
                          (ngModelChange)="setAddon('private_label', o, $event)"
                          [name]="'addonPl' + o"
                        />
                      </label>
                    }
                  </div>
                }
              </div>
              <p class="field-hint">
                Tick options to show them in Custom Designer. Optional +£ add-on is per unit and added to the designer summary total.
              </p>
              <label>Custom attributes</label>
              @for (a of extraAttrs; track $index; let i = $index) {
                <div class="attr-row">
                  <div>
                    <label>Attribute name</label>
                    <input type="text" [(ngModel)]="a.key" [name]="'attrKey' + i" />
                  </div>
                  <div>
                    <label>Value</label>
                    <input type="text" [(ngModel)]="a.value" [name]="'attrVal' + i" />
                  </div>
                  <button type="button" class="btn btn-danger" (click)="extraAttrs.splice(i, 1)">
                    Delete
                  </button>
                </div>
              }
              <div class="section-tools">
                <button type="button" class="btn btn-ghost" (click)="extraAttrs.push({ key: '', value: '' })">
                  Add attribute
                </button>
              </div>
            </section>

            <section class="ui-card" id="cardReview" [class.step-off]="step() !== 5">
              <div class="ui-card-h">
                <div class="ch-title">
                  <span class="card-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg></span>
                  <div>
                    <h2>Review</h2>
                    <p>Check everything below, then save to publish it to the storefront catalog.</p>
                  </div>
                </div>
              </div>
              @if (!form.name.trim()) {
                <p class="review-warn">A product name is required before you can save.</p>
              }
              <dl class="review-list">
                @for (r of reviewRows(); track r.label) {
                  <div class="review-row">
                    <dt>{{ r.label }}</dt>
                    <dd [class.is-empty]="!r.value">{{ r.value || 'Not set' }}</dd>
                    <button type="button" class="ck-edit" (click)="goStep(r.step)">Edit</button>
                  </div>
                }
              </dl>
            </section>
          </div>

          <aside class="product-side">
            <section class="ui-card preview-card">
              <div class="ui-card-h tight">
                <div class="ch-title">
                  <span class="card-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 9"/></svg></span>
                  <h2 class="side-h">Product Preview</h2>
                </div>
              </div>
              <div class="preview-img-wrap" [class.is-empty]="!previewUrl()">
                @if (previewUrl()) {
                  <img [src]="shown(previewUrl())" [alt]="form.name || 'Preview'" loading="lazy" decoding="async" />
                } @else {
                  <span class="preview-empty">Add a main image or a colour to generate a preview</span>
                }
              </div>
              <p class="preview-name">{{ form.name || 'Product' }}</p>
              <p class="preview-sub">
                {{ previewCategoryLabel() }}
              </p>
              <span class="status" [class.live]="form.isActive" [class.hidden-status]="!form.isActive">
                {{ form.isActive ? 'Live' : 'Hidden' }}
              </span>
            </section>

            <section class="ui-card tax-card">
              <div class="tax-head">
                <h2 class="side-h">Product categories</h2>
                <p class="tax-sub">Select one or more collections / subcategories.</p>
              </div>
              <div class="tax-list">
                @for (c of categoryRows(); track c.id) {
                  <label
                    class="tax-item"
                    [class.is-on]="isCategorySelected(c.id)"
                    [class.is-root]="c.depth === 0"
                    [style.padding-left.px]="10 + c.depth * 16"
                  >
                    @if (c.depth > 0) {
                      <span class="tax-branch" aria-hidden="true">└</span>
                    }
                    <input
                      type="checkbox"
                      [checked]="isCategorySelected(c.id)"
                      (change)="toggleCategory(c.id, $event)"
                    />
                    <span class="tax-name">{{ c.name }}</span>
                  </label>
                } @empty {
                  <p class="fn">No categories yet.</p>
                }
              </div>
              @if (!lockCategory) {
                @if (!showAddCategory()) {
                  <button type="button" class="tax-add-link" (click)="openAddCategory()">
                    + Add new category
                  </button>
                } @else {
                  <div class="tax-add-form">
                    <div class="tax-add-title">
                      <strong>New category</strong>
                      <button type="button" class="tax-cancel" (click)="showAddCategory.set(false)">
                        Cancel
                      </button>
                    </div>
                    <label>Name</label>
                    <input
                      type="text"
                      [(ngModel)]="newCategoryName"
                      name="newCategoryName"
                      placeholder="e.g. Overshirts"
                    />
                    <label>Parent</label>
                    <select [(ngModel)]="newCategoryParentId" name="newCategoryParentId">
                      <option [ngValue]="apparelRootId || ''">
                        {{ apparelRootLabel() }} (top level)
                      </option>
                      @for (c of categoryRows(); track c.id) {
                        <option [value]="c.id">
                          {{ indentLabel(c.depth) }}{{ c.name }}
                        </option>
                      }
                    </select>
                    <button
                      type="button"
                      class="btn btn-gold btn-full"
                      (click)="addCategory()"
                      [disabled]="busy() || !newCategoryName.trim()"
                    >
                      {{ busy() ? 'Saving…' : 'Add category' }}
                    </button>
                    @if (categoryMsg()) {
                      <p class="tax-msg" [class.is-error]="categoryError()">{{ categoryMsg() }}</p>
                    }
                  </div>
                }
              }
            </section>

            <section class="ui-card tax-card">
              <div class="tax-head">
                <h2 class="side-h">Product brands</h2>
                <p class="tax-sub">Select one or more brands for this product.</p>
              </div>
              <div class="tax-list">
                @for (b of brandList(); track b.id) {
                  <label class="tax-item" [class.is-on]="isBrandSelected(b.id)">
                    <input
                      type="checkbox"
                      [checked]="isBrandSelected(b.id)"
                      (change)="toggleBrand(b.id, $event)"
                    />
                    <span>{{ b.name }}</span>
                  </label>
                } @empty {
                  <p class="fn">No brands yet. Add one below.</p>
                }
              </div>
              @if (!showAddBrand()) {
                <button type="button" class="tax-add-link" (click)="showAddBrand.set(true)">
                  + Add new brand
                </button>
              } @else {
                <div class="tax-add-form">
                  <div class="tax-add-title">
                    <strong>New brand</strong>
                    <button type="button" class="tax-cancel" (click)="showAddBrand.set(false)">
                      Cancel
                    </button>
                  </div>
                  <label>Name</label>
                  <input
                    type="text"
                    [(ngModel)]="newBrandName"
                    name="newBrandName"
                    placeholder="e.g. Threadgaff Premium"
                  />
                  <button
                    type="button"
                    class="btn btn-gold btn-full"
                    (click)="addBrand()"
                    [disabled]="busy() || !newBrandName.trim()"
                  >
                    {{ busy() ? 'Saving…' : 'Add brand' }}
                  </button>
                  @if (brandMsg()) {
                    <p class="tax-msg" [class.is-error]="brandError()">{{ brandMsg() }}</p>
                  }
                </div>
              }
            </section>

            <section class="ui-card">
              <h2 class="side-h">Product Checklist</h2>
              <ul class="checklist">
                <li>
                  <span class="ck">✓</span>
                  <span class="ck-body"
                    >Basic Information<small>Name, slug and SKU</small></span
                  >
                  <button type="button" class="ck-edit" (click)="goStep(1)">Edit</button>
                </li>
                <li>
                  <span class="ck">✓</span>
                  <span class="ck-body"
                    >Categorisation<small>Category &amp; brand in sidebar</small></span
                  >
                </li>
                <li>
                  <span class="ck">✓</span>
                  <span class="ck-body"
                    >Specifications<small>Material, gender, fit</small></span
                  >
                  <button type="button" class="ck-edit" (click)="goStep(2)">Edit</button>
                </li>
                <li>
                  <span class="ck">✓</span>
                  <span class="ck-body"
                    >Decoration Methods<small>Branding options selected</small></span
                  >
                  <button type="button" class="ck-edit" (click)="goStep(3)">Edit</button>
                </li>
              </ul>
            </section>

            <section class="ui-card live-preview-card">
              <div class="ui-card-h tight">
                <h2 class="side-h"><span class="dot-live"></span>Live Preview</h2>
                <span class="meta-soft">Angles of this colour</span>
              </div>
              <div class="lp-stage" [class.is-empty]="!livePreviewSrc()">
                @if (livePreviewSrc()) {
                  <img [src]="shown(livePreviewSrc())" alt="Colour preview" loading="lazy" decoding="async" />
                } @else {
                  <span class="preview-empty">Preview appears when a colour picture or model photo is set</span>
                }
              </div>
              @if (focusedViews().length) {
                <div class="lp-tabs">
                  @for (v of focusedViews(); track $index; let i = $index) {
                    <button
                      type="button"
                      [class.is-on]="liveAngleIndex() === i"
                      (click)="liveAngleIndex.set(i)"
                    >
                      {{ v.label || 'Angle' }}
                    </button>
                  }
                </div>
                <div class="lp-thumbs">
                  @for (v of focusedViews(); track $index; let i = $index) {
                    <button
                      type="button"
                      [class.is-on]="liveAngleIndex() === i"
                      (click)="liveAngleIndex.set(i)"
                    >
                      @if (slotSrc(focusedColor(), i, v)) {
                        @for (s of [shown(slotSrc(focusedColor(), i, v))]; track s) {
                          <img class="pic" (load)="$any($event.target).classList.add('ok')" (error)="$any($event.target).classList.add('ok')" [src]="s" [alt]="v.label" loading="lazy" decoding="async" />
                        }
                      } @else {
                        <span class="thumb-empty">No image</span>
                      }
                      <span class="lp-thumb-label">{{ v.label || 'Angle' }}</span>
                    </button>
                  }
                </div>
              }
            </section>
            <p class="meta-soft">Edit and save to update the storefront catalog.</p>
          </aside>
        </div>

        <div class="product-main" [class.step-off]="step() !== 4">
          <section class="ui-card" id="cardVariants">
            @if (hexNotice()) {
              <p class="hex-notice" role="status">{{ hexNotice() }}</p>
            }
            <div class="ui-card-h">
              <div class="ch-title">
                <span class="card-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg></span>
                <div>
                  <h2>Colours &amp; models</h2>
                  <p>Add the colours of this variant. Each colour has its own picture and model photos.</p>
                </div>
              </div>
              <button type="button" class="btn btn-gold variants-add-btn" (click)="addVariant()">
                + Add colour
              </button>
            </div>

            <div class="variants-workspace">
              <div class="variants-center">
                @if (selectedCount() > 0) {
                  <div class="variant-bulk-bar">
                    <span class="variant-bulk-count"
                      >{{ selectedCount() }}
                      {{ selectedCount() === 1 ? 'colour selected' : 'colours selected' }}</span
                    >
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Price £"
                      [(ngModel)]="bulkPrice"
                      name="bulkPrice"
                    />
                    <button type="button" class="btn btn-ghost" (click)="applyBulkPrice()">
                      Apply price
                    </button>
                    <button type="button" class="btn btn-danger" (click)="bulkDelete()">
                      Delete selected
                    </button>
                  </div>
                }

                @if (focusedColor(); as c) {
                  <div
                    class="ui-card color-block"
                    [class.is-picked]="c.selected"
                  >
                    <div class="ui-card-h">
                      <div>
                        <h2 class="variant-h">Colour details</h2>
                        <p class="variant-sub">
                          Edit this colour's name, price, picture and model photos.
                        </p>
                      </div>
                      <div class="toolbar">
                        <label class="mini-check">
                          <input type="checkbox" [(ngModel)]="c.selected" [name]="'sel' + c.id" />
                          Select
                        </label>
                        <button type="button" class="btn btn-danger" (click)="removeColor(focusedIndex())">
                          Delete
                        </button>
                      </div>
                    </div>

                    <div class="grid-2">
                      <div>
                        <label>Colour name</label>
                        <input type="text" [(ngModel)]="c.name" (ngModelChange)="onVariantName(c)" [name]="'cname' + c.id" placeholder="Burgundy" />
                      </div>
                      <div>
                        <label>HEX colour</label>
                        <div class="hex-row hex-row-wrap">
                          <input
                            type="text"
                            [(ngModel)]="c.hex"
                            [name]="'chex' + focusedIndex()"
                            placeholder="#8c2b2b"
                            (blur)="commitHex(c)"
                          />
                          <label class="hex-picker-btn" title="Pick a colour">
                            <span
                              class="hex-picker-face"
                              [class.is-solid]="!!normalizeHexInput(c.hex)"
                              [style.background]="normalizeHexInput(c.hex) || null"
                              aria-hidden="true"
                            ></span>
                            <input
                              type="color"
                              class="hex-picker"
                              [value]="normalizedHex(c.hex)"
                              (input)="onHexPicker(c, $event)"
                              [attr.aria-label]="'Custom hex for ' + (c.name || 'variant')"
                            />
                          </label>
                        </div>
                        <div class="color-presets" role="listbox" aria-label="Major colours">
                          @for (swatch of colorPresets; track swatch.hex) {
                            <button
                              type="button"
                              class="color-preset"
                              [class.on]="(normalizeHexInput(c.hex) || '').toLowerCase() === swatch.hex"
                              [style.background-color]="swatch.hex"
                              [attr.title]="swatch.name + ' ' + swatch.hex"
                              [attr.aria-label]="swatch.name + ' ' + swatch.hex"
                              (click)="pickPresetColor(swatch.hex, 'edit')"
                            ></button>
                          }
                        </div>
                        <div class="tones-block">
                          <label>More colours <span class="tones-hint">for a two-tone or multi-colour garment</span></label>
                          <div class="tone-row">
                            @for (t of c.tones; track $index; let ti = $index) {
                              <span class="tone-chip">
                                <label class="hex-picker-btn" [attr.title]="'Pick colour ' + (ti + 2)">
                                  <span class="hex-picker-face is-solid" [style.background]="t" aria-hidden="true"></span>
                                  <input
                                    type="color"
                                    class="hex-picker"
                                    [value]="t"
                                    (input)="onToneInput(c, ti, $event)"
                                    [attr.aria-label]="'Colour ' + (ti + 2) + ' of ' + (c.name || 'this variant')"
                                  />
                                </label>
                                <input
                                  type="text"
                                  class="tone-hex"
                                  [value]="t"
                                  (change)="onToneText(c, ti, $event)"
                                  [attr.aria-label]="'Colour code ' + (ti + 2)"
                                  placeholder="#ffffff"
                                />
                                <button type="button" class="tone-x" (click)="removeTone(c, ti)" aria-label="Remove this colour">×</button>
                              </span>
                            }
                            @if (c.tones.length < maxTones) {
                              <button type="button" class="btn btn-ghost tone-add" (click)="addTone(c)">+ Add another colour</button>
                            }
                          </div>
                          @if (c.tones.length) {
                            <div class="tone-preview-row">
                              <span class="tone-preview" [style.background]="rowBackground(c)" aria-hidden="true"></span>
                              <span class="tones-hint">How the swatch looks on the site</span>
                            </div>
                          }
                        </div>
                      </div>
                    </div>
                    <div class="grid-2">
                      <div>
                        <label>Price (£)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          [(ngModel)]="c.priceOverride"
                          [name]="'cprice' + c.id"
                          placeholder="Product default"
                        />
                      </div>
                      <div>
                        <label>Same as another colour</label>
                        <select
                          [ngModel]="''"
                          [name]="'same' + c.id"
                          (ngModelChange)="copyFromVariant($event)"
                        >
                          <option value="">—</option>
                          @for (o of colors; track o.id; let j = $index) {
                            @if (j !== focusedIndex()) {
                              <option [value]="j">{{ o.name || o.hex }}</option>
                            }
                          }
                        </select>
                      </div>
                    </div>
                    <div class="row-gap filters-block">
                      <div class="filters-head">
                        <label>Filters for this colour</label>
                        <button type="button" class="btn btn-ghost filters-btn" (click)="openVariantFilters(focusedIndex())">
                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>
                          Filters
                          @if (colourFilterCount(c)) {
                            <span class="filters-count">{{ colourFilterCount(c) }}</span>
                          }
                        </button>
                      </div>
                      @if (colourFilterGroups(c).length) {
                        <div class="filter-chips">
                          @for (g of colourFilterGroups(c); track g.title) {
                            <span class="fchip"><b>{{ g.title }}</b>{{ g.values.join(', ') }}</span>
                          }
                        </div>
                      } @else {
                        <p class="field-hint">Nothing ticked: this colour follows the product's filters.</p>
                      }
                    </div>
                    <div class="row-gap">
                      <label>Colour description</label>
                      <textarea
                        [(ngModel)]="c.description"
                        (ngModelChange)="onColourDescription(c)"
                        [name]="'cdesc' + c.id"
                        rows="2"
                        placeholder="Optional — overrides product short description on storefront cards for this colour"
                      ></textarea>
                      @if (c.autoDesc && c.description) {
                        <p class="field-hint">Written automatically from this product and its other colours, and it follows the colour name. Edit it freely.</p>
                      }
                    </div>

                    <div class="row-gap">
                      <label>Sleeve</label>
                      <select
                        [(ngModel)]="form.sleeve"
                        [name]="'vsleeve' + focusedIndex()"
                      >
                        <option value="">—</option>
                        @for (o of attrOptionLabels('sleeve'); track o) {
                          <option [value]="o">{{ o }}</option>
                        }
                      </select>
                    </div>
                    <div class="row-gap">
                      <label>Style / Neckline</label>
                      <p class="field-hint">
                        Tick styles for this product. Add or remove options — they sync to Attributes and the Custom Designer.
                      </p>
                      <div class="checks checks-compact">
                        @for (o of attrOptionLabels('style'); track o) {
                          <label [class.ui-check-on]="isChecked(form.style, o)" class="style-opt">
                            <input
                              type="checkbox"
                              [checked]="isChecked(form.style, o)"
                              (change)="toggleCheck(form.style, o, $event)"
                            />
                            <span>{{ o }}</span>
                            <button
                              type="button"
                              class="style-opt-del"
                              title="Remove option"
                              (click)="removeStyleOption(o, $event)"
                            >
                              ×
                            </button>
                          </label>
                        }
                      </div>
                      <div class="style-add-row">
                        <input
                          type="text"
                          [(ngModel)]="newStyleOption"
                          name="newStyleOption"
                          placeholder="Add style e.g. Raglan"
                          (keydown.enter)="$event.preventDefault(); addStyleOption()"
                        />
                        <button
                          type="button"
                          class="btn btn-ghost"
                          [disabled]="styleOptsBusy() || !newStyleOption.trim()"
                          (click)="addStyleOption()"
                        >
                          {{ styleOptsBusy() ? 'Saving…' : '+ Add' }}
                        </button>
                      </div>
                      @if (styleOptsMsg()) {
                        <p class="field-hint" [class.is-error]="styleOptsError()">{{ styleOptsMsg() }}</p>
                      }
                    </div>

                    <div class="ui-card-h tight angles-head" id="webShoot">
                      <h2 class="side-h">Web shoot ({{ c.webShoot.length }})</h2>
                    </div>
                    @if (colourBatchText(c); as bt) {
                      <p class="batch-line" role="status">{{ bt }}</p>
                    }
                    <p class="fn angles-note">
                      The model and web shoot photos of this colour. The first one is the colour's
                      <strong>main image</strong>: the picture the products page shows for it. Press
                      <strong>Make main</strong> on a photo to move it first, then Save. All of them open in the
                      <strong>Custom Designer</strong>, after the angles.
                    </p>
                    <div class="angle-grid web-shoot-grid">
                      @for (g of c.webShoot; track $index; let gi = $index) {
                        <div class="angle-slot web-shot" [class.is-main]="gi === 0">
                          <span class="slot-tag">{{ gi === 0 ? 'Main image' : 'Photo ' + (gi + 1) }}</span>
                          @for (s of [shown(g.url)]; track s) {
                            <img class="pic" (load)="$any($event.target).classList.add('ok')" (error)="$any($event.target).classList.add('ok')" [src]="s" alt="" loading="lazy" decoding="async" />
                          }
                          <div class="slot-actions">
                            @if (gi > 0) {
                              <button
                                type="button"
                                class="btn btn-ghost"
                                [disabled]="webShootPending(c)"
                                (click)="makeFirstWebShot(focusedIndex(), gi)"
                              >
                                Make main
                              </button>
                            }
                            <button type="button" class="btn btn-danger" (click)="removeWebShot(focusedIndex(), gi)">
                              Delete
                            </button>
                          </div>
                          @if (uploadInfo(focusedIndex(), 'gallery', g.sortOrder); as u) {
                            <div class="slot-status" [class.is-failed]="u.status === 'failed'" role="status">
                              @if (u.status === 'waiting') {
                                Uploaded ✓ waiting for the rest of this colour
                              } @else if (u.status === 'uploading') {
                                {{ u.message ? u.message : u.progress && u.progress < 100 ? 'Uploading ' + u.progress + '%' : u.progress === 100 ? 'Sent ✓ the server is storing it…' : 'Waiting to upload…' }}
                                <span class="slot-bar"><i [style.width.%]="u.progress || 4"></i></span>
                              } @else {
                                Upload failed{{ u.message ? ': ' + u.message : '' }}
                                <button type="button" class="retry" (click)="retrySlot(focusedIndex(), 'gallery', g.sortOrder)">Retry</button>
                              }
                            </div>
                          }
                        </div>
                      } @empty {
                        @if (isColourLoading(c)) {
                          <p class="fn loading-note"><span class="load-dot" aria-hidden="true"></span>Loading this colour’s photos…</p>
                        } @else {
                          <p class="fn">No web shoot photos on this colour yet.</p>
                        }
                      }
                    </div>
                    <div class="section-tools">
                      <label class="btn btn-ghost file-btn">
                        + Add web shoot photos
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          hidden
                          (change)="onWebShootFiles($event, focusedIndex())"
                        />
                      </label>
                    </div>

                    <div class="ui-card-h tight angles-head">
                      <h2 class="side-h">Angles ({{ c.views.length }})</h2>
                    </div>
                    @if (isColourLoading(c)) {
                      <p class="fn loading-note"><span class="load-dot" aria-hidden="true"></span>Loading this colour’s angles…</p>
                    }
                    <p class="fn angles-note">
                      The angles of this colour for the <strong>Custom Designer</strong> preview only; the products page
                      does not show them. The first one is shown first; photos you add after it are extra views only.
                    </p>
                    <div class="angle-grid">
                      @for (v of c.views; track $index; let vi = $index) {
                        <div class="angle-slot" [class.is-main]="vi === 0">
                          @if (vi === 0) {
                            <span class="slot-tag">Shown first</span>
                          }
                          <input
                            class="angle-label"
                            type="text"
                            [(ngModel)]="v.label"
                            [name]="'ang' + c.id + vi"
                            placeholder="Angle name"
                          />
                          @if (slotSrc(c, vi, v)) {
                            @for (s of [shown(slotSrc(c, vi, v))]; track s) {
                              <img class="pic" (load)="$any($event.target).classList.add('ok')" (error)="$any($event.target).classList.add('ok')" [src]="s" alt="" loading="lazy" decoding="async" />
                            }
                          } @else {
                            <div class="thumb-placeholder tall">Upload an angle image</div>
                          }
                          <div class="slot-actions">
                            <label class="btn btn-ghost file-btn">
                              Upload
                              <input
                                type="file"
                                accept="image/*"
                                hidden
                                (change)="onColorAngleImage($event, focusedIndex(), vi)"
                              />
                            </label>
                            <button type="button" class="btn btn-ghost" (click)="v.src = ''">Clear</button>
                            <button type="button" class="btn btn-danger" (click)="c.views.splice(vi, 1)">
                              Delete
                            </button>
                          </div>
                          @if (uploadInfo(focusedIndex(), 'view', vi + 1); as u) {
                            <div class="slot-status" [class.is-failed]="u.status === 'failed'" role="status">
                              @if (u.status === 'waiting') {
                                Uploaded ✓ waiting for the rest of this colour
                              } @else if (u.status === 'uploading') {
                                {{ u.message ? u.message : u.progress && u.progress < 100 ? 'Uploading ' + u.progress + '%' : u.progress === 100 ? 'Sent ✓ the server is storing it…' : 'Waiting to upload…' }}
                                <span class="slot-bar"><i [style.width.%]="u.progress || 4"></i></span>
                              } @else {
                                Upload failed{{ u.message ? ': ' + u.message : '' }}
                                <button type="button" class="retry" (click)="retrySlot(focusedIndex(), 'view', vi)">Retry</button>
                              }
                            </div>
                          }
                        </div>
                      } @empty {
                        <p class="fn">No angles on this colour yet.</p>
                      }
                    </div>
                    <div class="section-tools">
                      <input
                        type="text"
                        [(ngModel)]="newAngleLabel"
                        name="newAngleLabel"
                        placeholder="e.g. Left Chest"
                      />
                      <button type="button" class="btn btn-ghost" (click)="addAngle()">Add angle</button>
                    </div>
                  </div>
                } @else {
                  <div class="ui-card color-block variants-empty">
                    <p class="fn">No colours yet. Use “+ Add colour” to create the first one.</p>
                  </div>
                }
              </div>

              <div class="variants-right">
                <div class="ui-card nested variants-list-card">
                  <div class="ui-card-h tight">
                    <h2 class="side-h">Colours ({{ colors.length }})</h2>
                  </div>
                  <div class="variant-pick-list">
                    @for (c of colors; track c.id; let i = $index) {
                      <button
                        type="button"
                        class="variant-list-item"
                        [class.is-on]="focusedIndex() === i"
                        (click)="focusColor(i)"
                      >
                        @if (normalizeHexInput(c.hex)) {
                          <span class="variant-list-swatch" [style.background]="rowBackground(c)"></span>
                        }
                        <span class="variant-list-meta">
                          <strong>{{ c.name || 'Untitled' }}</strong>
                          <span>{{ normalizeHexInput(c.hex) ? normalizedHex(c.hex) : 'No colour' }}{{ c.tones.length ? ' + ' + c.tones.length + ' more' : '' }}</span>
                        </span>
                        @if (isColourLoading(c)) {
                          <span class="mini-load"><span class="load-dot" aria-hidden="true"></span>Loading…</span>
                        }
                      </button>
                    } @empty {
                      <p class="fn">No colours yet.</p>
                    }
                  </div>
                </div>

                @if (focusedColor(); as fc) {
                  <div class="ui-card nested swatch-card">
                    <div class="ui-card-h tight">
                      <h2 class="side-h">Colour image</h2>
                      <span class="meta-soft">{{ fc.name || 'Untitled' }}</span>
                    </div>
                    <p class="fn">This colour's own picture. It is its main image until the colour has web shoot photos.</p>
                    <div class="swatch-full" [class.is-empty]="!fc.cardImage">
                      @if (fc.cardImage) {
                        @for (s of [shown(fc.cardImage)]; track s) {
                          <img class="pic" (load)="$any($event.target).classList.add('ok')" (error)="$any($event.target).classList.add('ok')" [src]="s" [alt]="(fc.name || 'Variant') + ' card image'" loading="lazy" decoding="async" />
                        }
                      } @else {
                        <span>No colour image yet. The first model photo is used.</span>
                      }
                    </div>
                    <div class="swatch-actions">
                      <label class="btn btn-ghost file-btn">
                        Upload image
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          (change)="onColorCardImage($event, focusedIndex())"
                        />
                      </label>
                      <button type="button" class="btn btn-ghost" [disabled]="!fc.cardImage" (click)="fc.cardImage = ''">
                        Clear
                      </button>
                    </div>
                    @if (uploadInfo(focusedIndex(), 'card', 0); as u) {
                      <div class="slot-status" [class.is-failed]="u.status === 'failed'" role="status">
                        @if (u.status === 'waiting') {
                                Uploaded ✓ waiting for the rest of this colour
                              } @else if (u.status === 'uploading') {
                          {{ u.message ? u.message : u.progress && u.progress < 100 ? 'Uploading ' + u.progress + '%' : u.progress === 100 ? 'Sent ✓ the server is storing it…' : 'Waiting to upload…' }}
                          <span class="slot-bar"><i [style.width.%]="u.progress || 4"></i></span>
                        } @else {
                          Upload failed{{ u.message ? ': ' + u.message : '' }}
                          <button type="button" class="retry" (click)="retrySlot(focusedIndex(), 'card', 0)">Retry</button>
                        }
                      </div>
                    }
                    @if (variantImageOptions().length) {
                      <label>Or use an image from any colour</label>
                      <div class="pick-grid">
                        @for (o of variantImageOptions(); track o.key) {
                          <button
                            type="button"
                            [class.is-on]="fc.cardImage === o.url"
                            [title]="o.label"
                            [attr.aria-label]="'Use ' + o.label"
                            (click)="pickVariantImage(o.url)"
                          >
                            @for (s of [shown(o.url)]; track s) {
                              <img class="pic" (load)="$any($event.target).classList.add('ok')" (error)="$any($event.target).classList.add('ok')" [src]="s" [alt]="o.label" loading="lazy" decoding="async" />
                            }
                          </button>
                        }
                      </div>
                    }
                  </div>

                }
              </div>
            </div>
          </section>

          @if (!colors.length) {
            <section class="ui-card" id="productLevelMedia">
              <div class="ui-card-h">
                <div>
                  <h2>Default angles</h2>
                  <p>Angles used while this variant has no colours yet.</p>
                </div>
              </div>
              <label>Angles</label>
              <div class="section-tools">
                <input
                  type="text"
                  [(ngModel)]="newDefaultAngleLabel"
                  name="newDefaultAngleLabel"
                  placeholder="e.g. Left Chest"
                />
                <button type="button" class="btn btn-ghost" (click)="addDefaultAngle()">Add angle</button>
              </div>
              <div class="angle-grid">
                @for (v of defaultAngles; track $index; let i = $index) {
                  <div class="angle-slot">
                    <input
                      class="angle-label"
                      type="text"
                      [(ngModel)]="v.label"
                      [name]="'dang' + i"
                    />
                    @if (v.src) {
                      @for (s of [shown(v.src)]; track s) {
                        <img class="pic" (load)="$any($event.target).classList.add('ok')" (error)="$any($event.target).classList.add('ok')" [src]="s" alt="" loading="lazy" decoding="async" />
                      }
                    } @else {
                      <div class="thumb-placeholder tall">Upload an angle image</div>
                    }
                    <div class="slot-actions">
                      <label class="btn btn-ghost file-btn">
                        Upload
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          (change)="onDefaultAngleImage($event, i)"
                        />
                      </label>
                      <button type="button" class="btn btn-ghost" (click)="v.src = ''">Clear</button>
                      <button type="button" class="btn btn-danger" (click)="defaultAngles.splice(i, 1)">
                        Delete
                      </button>
                    </div>
                    @if (uploadInfo(-1, 'view', i + 1); as u) {
                      <div class="slot-status" [class.is-failed]="u.status === 'failed'" role="status">
                        @if (u.status === 'waiting') {
                                Uploaded ✓ waiting for the rest of this colour
                              } @else if (u.status === 'uploading') {
                          {{ u.message ? u.message : u.progress && u.progress < 100 ? 'Uploading ' + u.progress + '%' : u.progress === 100 ? 'Sent ✓ the server is storing it…' : 'Waiting to upload…' }}
                          <span class="slot-bar"><i [style.width.%]="u.progress || 4"></i></span>
                        } @else {
                          Upload failed{{ u.message ? ': ' + u.message : '' }}
                          <button type="button" class="retry" (click)="retrySlot(-1, 'view', i)">Retry</button>
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            </section>
          }
        </div>
      </div>

      <div class="step-nav">
        <button type="button" class="btn btn-ghost" (click)="prevStep()" [disabled]="step() === 1">← Back</button>
        <span class="step-count">Step {{ step() }} of {{ steps.length }}</span>
        @if (step() === steps.length) {
          <button type="button" class="btn btn-gold" (click)="save()" [disabled]="busy() || !form.name.trim()">
            {{ saveLabel() }}
          </button>
        } @else {
          <button type="button" class="btn btn-gold" (click)="nextStep()">Next: {{ nextStepLabel() }} →</button>
        }
      </div>
    </div>

    @if (filterPickerOpen()) {
      <div class="modal-bg open" (click)="closeFilterPicker()">
        <div class="modal modal-filters" (click)="$event.stopPropagation()" role="dialog" aria-label="Select filters">
          <header>
            <h2>{{ filterTarget() === 'product' ? 'Select filters' : 'Filters for this colour' }}</h2>
            <button type="button" class="btn btn-ghost" (click)="closeFilterPicker()" aria-label="Close">×</button>
          </header>
          <div class="body fp-body">
            @if (filterTarget() === 'product') {
              <p class="fp-note">
                Tick as many as apply in each group. Only the filters set on the Filters page can be selected here. To add,
                remove or rename them, go to Home page → Filters.
                <button type="button" class="mini-link" (click)="goFilters()">Edit filters →</button>
              </p>
            } @else {
              <p class="fp-note">
                Tick as many as apply to this colour in each group, or add your own. A group with nothing ticked follows the
                product. Values you add are kept with the site settings and offered to the other colours.
              </p>
            }
            <div class="fp-grid">
              @for (g of pickerGroups(); track g.code) {
                <section class="fp-group">
                  <div class="fg-title">
                    {{ g.title }}
                    @if (g.hidden) { <span class="fp-tag fp-tag-off">hidden on shop</span> }
                  </div>
                  @if (g.options.length) {
                    <div class="fp-checks">
                      @for (o of g.options; track o) {
                        <label [class.on]="pickerChecked(g, o)">
                          <input
                            type="checkbox"
                            [checked]="pickerChecked(g, o)"
                            (change)="pickerToggle(g, o, $event)"
                          />
                          {{ o }}
                        </label>
                      }
                    </div>
                  } @else {
                    <p class="field-hint">No items yet.</p>
                  }
                  @if (filterTarget() !== 'product') {
                    <div class="fp-own">
                      <input
                        type="text"
                        maxlength="60"
                        placeholder="Add your own…"
                        [value]="ownDraft[g.code] || ''"
                        (input)="ownDraft[g.code] = $any($event.target).value"
                        (keydown.enter)="$event.preventDefault(); addOwnValue(g)"
                      />
                      <button type="button" class="btn btn-ghost" (click)="addOwnValue(g)">+ Add</button>
                    </div>
                  }
                </section>
              }
            </div>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn btn-ghost" (click)="closeFilterPicker()">Cancel</button>
            <button type="button" class="btn btn-gold" (click)="saveFilterPicker()">Save</button>
          </div>
        </div>
      </div>
    }

    @if (deleteConfirmOpen()) {
      <div class="modal-bg open" (click)="cancelDeleteConfirm()">
        <div class="modal modal-confirm" (click)="$event.stopPropagation()" role="dialog">
          <header>
            <h2>Delete product?</h2>
            <button type="button" class="btn btn-ghost" (click)="cancelDeleteConfirm()" aria-label="Close">×</button>
          </header>
          <div class="body">
            <p class="delete-copy">
              Do you want to delete <strong>{{ form.name || 'this product' }}</strong> and its variants?
            </p>
            <p class="field-hint">
              Yes permanently removes this product, all colour variants, and images from the database.
            </p>
            @if (formError()) {
              <div class="alert">{{ formError() }}</div>
            }
          </div>
          <div class="modal-actions">
            <button type="button" class="btn btn-ghost" (click)="cancelDeleteConfirm()" [disabled]="busy()">No</button>
            <button type="button" class="btn btn-danger" (click)="executeDelete()" [disabled]="busy()">
              {{ busy() ? 'Deleting…' : 'Yes' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    :host { display: block; }
    .editor { max-width: none; }

    .modal-bg {
      position: fixed; inset: 0; background: rgba(28, 31, 27, 0.45);
      display: flex; align-items: flex-start; justify-content: center;
      padding: 40px 16px; z-index: 50; overflow: auto;
    }
    .modal {
      width: 100%; max-width: 420px; background: #fff;
      border: 1px solid #e4e0d6; border-radius: 12px;
    }
    .modal header {
      padding: 16px 18px; border-bottom: 1px solid #e4e0d6;
      display: flex; justify-content: space-between; align-items: center;
    }
    .modal header h2 { font-size: 0.95rem; margin: 0; }
    .modal .body { padding: 18px; }
    .modal-actions {
      padding: 0 18px 18px; display: flex; justify-content: flex-end; gap: 8px;
    }
    .delete-copy { margin: 0 0 8px; font-size: 0.92rem; line-height: 1.45; }
    .field-hint { margin: 0; font-size: 0.72rem; color: #6b6f63; line-height: 1.4; }

    .page-kicker {
      font-size: 0.68rem; font-weight: 700; letter-spacing: 0.12em;
      text-transform: uppercase; color: #6b6f63; margin: 0 0 8px;
    }
    .page-kicker.sm { margin-bottom: 4px; }

    .topbar {
      display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap;
      margin-bottom: 20px; align-items: flex-start;
    }
    .crumb-heading {
      font-family: Montserrat, sans-serif; font-size: 1.75rem;
      letter-spacing: -0.02em; margin: 0; text-transform: none; font-weight: 700;
    }
    .crumb-link {
      background: none; border: 0; padding: 0; color: #3d4b37;
      font: inherit; font-weight: 700; cursor: pointer;
    }
    .crumb-sep { color: #6b6f63; font-weight: 600; }
    .crumb-current { color: #1c1f1b; }
    .lede { margin: 6px 0 0; color: #7a7f74; max-width: 56ch; }
    .toolbar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }

    .btn {
      border: 0; cursor: pointer; padding: 10px 14px; font-weight: 600;
      font-size: 0.8rem; border-radius: 8px; font-family: inherit;
      display: inline-flex; align-items: center; gap: 6px;
      background: #fff; color: #1c1f1b;
    }
    .btn-gold { background: #3d4b37; color: #fff; }
    .btn-ghost { background: #fff; border: 1px solid #e4e0d6; color: #1c1f1b; }
    .btn-danger { background: #f8e8e6; color: #8b3a2f; border: 1px solid #efd2cd; }
    .btn-full { width: 100%; justify-content: center; margin-top: 4px; }
    .btn-icon { padding: 8px 10px; width: 34px; justify-content: center; }
    .btn:disabled { opacity: 0.55; cursor: wait; }
    .file-btn { margin: 0; padding: 7px 10px; cursor: pointer; }

    .alert {
      background: #f8e8e6; color: #8b3a2f; padding: 12px 14px;
      border-radius: 8px; margin-bottom: 16px; font-size: 0.85rem;
    }
    .btn-retry { margin-left: 10px; padding: 4px 12px; font-size: 0.8rem; }
    .load-stage {
      display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
      background: #eef2ea; color: #3d4b37; padding: 10px 14px;
      border-radius: 8px; margin-bottom: 16px; font-size: 0.85rem; font-weight: 600;
    }
    .load-stage small { width: 100%; font-weight: 400; color: #5c6656; }
    .load-dot {
      width: 10px; height: 10px; border-radius: 50%; background: #3d4b37;
      animation: loadPulse 1s ease-in-out infinite;
    }
    @keyframes loadPulse { 0%, 100% { opacity: 0.25; } 50% { opacity: 1; } }
    /* A picture frame starts empty (soft grey) until its own picture has arrived: never the previous colour's. */
    img.pic { background: #ebe8e1; animation: picWait 1.4s ease-in-out infinite; }
    img.pic.ok { background: transparent; animation: none; }
    /* an empty frame says what it is doing */
    *:has(> img.pic:not(.ok):not([src=''])) { position: relative; }
    *:has(> img.pic:not(.ok):not([src='']))::after {
      content: 'Loading…'; position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
      font-size: 0.75rem; font-weight: 600; color: #6b7466; pointer-events: none;
    }
    .loading-note { display: flex; align-items: center; gap: 8px; color: #3d4b37; font-weight: 600; }
    .mini-load {
      display: inline-flex; align-items: center; gap: 5px; margin-left: auto;
      font-size: 0.7rem; font-weight: 600; color: #3d4b37;
    }
    .mini-load .load-dot { width: 7px; height: 7px; }
    .batch-line {
      margin: 6px 0 10px; padding: 8px 12px; border-radius: 8px;
      background: #eef2ea; color: #3d4b37; font-size: 0.82rem; font-weight: 600;
    }
    img.pic[src=''] { visibility: hidden; }
    @keyframes picWait { 0%, 100% { background-color: #ebe8e1; } 50% { background-color: #f4f2ed; } }

    .step-off { display: none !important; }
    .stepper-card {
      background: #fff; border: 1px solid #e4e0d6; border-radius: 12px;
      padding: 18px 20px 14px; margin-bottom: 20px; box-shadow: 0 1px 2px rgba(28, 31, 27, 0.04);
    }
    .stepper { list-style: none; margin: 0; padding: 0; display: flex; }
    .stepper li { flex: 1; position: relative; min-width: 0; }
    .stepper li::before {
      content: ''; position: absolute; top: 14px; right: 50%; width: 100%; height: 3px;
      background: #e4e0d6; border-radius: 2px;
    }
    .stepper li:first-child::before { display: none; }
    .stepper li.done::before, .stepper li.active::before { background: #3d4b37; }
    .st-btn {
      position: relative; z-index: 1; width: 100%; display: flex; flex-direction: column; align-items: center;
      gap: 8px; background: none; border: 0; padding: 0; cursor: pointer; font: inherit; color: #6b6f63;
    }
    .st-dot {
      width: 30px; height: 30px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
      background: #fff; border: 2px solid #e4e0d6; font-size: 0.78rem; font-weight: 700; color: #6b6f63;
      transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .st-label { font-size: 0.76rem; font-weight: 600; text-align: center; line-height: 1.2; }
    .stepper li.done .st-dot, .stepper li.active .st-dot { background: #3d4b37; border-color: #3d4b37; color: #fff; }
    .stepper li.active .st-dot { box-shadow: 0 0 0 4px #eef2ea; }
    .stepper li.active .st-label { color: #3d4b37; font-weight: 700; }
    .stepper li.done .st-label { color: #1c1f1b; }
    .st-btn:hover .st-dot { border-color: #3d4b37; }
    .st-btn:focus-visible { outline: 2px solid #3d4b37; outline-offset: 4px; border-radius: 6px; }

    .ch-title { display: flex; gap: 12px; align-items: center; min-width: 0; }
    .ch-title > div { min-width: 0; }
    .card-ico {
      width: 38px; height: 38px; border-radius: 10px; background: #eef2ea; color: #3d4b37;
      display: inline-flex; align-items: center; justify-content: center; flex: none;
    }
    .step-nav {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      margin-top: 20px; padding: 14px 18px; background: #fff; border: 1px solid #e4e0d6; border-radius: 12px;
    }
    .step-count { font-size: 0.78rem; color: #6b6f63; }
    .review-warn {
      background: #f8e8e6; color: #8b3a2f; padding: 10px 12px; border-radius: 8px;
      font-size: 0.82rem; margin: 0 0 12px; max-width: none;
    }
    .review-list { margin: 0; }
    .review-row {
      display: grid; grid-template-columns: 160px minmax(0, 1fr) auto; gap: 12px; align-items: baseline;
      padding: 10px 0; border-bottom: 1px solid #e4e0d6; font-size: 0.85rem;
    }
    .review-row:last-child { border-bottom: 0; }
    .review-row dt { color: #6b6f63; font-weight: 600; }
    .review-row dd { margin: 0; font-weight: 600; word-break: break-word; }
    .review-row dd.is-empty { color: #a8aba3; font-weight: 500; }

    .product-layout { display: flex; flex-direction: column; gap: 20px; }
    .product-top {
      display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 20px; align-items: start;
    }
    .product-main-top, .product-main { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
    .product-side {
      display: flex; flex-direction: column; gap: 14px;
      position: sticky; top: 20px; align-self: start;
      max-height: calc(100vh - 40px); overflow-y: auto; padding-bottom: 8px;
    }

    .ui-card {
      background: #fff; border: 1px solid #e4e0d6; border-radius: 12px;
      padding: 18px 20px; box-shadow: 0 1px 2px rgba(28, 31, 27, 0.04);
    }
    .ui-card.nested { padding: 14px; }
    .ui-card-h {
      display: flex; justify-content: space-between; align-items: flex-start;
      gap: 12px; margin-bottom: 16px; flex-wrap: wrap;
    }
    .ui-card-h.tight { margin-bottom: 10px; }
    .ui-card-h h2, .ui-card > h2.side-h, .side-h {
      font-family: Montserrat, sans-serif; font-size: 1rem; margin: 0;
      text-transform: none; letter-spacing: -0.01em;
    }
    .side-h { font-size: 0.92rem !important; }
    .ui-card-h p { margin: 4px 0 0; color: #6b6f63; font-size: 0.8rem; max-width: none; }
    .from-existing label { margin: 0 0 6px; }
    .from-existing select { margin: 0; min-width: 180px; }

    label {
      display: block; font-size: 0.7rem; font-weight: 700;
      letter-spacing: 0.04em; text-transform: uppercase; margin: 0 0 6px; color: #4a4e46;
    }
    input[type='text'], input[type='number'], select, textarea {
      width: 100%; padding: 11px 12px; border: 1px solid #e4e0d6;
      border-radius: 8px; background: #fff; margin-bottom: 12px; font: inherit; color: #1c1f1b;
    }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 12px; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 12px; }
    .row-gap { margin-top: 8px; }
    .filters-block { margin-top: 18px; padding-top: 14px; border-top: 1px solid #e4e0d6; }
    .filters-head { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
    .filters-head label { margin: 0; }
    .filters-btn { padding: 6px 12px; font-size: 0.78rem; }
    .filters-count {
      min-width: 18px; height: 18px; border-radius: 999px; background: #3d4b37; color: #fff;
      font-size: 0.68rem; display: inline-flex; align-items: center; justify-content: center; padding: 0 5px;
    }
    .filter-chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .fchip {
      display: inline-flex; gap: 6px; align-items: baseline; background: #eef2ea; color: #2f3b2a;
      border: 1px solid #d8e0d1; border-radius: 999px; padding: 4px 10px; font-size: 0.74rem;
    }
    .fchip b { font-weight: 700; }
    .modal.modal-filters { max-width: 680px; }
    .fp-body { max-height: min(56vh, 460px); overflow: auto; }
    .fp-note { margin: 0 0 14px; font-size: 0.76rem; color: #6b6f63; line-height: 1.5; }
    .fp-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 22px; }
    .fp-tag {
      font-size: 0.62rem; font-weight: 600; color: #6b6f63; background: #f1eee6; border-radius: 999px;
      padding: 1px 7px; margin-left: 6px;
    }
    .fp-tag-off { background: #f8ece9; color: #8b3a2f; }
    .fp-checks { display: flex; flex-direction: column; gap: 4px; }
    .fp-checks label {
      display: flex; align-items: center; gap: 8px; margin: 0; padding: 6px 8px; border-radius: 8px;
      font-size: 0.82rem; font-weight: 500; cursor: pointer; text-transform: none; letter-spacing: 0;
    }
    .fp-checks label:hover { background: #f5f3ef; }
    .fp-checks label.on { background: #eef2ea; }
    .fp-checks input { width: auto; margin: 0; accent-color: #3d4b37; }
    .fp-own { display: flex; gap: 6px; margin-top: 8px; }
    .fp-own input { flex: 1; min-width: 0; padding: 6px 9px; font-size: 0.78rem; }
    .fp-own .btn { padding: 6px 10px; font-size: 0.74rem; }
    @media (max-width: 620px) { .fp-grid { grid-template-columns: 1fr; } }
    .mini-link {
      border: 1px solid #d4cec0; background: #fff; color: #3d4b37; font: inherit; font-size: 0.72rem;
      font-weight: 600; padding: 3px 9px; border-radius: 999px; cursor: pointer; margin-left: 4px;
    }
    .mini-link:hover { background: #eef2ea; border-color: #3d4b37; }
    .filter-group { margin-bottom: 10px; }
    .fg-title { font-size: 0.78rem; font-weight: 700; margin-bottom: 6px; }
    .field-hint { margin: -6px 0 12px; color: #6b6f63; font-size: 0.74rem; max-width: none; }
    .req { color: #b33a2e; }
    .fn { color: #6b6f63; font-size: 0.82rem; margin: 0; max-width: none; }

    .checks {
      display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin: 0 0 12px;
    }
    .checks.checks-compact {
      grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
      gap: 6px;
    }
    .checks label {
      border: 1px solid #e4e0d6; border-radius: 6px;
      padding: 7px 28px 7px 30px; background: #fff; cursor: pointer; position: relative;
      min-width: 0; margin: 0; text-transform: none; letter-spacing: 0;
      font-size: 0.74rem; font-weight: 500; color: #1c1f1b; line-height: 1.25;
    }
    .checks label input {
      position: absolute; left: 8px; top: 50%; transform: translateY(-50%);
      width: 13px; height: 13px; margin: 0;
    }
    .checks label.ui-check-on {
      border-color: #3d4b37; background: #eef2ea;
    }
    .checks label.ui-check-on::after {
      content: '✓'; position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
      width: 16px; height: 16px; border-radius: 50%; background: #3d4b37; color: #fff;
      font-size: 0.62rem; display: flex; align-items: center; justify-content: center; font-weight: 700;
    }
    .priced-opts { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
    .priced-opt {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      border: 1px solid #e4e0d6; border-radius: 6px; background: #fff; padding: 6px 8px 6px 10px;
    }
    .priced-opt.on { border-color: #3d4b37; background: #eef2ea; }
    .priced-opt-check {
      display: flex; align-items: center; gap: 8px; margin: 0; cursor: pointer;
      text-transform: none; letter-spacing: 0; font-size: 0.74rem; font-weight: 500; color: #1c1f1b;
      flex: 1; min-width: 0;
    }
    .priced-opt-check input { width: 13px; height: 13px; margin: 0; flex: none; accent-color: #3d4b37; }
    .addon-mini {
      display: inline-flex; align-items: center; gap: 3px; margin: 0; flex: none;
      font-size: 0.62rem; font-weight: 700; letter-spacing: 0; text-transform: none; color: #6b6f63;
    }
    .addon-mini span { flex: none; }
    .addon-mini input {
      width: 52px; margin: 0; padding: 4px 5px; font-size: 0.72rem; border-radius: 4px;
      border: 1px solid #d4cec0; background: #fff; text-align: right;
      -moz-appearance: textfield; appearance: textfield;
    }
    .addon-mini input::-webkit-outer-spin-button,
    .addon-mini input::-webkit-inner-spin-button { -webkit-appearance: none; }
    .gsm-row { display: flex; align-items: flex-start; gap: 8px; }
    .gsm-row select { flex: 1; min-width: 0; margin-bottom: 12px; }
    .gsm-row .addon-mini { margin-top: 8px; }
    .checks label.style-opt {
      padding-right: 44px;
      display: flex; align-items: center; gap: 4px;
    }
    .checks label.style-opt span { flex: 1; min-width: 0; }
    .style-opt-del {
      position: absolute; right: 22px; top: 50%; transform: translateY(-50%);
      width: 18px; height: 18px; border: 0; background: transparent; color: #8a867c;
      font-size: 1rem; line-height: 1; cursor: pointer; padding: 0; border-radius: 4px;
    }
    .style-opt-del:hover { color: #8b3a2f; background: #f8e8e6; }
    .style-add-row {
      display: flex; gap: 8px; align-items: center; margin: 0 0 8px;
    }
    .style-add-row input { flex: 1; margin: 0; }
    .style-add-row .btn { flex: none; margin: 0; }
    .field-hint.is-error { color: #8b3a2f; }

    .attr-row {
      display: grid; grid-template-columns: 1fr 1fr auto; gap: 8px; margin-bottom: 8px; align-items: end;
    }
    .attr-row .btn { margin-bottom: 12px; }
    .section-tools {
      display: flex; gap: 8px; align-items: center; margin: 0 0 12px; flex-wrap: wrap;
    }
    .section-tools input { margin: 0; min-width: 160px; width: auto; }

    .preview-img-wrap {
      background: #eceae4; border-radius: 10px; aspect-ratio: 1;
      display: flex; align-items: center; justify-content: center; overflow: hidden;
      margin-bottom: 12px;
    }
    .preview-img-wrap.is-empty,
    .lp-stage.is-empty {
      padding: 16px;
      text-align: center;
    }
    .preview-img-wrap img { width: 100%; height: 100%; object-fit: contain; }
    .preview-empty {
      color: #6b6f63;
      font-size: 0.78rem;
      line-height: 1.4;
      max-width: 18ch;
    }
    .thumb-placeholder {
      width: 72px;
      height: 72px;
      border-radius: 8px;
      border: 1px dashed #cfc8ba;
      background: #f4f1ea;
      color: #8a867c;
      font-size: 0.65rem;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 6px;
      flex: none;
    }
    .thumb-placeholder.tall {
      width: 100%;
      height: auto;
      aspect-ratio: 1;
      margin-bottom: 6px;
    }
    .thumb-empty {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
      font-size: 0.58rem;
      color: #8a867c;
      background: #eceae4;
    }
    .preview-name { font-weight: 700; font-size: 0.95rem; margin: 0 0 2px; }
    .preview-sub { color: #6b6f63; font-size: 0.78rem; margin: 0 0 10px; max-width: none; }
    .status {
      display: inline-block; padding: 4px 10px; border-radius: 999px;
      font-size: 0.72rem; font-weight: 700;
    }
    .status.live { background: #e7f0e4; color: #2f6b3c; }
    .status.hidden-status { background: #f0eee8; color: #6b6f63; }

    .checklist { list-style: none; margin: 0; padding: 0; }
    .checklist li {
      display: grid; grid-template-columns: 22px 1fr auto; gap: 10px; align-items: start;
      padding: 12px 0; border-bottom: 1px solid #e4e0d6; font-size: 0.85rem; font-weight: 650;
    }
    .checklist li:last-child { border-bottom: 0; }
    .checklist .ck {
      width: 22px; height: 22px; border-radius: 50%; background: #e7f0e4; color: #2f6b3c;
      display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
      font-size: 0.7rem; margin-top: 2px;
    }
    .checklist .ck-body { min-width: 0; }
    .checklist .ck-body small {
      display: block; font-weight: 500; color: #6b6f63; font-size: 0.72rem; margin-top: 2px;
    }
    .ck-edit {
      background: none; border: 0; color: #3d4b37;
      font-size: 0.75rem; font-weight: 700; cursor: pointer; padding: 4px 0;
    }
    .meta-soft { color: #6b6f63; font-size: 0.74rem; line-height: 1.5; margin: 4px 0 0; max-width: none; }
    .dot-live {
      display: inline-block; width: 8px; height: 8px; border-radius: 50%;
      background: #2f6b3c; margin-right: 6px; vertical-align: middle;
    }

    .tax-card .side-h { margin: 0; }
    .tax-head { margin-bottom: 12px; }
    .tax-sub {
      margin: 4px 0 0; color: #6b6f63; font-size: 0.74rem; max-width: none; line-height: 1.4;
    }
    .tax-list {
      border: 1px solid #e4e0d6; border-radius: 8px; max-height: 200px; overflow-y: auto;
      padding: 6px; background: #faf9f6; margin-bottom: 10px;
    }
    .tax-item {
      display: flex; align-items: center; gap: 8px;
      margin: 0; padding: 7px 10px; cursor: pointer; border-radius: 6px;
      text-transform: none; letter-spacing: 0; font-size: 0.82rem; font-weight: 550;
      color: #1c1f1b;
    }
    .tax-item:hover { background: #fff; }
    .tax-item.is-on { background: #eef2ea; color: #3d4b37; font-weight: 650; }
    .tax-item.is-root { font-weight: 650; }
    .tax-item input { margin: 0; width: 14px; height: 14px; flex: none; accent-color: #3d4b37; }
    .tax-branch {
      color: #a8aba3; font-size: 0.7rem; flex: none; width: 12px; line-height: 1;
    }
    .tax-name { min-width: 0; }
    .tax-add-link {
      background: none; border: 0; color: #3d4b37; font-size: 0.8rem;
      font-weight: 700; cursor: pointer; padding: 0; margin: 0;
    }
    .tax-add-form {
      margin-top: 10px; padding-top: 12px; border-top: 1px solid #e4e0d6;
    }
    .tax-add-title {
      display: flex; justify-content: space-between; align-items: center;
      margin-bottom: 10px;
    }
    .tax-add-title strong { font-size: 0.82rem; }
    .tax-cancel {
      background: none; border: 0; color: #6b6f63; font-size: 0.75rem;
      font-weight: 650; cursor: pointer; padding: 0;
    }
    .tax-add-form label { margin-top: 2px; }
    .tax-add-form input,
    .tax-add-form select { margin-bottom: 10px; }
    .tax-msg { margin: 8px 0 0; font-size: 0.75rem; color: #2f6b3c; max-width: none; }
    .tax-msg.is-error { color: #8b3a2f; }

    .lp-stage {
      background: #eceae4; border-radius: 12px; aspect-ratio: 1; max-height: 280px;
      display: flex; align-items: center; justify-content: center; overflow: hidden; margin: 10px 0;
    }
    .lp-stage img { width: 100%; height: 100%; object-fit: contain; }
    .lp-tabs { display: flex; gap: 12px; margin: 0 0 10px; flex-wrap: wrap; }
    .lp-tabs button {
      background: none; border: 0; border-bottom: 2px solid transparent; padding: 4px 0;
      font-size: 0.78rem; font-weight: 700; color: #6b6f63; cursor: pointer;
    }
    .lp-tabs button.is-on { color: #1c1f1b; border-bottom-color: #1c1f1b; }
    .lp-thumbs { display: flex; gap: 8px; flex-wrap: wrap; }
    .lp-thumbs button {
      width: 64px; padding: 0; border: 1px solid #e4e0d6;
      border-radius: 8px; overflow: hidden; background: #fff; cursor: pointer;
      display: flex; flex-direction: column; font: inherit; color: inherit;
    }
    .lp-thumbs button.is-on { border-color: #1c1f1b; box-shadow: 0 0 0 1px #1c1f1b; }
    .lp-thumbs img { width: 100%; height: 58px; object-fit: contain; display: block; background: #f7f5f0; }
    .lp-thumbs .thumb-empty {
      display: grid; place-items: center; height: 58px; font-size: 0.62rem; color: #8a867c;
      background: #f7f5f0;
    }
    .lp-thumb-label {
      display: block; text-align: center; font-size: 0.62rem; font-weight: 700;
      letter-spacing: 0.03em; text-transform: uppercase; color: #6b6f63;
      padding: 3px 2px 4px; border-top: 1px solid #e4e0d6; line-height: 1.15;
    }
    .lp-thumbs button.is-on .lp-thumb-label { color: #1c1f1b; }

    #cardVariants { min-height: 640px; padding: 22px 24px 28px; }
    .variants-add-btn { flex-shrink: 0; align-self: flex-start; margin-top: 4px; }
    .variants-workspace {
      display: grid; grid-template-columns: minmax(0, 1fr) minmax(220px, 280px);
      gap: 20px; align-items: start;
    }
    .variants-center, .variants-right { min-width: 0; display: flex; flex-direction: column; gap: 14px; }
    .variants-list-card { background: #fff; }
    .swatch-card { background: #fff; }
    .swatch-full {
      width: 100%; border-radius: 10px; background: #fff; border: 1px solid #ece8de; overflow: hidden; margin-bottom: 10px;
      display: flex; align-items: center; justify-content: center;
    }
    .swatch-full img { width: 100%; height: auto; display: block; }
    .swatch-full.is-empty { aspect-ratio: 4 / 5; color: #8a867c; font-size: 0.78rem; }
    .swatch-actions { display: flex; gap: 8px; margin-bottom: 12px; }
    .pick-grid {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); gap: 6px;
      max-height: 150px; overflow: auto; padding: 2px;
    }
    .pick-grid button {
      border: 1px solid #e4e0d6; border-radius: 8px; padding: 0; overflow: hidden; background: #fff; cursor: pointer;
    }
    .pick-grid button.is-on { border-color: #3d4b37; box-shadow: 0 0 0 2px rgba(61, 75, 55, 0.25); }
    .pick-grid img { width: 100%; aspect-ratio: 1; object-fit: contain; display: block; background: #fff; }
    .variants-empty { min-height: 120px; display: flex; align-items: center; }

    .hex-row { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
    .hex-row input[type='text'] { flex: 1; margin: 0; }
    .hex-row-wrap { position: relative; flex-wrap: wrap; }
    .hex-picker-btn {
      position: relative;
      width: 40px;
      height: 40px;
      flex-shrink: 0;
      margin: 0;
      padding: 5px;
      box-sizing: border-box;
      border: 1px solid #d8d4cb;
      border-radius: 10px;
      background: #fff;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .hex-picker-btn:hover { border-color: #c9d6c0; }
    .hex-picker-face {
      display: block;
      width: 100%;
      height: 100%;
      border-radius: 3px;
      border: 1px solid rgba(0,0,0,.18);
      background: conic-gradient(
        from -90deg,
        #ffd400 0deg,
        #ff8a00 40deg,
        #ff2d2d 80deg,
        #ff2db8 120deg,
        #7a2dff 160deg,
        #2d6bff 200deg,
        #00c2ff 240deg,
        #00d56a 280deg,
        #a8e000 320deg,
        #ffd400 360deg
      );
      pointer-events: none;
    }
    .hex-picker-face.is-solid {
      border-radius: 3px;
    }
    .hex-picker {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      opacity: 0;
      cursor: pointer;
      border: 0;
    }
    .color-presets {
      display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px;
    }
    .tones-block { margin: 0 0 12px; }
    .tones-hint { font-weight: 500; font-size: 0.72rem; color: #7a7f74; margin-left: 6px; }
    .specs-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 12px; margin-top: 8px; }
    .specs-grid .wide { grid-column: 1 / -1; }
    .specs-grid label { font-size: 0.64rem; }
    @media (max-width: 900px) { .specs-grid { grid-template-columns: 1fr 1fr; } }
    @media (max-width: 560px) { .specs-grid { grid-template-columns: 1fr; } }
    .tone-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .tone-chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 6px 3px 3px; border: 1px solid #d8d4cb; border-radius: 12px; background: #fff; }
    .tone-chip .hex-picker-btn { width: 32px; height: 32px; padding: 3px; border-radius: 9px; }
    .tone-chip .tone-hex { width: 92px; flex: none; margin: 0; padding: 6px 8px; font-size: 0.8rem; }
    .tone-x { border: 0; background: transparent; cursor: pointer; font-size: 1.1rem; line-height: 1; color: #7a7f74; padding: 2px 4px; }
    .tone-x:hover { color: #b3261e; }
    .tone-add { padding: 7px 12px; font-size: 0.78rem; }
    .tone-preview-row { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
    .tone-preview { width: 28px; height: 28px; border-radius: 50%; border: 1px solid rgba(0, 0, 0, 0.2); display: inline-block; }
    .color-preset {
      width: 32px; height: 32px; padding: 4px; box-sizing: border-box;
      border-radius: 8px; border: 1px solid #d8d4cb; cursor: pointer;
      background-color: #ccc;
      background-clip: content-box;
    }
    .color-preset.on {
      outline: 2px solid #3d4b37;
      outline-offset: 1px;
    }

    .variant-pick-list { display: flex; flex-direction: column; gap: 8px; }
    .variant-list-item {
      display: flex; align-items: center; gap: 10px; width: 100%;
      padding: 10px 12px; border: 1px solid #e4e0d6; border-radius: 10px;
      background: #fff; cursor: pointer; text-align: left; font: inherit; color: inherit;
    }
    .variant-list-item.is-on { background: #eef2ea; border-color: #c9d6c0; }
    .variant-list-swatch {
      width: 18px; height: 18px; border-radius: 50%; border: 1px solid rgba(0,0,0,.12); flex-shrink: 0;
    }
    .variant-list-meta { flex: 1; min-width: 0; }
    .variant-list-meta strong { display: block; font-size: 0.85rem; }
    .variant-list-meta span { font-size: 0.72rem; color: #6b6f63; }

    .variant-bulk-bar {
      display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
      padding: 10px 12px; border: 1px solid #e4e0d6; border-radius: 10px; background: #fcfbf9;
    }
    .variant-bulk-bar input, .variant-bulk-bar select {
      width: auto; min-width: 110px; margin: 0; padding: 7px 8px;
    }
    .variant-bulk-bar .btn { padding: 7px 10px; }
    .variant-bulk-count { font-size: 0.78rem; font-weight: 600; margin-right: 4px; }

    .color-block {
      border: 1px solid #e4e0d6; border-radius: 12px;
      padding: 20px 22px 24px; margin: 0; background: #fff; min-height: 520px;
    }
    .color-block.is-picked { box-shadow: inset 3px 0 0 #3d4b37; }
    .variant-h { font-size: 0.95rem !important; margin: 0; }
    .variant-sub { margin: 4px 0 0; color: #6b6f63; font-size: 0.78rem; max-width: none; }
    .mini-check {
      display: inline-flex; align-items: center; gap: 6px;
      text-transform: none; letter-spacing: 0; font-size: 0.8rem; font-weight: 600;
      margin: 0; cursor: pointer;
    }
    .angles-head { margin: 8px 0 10px; }

    .thumb-row { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; }
    .thumb-row img {
      width: 72px; height: 72px; object-fit: contain; background: #fff; border: 1px solid #d4cec0;
    }
    .thumb-row .btn { margin-right: 4px; }

    .angle-grid {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 12px;
    }
    .angle-slot {
      border: 1px dashed #d4cec0; padding: 8px; background: #faf9f6; border-radius: 10px; min-height: 140px;
    }
    .angle-slot.is-main { border-style: solid; border-color: #3d4b37; }
    .angle-slot .slot-tag {
      display: inline-block; margin: 0 0 6px; padding: 2px 8px; border-radius: 999px;
      background: #3d4b37; color: #fff; font: 700 0.58rem Montserrat, sans-serif;
      letter-spacing: 0.08em; text-transform: uppercase;
    }
    .angles-note { margin: 0 0 8px; }
    .angle-slot .angle-label {
      font-size: 0.62rem; margin: 0 0 6px; font-family: Montserrat, sans-serif;
      letter-spacing: 0.06em; text-transform: uppercase; font-weight: 700;
      width: 100%; padding: 6px 8px;
    }
    .angle-slot img {
      width: 100%; aspect-ratio: 4 / 5; object-fit: contain; background: #fff; border: 1px solid #ece8de;
      border-radius: 6px; display: block; margin-bottom: 6px;
    }
    .slot-actions { display: flex; gap: 4px; flex-wrap: wrap; }
    .slot-status { margin-top: 6px; font-size: 0.72rem; color: #3d4b37; }
    .slot-status.is-failed { color: #8b3a2f; }
    .slot-status .slot-bar { display: block; height: 3px; margin-top: 4px; border-radius: 3px; background: #dfe4d8; overflow: hidden; }
    .slot-status .slot-bar i { display: block; height: 100%; background: #3d4b37; border-radius: 3px; transition: width 0.25s ease; }
    .slot-status .retry { border: 0; background: none; padding: 0; margin-left: 4px; font: inherit; font-weight: 700; color: inherit; text-decoration: underline; cursor: pointer; }
    .hex-notice { margin: 0 0 12px; padding: 10px 12px; background: #fff7e0; border: 1px solid #f0dca0; border-radius: 8px; font-size: 0.78rem; line-height: 1.45; }
    .slot-actions .btn { padding: 6px 8px; }

    @media (max-width: 1100px) {
      .product-top { grid-template-columns: 1fr; }
      .product-side { position: static; max-height: none; overflow: visible; }
      .variants-workspace { grid-template-columns: 1fr; }
      .grid-3 { grid-template-columns: 1fr 1fr; }
    }
    @media (max-width: 700px) {
      .grid-2, .grid-3, .checks, .attr-row { grid-template-columns: 1fr; }
      .angle-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
  `,
})
export class AdminProductEditorComponent implements OnChanges {
  readonly catalog = inject(CatalogService);
  private readonly auth = inject(AuthService);
  private readonly cleanup = inject(ProductCleanupService);
  private readonly host = inject(ElementRef<HTMLElement>);

  @Input() productId: string | null = null;
  /** Step to open an existing product on (2 = Details & Pricing, from Products → Pricing). */
  @Input() startStep = 1;
  @Input() collections: Category[] = [];
  @Input() existingProducts: Product[] = [];
  @Input() categoryId: string | null = null;
  @Input() categoryName = '';
  @Input() lockCategory = false;
  @Input() startStandalone = false;
  @Input() apparelRootId: string | null = null;

  @Output() cancel = new EventEmitter<void>();
  @Output() saved = new EventEmitter<Product>();
  @Output() deleted = new EventEmitter<void>();
  @Output() categoriesChanged = new EventEmitter<void>();
  /** Asks the admin shell to open Home page → Filters. */
  @Output() openFilters = new EventEmitter<void>();
  /** Asks the admin shell to open Products → Pricing (shared pricing settings). */
  @Output() openPricing = new EventEmitter<void>();

  /** Set after first successful create so retries update instead of duplicating. */
  persistedId: string | null = null;

  readonly templates = TEMPLATES;
  readonly materials = MATERIALS;
  readonly genders = GENDERS;
  readonly fits = FITS;
  readonly decorations = DECORATIONS;
  private ensuringDesignerAttrs = false;
  readonly sustainability = SUSTAINABILITY;
  readonly priceRanges = PRICE_RANGES;
  readonly colorPresets = COLOR_PRESETS;

  readonly steps = [
    { n: 1, label: 'Basic Information' },
    { n: 2, label: 'Details & Pricing' },
    { n: 3, label: 'Decoration' },
    { n: 4, label: 'Colours & Media' },
    { n: 5, label: 'Review' },
  ];
  readonly step = signal(1);

  readonly busy = signal(false);
  readonly formError = signal('');
  /** True while a product takes more than 5 s to arrive (big products are slow on the server). */
  readonly slowLoad = signal(false);
  private slowLoadTimer?: ReturnType<typeof setTimeout>;
  /** What the step-by-step product load is doing now ('' when done). */
  readonly loadStage = signal('');
  /** Colours whose pictures have not arrived yet while a product opens. */
  readonly loadingRows = signal(new Set<ColorFormRow>());
  isColourLoading(c: ColorFormRow | null | undefined): boolean {
    return !!c && this.loadingRows().has(c);
  }
  /** The product could not be loaded: Save stays locked and "Try again" shows. */
  readonly loadFailed = signal(false);
  private loadSeq = 0;
  private lastLoad: { id: string; asClone: boolean } | null = null;
  readonly deleteConfirmOpen = signal(false);
  readonly focusedIndex = signal(0);
  /** Shown when blank / unreadable colour codes were filled in automatically. */
  readonly hexNotice = signal('');
  /** Upload progress per image slot ("colourIndex:role:sortOrder"); -1 = product-level images. */
  readonly uploadState = signal<Record<string, UploadSlotState>>({});
  /** Up to three uploads at a time; the same slot is never sent twice at once. */
  // photos go up side by side: six at once (the browser's own limit per server)
  private readonly gate = new UploadGate(6);
  /** Upload batches, one per colour (see the upload sequence). */
  private readonly batches = new Map<ColorFormRow, ColourBatch>();
  /** The line under a colour's photos while its batch runs, by colour id. */
  readonly batchText = signal(new Map<ColorFormRow, string>());
  /** Colours in their finishing step right now. */
  private readonly finishing = new Set<Promise<unknown>>();
  private readonly slotJobs = new Map<string, Promise<void>>();
  /** What the Save button says while it works ("" = plain "Saving…"). */
  readonly saveNote = signal('');
  /** Ids of the images the product has on the server, so a new upload can be told apart without asking again. */
  private knownImageIds = new Set<string>();
  /** Photos just uploaded from this computer, by their new server URL: shown instead of downloading them again. */
  private readonly localPreview = new Map<string, string>();
  readonly liveAngleIndex = signal(0);
  readonly showAddCategory = signal(false);
  readonly showAddBrand = signal(false);
  readonly categoryMsg = signal('');
  readonly brandMsg = signal('');
  readonly categoryError = signal(false);
  readonly brandError = signal(false);
  readonly categoryRows = signal<CategoryTreeRow[]>([]);
  readonly brandList = signal<ProductTag[]>([]);
  readonly apparelRootLabel = signal('Apparel');
  readonly attrDefs = signal<AttributeDefinition[]>([]);
  /** Filters added on the Filters page (the built-in ones have their own fields above). */
  readonly customFilters = computed(() => customFilterDefinitions(this.attrDefs()));
  /** Ticked items per added filter, keyed by attribute code. */
  customFilterValues: Record<string, string[]> = {};
  /** Ticks of Material and Gender beyond the first (the product's own attribute holds one): kept in the site settings. */
  productExtras: Record<string, string[]> = {};
  private readonly site = inject(SiteSettingsService);
  private readonly variantFilters = inject(VariantFiltersService);
  private readonly colourTones = inject(ColourTonesService);

  readonly filterPickerOpen = signal(false);
  /** What the popup is editing: the product, or one colour (its index). */
  readonly filterTarget = signal<'product' | number>('product');
  /** Working copy edited in the popup (ticked values by filter code); copied back only when Save is pressed. */
  filterDraft: Record<string, string[]> = {};
  /** What is typed in the "add your own" boxes, by filter code. */
  ownDraft: Record<string, string> = {};
  /** Values added in the popup this time, offered in their group until it closes. */
  private readonly ownOptions = signal<Record<string, string[]>>({});

  /**
   * Every filter that can be picked: the existing three, then the ones added on the Filters page. For a
   * colour also Fit, Sleeve and Style, and the values other colours added.
   */
  readonly pickerGroups = computed((): PickerGroup[] => {
    const defs = this.attrDefs();
    const hidden = this.site.settings().hiddenFilters;
    const forColour = this.filterTarget() !== 'product';
    const added = this.ownOptions();
    const group = (code: string, title: string, options: string[]): PickerGroup => ({
      code,
      title,
      hidden: hidden.includes(code),
      options: forColour
        ? this.uniqueLabels([...options, ...this.variantFilters.extraOptions(code), ...(added[code] || [])])
        : options,
    });
    const builtin = BUILTIN_FILTERS.map((b) =>
      group(b.code, b.title, filterOptionLabels(defs.find((d) => d.code === b.code))),
    );
    const extra = forColour
      ? EXTRA_FILTER_GROUPS.map((e) => group(e.code, e.title, this.attrOptionLabels(e.code)))
      : [];
    const custom = customFilterDefinitions(defs).map((d) => group(d.code, d.name, filterOptionLabels(d)));
    return [...builtin, ...extra, ...custom];
  });
  readonly sizeOptions = signal<CatalogSize[]>([]);
  readonly styleOptsBusy = signal(false);
  readonly styleOptsMsg = signal('');
  readonly styleOptsError = signal(false);

  standalone = false;
  slugTouched = false;
  cloneFromId = '';
  selectedCategoryIds: string[] = [];
  selectedBrandIds: string[] = [];
  otherTagIds: string[] = [];
  selectedSizeIds: string[] = [];
  newCategoryName = '';
  newCategoryParentId = '';
  newBrandName = '';
  colors: ColorFormRow[] = [];
  extraAttrs: ExtraAttr[] = [];
  /** Per-service add-on unit prices keyed as `kind:Label` (e.g. decoration:DTG Printing). */
  serviceAddOns: Record<string, number> = {};
  /** Written specifications (fabric, composition, care…), saved in the product_specs attribute. */
  specs: ProductSpecs = emptySpecs();
  readonly specFields = SPEC_FIELDS;
  defaultAngles: AngleSlot[] = DEFAULT_ANGLES.map((label) => ({
    label,
    angle: label.toLowerCase(),
    src: '',
  }));

  newVariantName = '';
  newVariantHex = '#1a1a1a';
  newStyleOption = '';
  newAngleLabel = '';
  newDefaultAngleLabel = '';
  bulkPrice = '';

  form = this.emptyForm();
  private loadedProductId: string | null | undefined = undefined;
  /** Which product this editor was opened for ('new' for a new one); set once per product. */
  private openedFor: string | undefined;
  private brandsLoaded = false;
  private categoriesLoaded = false;
  private attrsLoaded = false;
  private sizesLoaded = false;
  /** Last loaded product — used to rehydrate attrs after attribute defs arrive. */
  private pendingAttrProduct: Product | null = null;
  /** True while a product GET is in flight — blocks colour PATCH races. */
  private productLoadInFlight = false;

  ngOnChanges() {
    this.loadCategoryTree();
    this.loadBrands();
    this.loadAttrDefs();
    this.loadSizes();
    const incomingCategory = this.categoryId || '';
    // Only (re)start when a different product is asked for. Other inputs (the product list,
    // categories) change in the background and must never reset or reload what is being edited.
    const want = this.productId || 'new';
    if (this.openedFor === want) return;
    const previous = this.openedFor;
    this.openedFor = want;
    // The product this editor just created now has its id: it is the same product, nothing to reload.
    if (this.productId && previous === 'new' && this.productId === this.persistedId) return;
    if (this.productId) {
      if (this.loadedProductId !== this.productId) {
        this.step.set(Math.min(this.steps.length, Math.max(1, this.startStep || 1)));
        this.loadedProductId = this.productId;
        this.persistedId = this.productId;
        this.loadProduct(this.productId);
      }
    } else {
      this.step.set(1);
      this.loadedProductId = null;
      this.persistedId = null;
      this.resetNew();
      if (incomingCategory) {
        this.form.categoryId = incomingCategory;
        this.selectedCategoryIds = [incomingCategory];
        this.standalone = false;
      }
    }
  }

  categoryOptions(): CategoryTreeRow[] {
    return this.categoryRows();
  }

  indentLabel(depth: number): string {
    return depth > 0 ? `${'—'.repeat(depth)} ` : '';
  }

  isCategorySelected(id: string): boolean {
    return this.selectedCategoryIds.includes(id);
  }

  isBrandSelected(id: string): boolean {
    return this.selectedBrandIds.includes(id);
  }

  toggleCategory(id: string, event: Event) {
    if (this.lockCategory && id === this.categoryId) {
      (event.target as HTMLInputElement).checked = true;
      return;
    }
    const on = (event.target as HTMLInputElement).checked;
    if (on) {
      if (!this.selectedCategoryIds.includes(id)) {
        this.selectedCategoryIds = [...this.selectedCategoryIds, id];
      }
    } else {
      this.selectedCategoryIds = this.selectedCategoryIds.filter((x) => x !== id);
    }
    this.syncPrimaryCategory();
  }

  toggleBrand(id: string, event: Event) {
    const on = (event.target as HTMLInputElement).checked;
    if (on) {
      if (!this.selectedBrandIds.includes(id)) {
        this.selectedBrandIds = [...this.selectedBrandIds, id];
      }
    } else {
      this.selectedBrandIds = this.selectedBrandIds.filter((x) => x !== id);
    }
  }

  previewCategoryLabel(): string {
    if (this.categoryName && this.selectedCategoryIds.length <= 1) {
      return this.categoryName;
    }
    const names = this.selectedCategoryIds
      .map((id) => this.categoryRows().find((c) => c.id === id)?.name)
      .filter(Boolean) as string[];
    if (!names.length) return 'Extra product';
    if (names.length === 1) return names[0];
    return `${names[0]} +${names.length - 1}`;
  }

  openAddCategory() {
    this.categoryMsg.set('');
    this.categoryError.set(false);
    this.newCategoryParentId = this.apparelRootId || '';
    this.showAddCategory.set(true);
  }

  addCategory() {
    const name = this.newCategoryName.trim();
    if (!name) return;
    this.busy.set(true);
    this.categoryMsg.set('');
    this.categoryError.set(false);
    const parentId = this.newCategoryParentId || this.apparelRootId || undefined;
    this.catalog
      .createCategory({
        name,
        parentId,
        isActive: true,
      })
      .subscribe({
        next: (created) => {
          this.busy.set(false);
          if (!this.selectedCategoryIds.includes(created.id)) {
            this.selectedCategoryIds = [...this.selectedCategoryIds, created.id];
          }
          this.syncPrimaryCategory();
          this.newCategoryName = '';
          this.newCategoryParentId = this.apparelRootId || '';
          this.showAddCategory.set(false);
          this.categoryMsg.set(`Added “${created.name}”`);
          this.categoryError.set(false);
          this.categoriesLoaded = false;
          this.loadCategoryTree(true);
          this.categoriesChanged.emit();
        },
        error: (err) => {
          this.busy.set(false);
          this.categoryError.set(true);
          this.categoryMsg.set(this.apiErrorMessage(err, 'Could not add category'));
        },
      });
  }

  addBrand() {
    const name = this.newBrandName.trim();
    if (!name) return;
    this.busy.set(true);
    this.brandMsg.set('');
    this.brandError.set(false);
    this.catalog.createBrand(name).subscribe({
      next: (created) => {
        this.busy.set(false);
        this.brandList.update((list) =>
          [...list, created].sort((a, b) => a.name.localeCompare(b.name)),
        );
        this.selectedBrandIds = this.selectedBrandIds.includes(created.id)
          ? this.selectedBrandIds
          : [...this.selectedBrandIds, created.id];
        this.newBrandName = '';
        this.showAddBrand.set(false);
        this.brandMsg.set(`Added “${created.name}”`);
        this.brandError.set(false);
      },
      error: (err) => {
        this.busy.set(false);
        this.brandError.set(true);
        this.brandMsg.set(this.apiErrorMessage(err, 'Could not add brand'));
      },
    });
  }

  focusedColor(): ColorFormRow | null {
    return this.colors[this.focusedIndex()] || null;
  }

  focusedViews(): AngleSlot[] {
    return this.focusedColor()?.views || [];
  }

  selectedCount(): number {
    return this.colors.filter((c) => c.selected).length;
  }

  /**
   * Display-only: the first slot is the main window. Until it has a photo of its own it shows
   * the variant's card image. (Nothing is saved for it: card and main window stay separate.)
   */
  slotSrc(c: ColorFormRow | undefined | null, index: number, v: AngleSlot): string {
    const own = v.src?.trim();
    if (own) return own;
    return index === 0 && c ? c.cardImage?.trim() || '' : '';
  }

  /** The variant's main window image: its first angle, else its card image. */
  private mainWindowSrc(c: ColorFormRow | null | undefined): string {
    return c?.views[0]?.src?.trim() || c?.cardImage?.trim() || '';
  }

  /** The colour's picture on the products page: its main image (first web shoot photo), else its colour image or first angle. */
  previewUrl(): string {
    const c = this.focusedColor();
    const fromVariant = c?.webShoot[0]?.url?.trim() || c?.cardImage?.trim() || c?.views[0]?.src?.trim() || '';
    if (fromVariant) return fromVariant;
    const fromDefaultAngle = this.defaultAngles[0]?.src?.trim() || '';
    if (fromDefaultAngle) return fromDefaultAngle;
    // Only an added angle is left: better than a blank, but never ahead of a colour image.
    return (
      c?.views.find((v) => v.src?.trim())?.src ||
      this.defaultAngles.find((v) => v.src?.trim())?.src ||
      ''
    );
  }

  /** The main window: the chosen angle's photo; an angle with none shows the main window image. */
  livePreviewSrc(): string {
    const views = this.focusedViews();
    const own = views[this.liveAngleIndex()]?.src?.trim();
    if (own) return own;
    return this.mainWindowSrc(this.focusedColor()) || this.previewUrl();
  }

  attrOptionLabels(code: string): string[] {
    const fromApi =
      this.attrDefs()
        .find((d) => d.code === code)
        ?.options?.slice()
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .map((o) => o.label)
        .filter(Boolean) || [];
    if (fromApi.length) return fromApi;
    // Material, Gender and Sustainability are filters: only what is set on the Filters page
    // is offered, with no built-in fallback list.
    if (code === 'material' || code === 'gender' || code === 'sustainability') return [];
    if (code === 'fit') return [...this.fits];
    if (code === 'sleeve') return ['Short', 'Long'];
    if (code === 'style') {
      return ['Pullover', 'Zip-Up', 'Crew', 'V-Neck', 'Classic Collar', 'Neck'];
    }
    if (code === 'decoration') return [...this.decorations];
    if (code === 'gsm') return [...GSM_OPTIONS];
    if (code === 'placement' || code === 'logo_placement') return [...PLACEMENT_OPTIONS];
    if (code === 'private_label') return [...PRIVATE_LABEL_OPTIONS];
    return [];
  }

  /** Checklist items of a filter added on the Filters page. */
  customFilterOptions(def: AttributeDefinition): string[] {
    return filterOptionLabels(def);
  }

  /** The ticked items for an added filter (created on first use). */
  customList(code: string): string[] {
    return (this.customFilterValues[code] ||= []);
  }

  /** The product's ticked values for Material or Gender: the first is its attribute, the rest are extras. */
  private productValues(code: 'material' | 'gender'): string[] {
    const first = this.form[code];
    return [...(first ? [first] : []), ...(this.productExtras[code] || [])];
  }

  /** The ticks of the single-value filters worth keeping in the site settings: only where there is more than one. */
  private productOverlay(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const code of ['material', 'gender'] as const) {
      const all = this.productValues(code);
      if (all.length > 1) out[code] = all;
    }
    return out;
  }

  private uniqueLabels(list: string[]): string[] {
    const seen = new Set<string>();
    return list.filter((x) => {
      const k = x.toLowerCase();
      if (!x || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  /** Filters chosen for this product, grouped by heading (shown next to the Filters button). */
  selectedFilterGroups(): Array<{ title: string; values: string[] }> {
    const out: Array<{ title: string; values: string[] }> = [];
    const add = (title: string, values: string[]) => {
      if (values.length) out.push({ title, values });
    };
    add('Sustainability & Ethics', this.form.sustainability);
    add('Material', this.productValues('material'));
    add('Gender', this.productValues('gender'));
    for (const d of this.customFilters()) add(d.name, this.customFilterValues[d.code] || []);
    return out;
  }

  selectedFilterCount(): number {
    return this.selectedFilterGroups().reduce((n, g) => n + g.values.length, 0);
  }

  /** Heading of a filter by its code. */
  private filterTitleOf(code: string): string {
    return (
      BUILTIN_FILTERS.find((b) => b.code === code)?.title ||
      EXTRA_FILTER_GROUPS.find((e) => e.code === code)?.title ||
      this.attrDefs().find((d) => d.code === code)?.name ||
      code
    );
  }

  /** A colour's own ticks as chips: heading and values. */
  colourFilterGroups(c: ColorFormRow): Array<{ title: string; values: string[] }> {
    return Object.entries(c.filters)
      .filter(([, values]) => values.length)
      .map(([code, values]) => ({ title: this.filterTitleOf(code), values }));
  }

  colourFilterCount(c: ColorFormRow): number {
    return this.colourFilterGroups(c).reduce((n, g) => n + g.values.length, 0);
  }

  openFilterPicker() {
    this.filterTarget.set('product');
    this.ownDraft = {};
    this.filterDraft = {
      material: this.productValues('material'),
      gender: this.productValues('gender'),
      sustainability: [...this.form.sustainability],
      ...Object.fromEntries(Object.entries(this.customFilterValues).map(([k, v]) => [k, [...v]])),
    };
    this.filterPickerOpen.set(true);
  }

  /** The same popup for one colour: its own ticks, or none to follow the product. */
  openVariantFilters(ci: number) {
    const row = this.colors[ci];
    if (!row) return;
    this.filterTarget.set(ci);
    this.ownDraft = {};
    this.ownOptions.set({});
    this.filterDraft = Object.fromEntries(Object.entries(row.filters).map(([k, v]) => [k, [...v]]));
    this.filterPickerOpen.set(true);
  }

  closeFilterPicker() {
    this.filterPickerOpen.set(false);
  }

  /** Save in the popup: copy the picks into the product (or the colour) and show them next to the button. */
  saveFilterPicker() {
    const d = this.filterDraft;
    const target = this.filterTarget();
    if (target === 'product') {
      const [material = '', ...moreMaterial] = d['material'] || [];
      const [gender = '', ...moreGender] = d['gender'] || [];
      this.form.material = material;
      this.form.gender = gender;
      this.productExtras = { material: moreMaterial, gender: moreGender };
      this.form.sustainability = [...(d['sustainability'] || [])];
      this.customFilterValues = Object.fromEntries(
        Object.entries(d)
          .filter(([code]) => isCustomFilterCode(code))
          .map(([code, v]) => [code, [...v]]),
      );
    } else if (this.colors[target]) {
      this.colors[target].filters = Object.fromEntries(
        Object.entries(d)
          .filter(([, v]) => v.length)
          .map(([code, v]) => [code, [...v]]),
      );
    }
    this.filterPickerOpen.set(false);
  }

  pickerChecked(g: PickerGroup, option: string): boolean {
    return (this.filterDraft[g.code] || []).includes(option);
  }

  pickerToggle(g: PickerGroup, option: string, event: Event) {
    this.toggleCheck((this.filterDraft[g.code] ||= []), option, event);
  }

  /** A colour's own value, typed in the popup: ticked at once and offered in its group. */
  addOwnValue(g: PickerGroup) {
    const label = (this.ownDraft[g.code] || '').trim().slice(0, 60);
    if (!label) return;
    const list = (this.filterDraft[g.code] ||= []);
    if (!list.some((x) => x.toLowerCase() === label.toLowerCase())) list.push(label);
    this.ownOptions.update((o) => ({ ...o, [g.code]: this.uniqueLabels([...(o[g.code] || []), label]) }));
    this.ownDraft[g.code] = '';
  }

  /** Mini button in the filter popup: open Home page → Filters. */
  goFilters() {
    if (this.form.name.trim() && !confirm('Open Home page → Filters? Unsaved changes to this product will be lost.')) {
      return;
    }
    this.filterPickerOpen.set(false);
    this.openFilters.emit();
  }

  isHoodieProduct(): boolean {
    const t = `${this.form.template || ''} ${this.form.name || ''}`.toLowerCase();
    return t.includes('hood');
  }

  onTemplateChange() {
    // Sleeve stays freely editable for all templates, including hoodies.
  }

  private styleAttrDef() {
    return this.attrDefs().find((d) => d.code === 'style') || null;
  }

  private slugOptionValue(label: string): string {
    return label
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  addStyleOption() {
    const raw = this.newStyleOption.trim();
    if (!raw) return;
    const label = raw;
    const value = this.slugOptionValue(raw);
    if (!value) {
      this.styleOptsError.set(true);
      this.styleOptsMsg.set('Enter a valid style name');
      return;
    }
    const existing = this.attrOptionLabels('style');
    if (existing.some((o) => o.toLowerCase() === label.toLowerCase())) {
      if (!this.isChecked(this.form.style, label)) {
        const match = existing.find((o) => o.toLowerCase() === label.toLowerCase()) || label;
        this.form.style = [...this.form.style, match];
      }
      this.newStyleOption = '';
      this.styleOptsError.set(false);
      this.styleOptsMsg.set(`“${label}” already exists — ticked for this product.`);
      return;
    }
    const def = this.styleAttrDef();
    if (!def) {
      this.styleOptsError.set(true);
      this.styleOptsMsg.set('Style attribute not found. Create it under Products → Attributes first.');
      return;
    }
    const options = [
      ...(def.options || []).map((o, i) => ({
        value: o.value,
        label: o.label,
        sortOrder: o.sortOrder ?? i,
      })),
      { value, label, sortOrder: (def.options || []).length },
    ];
    this.persistStyleOptions(def.id, options, label);
  }

  removeStyleOption(label: string, event?: Event) {
    event?.preventDefault();
    event?.stopPropagation();
    if (!confirm(`Remove style option “${label}” from the catalogue?`)) return;
    const def = this.styleAttrDef();
    if (!def) return;
    const options = (def.options || [])
      .filter((o) => o.label !== label)
      .map((o, i) => ({
        value: o.value,
        label: o.label,
        sortOrder: i,
      }));
    this.form.style = this.form.style.filter((s) => s !== label);
    this.persistStyleOptions(def.id, options);
  }

  private persistStyleOptions(
    attrId: string,
    options: Array<{ value: string; label: string; sortOrder: number }>,
    autoSelectLabel?: string,
  ) {
    this.styleOptsBusy.set(true);
    this.styleOptsMsg.set('');
    this.styleOptsError.set(false);
    this.catalog
      .updateAttribute(attrId, {
        valueType: 'multiselect',
        options,
      })
      .subscribe({
        next: (updated) => {
          this.styleOptsBusy.set(false);
          this.attrDefs.update((list) =>
            list.map((d) => (d.id === updated.id ? { ...d, ...updated } : d)),
          );
          if (autoSelectLabel && !this.isChecked(this.form.style, autoSelectLabel)) {
            this.form.style = [...this.form.style, autoSelectLabel];
          }
          this.newStyleOption = '';
          this.styleOptsMsg.set(
            autoSelectLabel
              ? `Added “${autoSelectLabel}” — available on Custom Designer after Save.`
              : 'Style options updated.',
          );
        },
        error: (err) => {
          this.styleOptsBusy.set(false);
          this.styleOptsError.set(true);
          const msg = err?.error?.message;
          this.styleOptsMsg.set(
            Array.isArray(msg) ? msg.join(', ') : msg || 'Could not update style options',
          );
        },
      });
  }

  collectionLabel(id: string): string {
    return this.categoryRows().find((c) => c.id === id)?.name || 'Collection';
  }

  normalizedHex(hex: string): string {
    return this.normalizeHexInput(hex) || '#000000';
  }

  /** Coerce common inputs (`1a1a1a`, `#abc`, spaced) into `#rrggbb`, or null if invalid. */
  normalizeHexInput(hex: string): string | null {
    let s = (hex || '').trim();
    if (!s) return null;
    if (!s.startsWith('#')) s = `#${s}`;
    if (/^#[0-9A-Fa-f]{3}$/.test(s)) {
      s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
    }
    if (/^#[0-9A-Fa-f]{6}$/.test(s)) return s.toLowerCase();
    return null;
  }

  commitHex(target: { hex: string }) {
    const raw = (target.hex || '').trim();
    if (!raw) {
      target.hex = '';
      return;
    }
    const n = this.normalizeHexInput(raw);
    if (n) target.hex = n;
  }

  commitNewVariantHex() {
    const n = this.normalizeHexInput(this.newVariantHex);
    if (n) this.newVariantHex = n;
  }

  onHexPicker(target: { hex: string }, event: Event) {
    const v = (event.target as HTMLInputElement).value;
    const n = this.normalizeHexInput(v);
    if (n) target.hex = n;
  }

  setNewVariantHexFromPicker(event: Event) {
    const v = (event.target as HTMLInputElement).value;
    const n = this.normalizeHexInput(v);
    if (n) this.newVariantHex = n;
  }

  pickPresetColor(hex: string, _which: 'new' | 'edit' = 'edit') {
    const value = this.normalizeHexInput(hex) || this.normalizedHex(hex);
    const c = this.focusedColor();
    if (c) {
      c.hex = value;
      this.commitHex(c);
    }
  }

  /** If the add-variant form has a name filled in, commit it before Save. */
  /** Pending side-form add removed; variants are created via Add Variant into the list. */
  private flushPendingNewVariant(): boolean {
    return true;
  }

  isChecked(list: string[], value: string): boolean {
    return list.includes(value);
  }

  toggleCheck(list: string[], value: string, event: Event) {
    const on = (event.target as HTMLInputElement).checked;
    const i = list.indexOf(value);
    if (on && i < 0) list.push(value);
    if (!on && i >= 0) list.splice(i, 1);
  }

  addonKey(kind: string, label: string): string {
    return `${kind}:${label}`;
  }

  getAddon(kind: string, label: string): number | '' {
    const n = this.serviceAddOns[this.addonKey(kind, label)];
    return Number.isFinite(n) && n > 0 ? n : '';
  }

  setAddon(kind: string, label: string, raw: number | string) {
    const key = this.addonKey(kind, label);
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) {
      delete this.serviceAddOns[key];
      return;
    }
    this.serviceAddOns[key] = Math.round(n * 100) / 100;
  }

  goStep(n: number) {
    this.step.set(Math.min(this.steps.length, Math.max(1, n)));
  }

  nextStep() {
    this.goStep(this.step() + 1);
  }

  prevStep() {
    this.goStep(this.step() - 1);
  }

  nextStepLabel(): string {
    return this.steps[Math.min(this.step(), this.steps.length - 1)].label;
  }

  /** Read-only summary for the Review step; `step` is where its Edit button jumps to. */
  reviewRows(): { label: string; value: string; step: number }[] {
    const f = this.form;
    const list = (v: string[]) => v.filter(Boolean).join(', ');
    const cats = this.selectedCategoryIds
      .map((id) => this.categoryRows().find((c) => c.id === id)?.name)
      .filter((x): x is string => !!x);
    const brands = this.selectedBrandIds
      .map((id) => this.brandList().find((b) => b.id === id)?.name)
      .filter((x): x is string => !!x);
    const sizes = this.selectedSizeIds
      .map((id) => this.sizeOptions().find((z) => z.id === id)?.label)
      .filter((x): x is string => !!x);
    const price = f.basePrice !== '' && f.basePrice !== null ? `£${f.basePrice}` : '';
    return [
      { label: 'Name', value: f.name.trim(), step: 1 },
      { label: 'Slug', value: f.slug, step: 1 },
      { label: 'SKU', value: f.sku, step: 1 },
      { label: 'Template', value: this.templates.find((t) => t.id === f.template)?.label || '', step: 2 },
      { label: 'Fit', value: f.fit, step: 2 },
      {
        label: 'Filters',
        value: this.selectedFilterGroups()
          .map((g) => g.title + ': ' + g.values.join(', '))
          .join(' · '),
        step: 2,
      },
      { label: 'Price', value: [price, f.priceRange].filter(Boolean).join(' · '), step: 2 },
      { label: 'Status', value: `${f.isActive ? 'Live' : 'Hidden'}${f.isFeatured ? ' · Featured on home' : ''}`, step: 2 },
      { label: 'Sizes', value: list(sizes), step: 2 },
      { label: 'Decoration methods', value: list(f.decoration), step: 3 },
      { label: 'Categories', value: list(cats), step: 2 },
      { label: 'Brands', value: list(brands), step: 2 },
      {
        label: 'Variants',
        value: this.colors.length
          ? `${this.colors.length} · ${list(this.colors.map((c) => c.name))}`
          : '',
        step: 4,
      },
    ];
  }

  scrollTo(id: string) {
    this.host.nativeElement.querySelector('#' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  onNameChange(name: string) {
    if (!this.slugTouched) {
      this.form.slug = this.slugify(name);
    }
  }

  onCloneFrom(id: string) {
    if (!id) return;
    this.loadProduct(id, true);
  }

  private loadCategoryTree(force = false) {
    if (this.categoriesLoaded && !force) return;
    this.categoriesLoaded = true;
    this.catalog.getCategoryTree(false).subscribe({
      next: (roots) => {
        const apparel =
          roots.find((r) => r.slug === 'apparel') ||
          roots.find((r) => r.id === this.apparelRootId) ||
          roots[0];
        if (apparel) {
          this.apparelRootLabel.set(apparel.name || 'Apparel');
          // Show apparel children as depth 0 collections; nest their children under them
          const rows: CategoryTreeRow[] = [];
          this.flattenTree(apparel.children || [], 0, rows);
          this.categoryRows.set(rows);
        } else {
          const rows: CategoryTreeRow[] = [];
          this.flattenTree(roots, 0, rows);
          this.categoryRows.set(rows);
        }
      },
      error: () => {
        this.categoriesLoaded = false;
        // Fallback: flat collections input
        this.categoryRows.set(
          (this.collections || []).map((c) => ({
            id: c.id,
            name: c.name,
            parentId: c.parentId || null,
            depth: 0,
            hasChildren: false,
          })),
        );
      },
    });
  }

  private flattenTree(
    nodes: Category[],
    depth: number,
    out: CategoryTreeRow[],
  ) {
    const sorted = [...nodes].sort(
      (a, b) =>
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
        a.name.localeCompare(b.name),
    );
    for (const node of sorted) {
      const children = node.children || [];
      out.push({
        id: node.id,
        name: node.name,
        parentId: node.parentId || null,
        depth,
        hasChildren: children.length > 0,
      });
      if (children.length) this.flattenTree(children, depth + 1, out);
    }
  }

  private loadBrands() {
    if (this.brandsLoaded) return;
    this.brandsLoaded = true;
    this.catalog.getBrands().subscribe({
      next: (brands) => {
        if (brands.length) {
          this.brandList.set(brands);
          return;
        }
        // Seed default brand tags once when none exist yet
        let pending = DEFAULT_BRAND_NAMES.length;
        const created: ProductTag[] = [];
        for (const name of DEFAULT_BRAND_NAMES) {
          this.catalog.createBrand(name).subscribe({
            next: (b) => {
              created.push(b);
              if (--pending === 0) {
                this.brandList.set(
                  created.sort((a, b) => a.name.localeCompare(b.name)),
                );
              }
            },
            error: () => {
              if (--pending === 0 && created.length) {
                this.brandList.set(
                  created.sort((a, b) => a.name.localeCompare(b.name)),
                );
              }
            },
          });
        }
      },
      error: () => {
        this.brandsLoaded = false;
      },
    });
  }

  private loadAttrDefs(force = false) {
    if (this.attrsLoaded && !force) return;
    this.attrsLoaded = true;
    this.site.load(); // which filters are hidden on the shop
    this.catalog.getAttributes().subscribe({
      next: (defs) => {
        this.attrDefs.set(defs.filter((d) => d.isActive !== false));
        this.ensureDesignerAttributes(defs);
        // Re-apply attribute labels once defs are ready (fixes empty decoration/style after load)
        const id = this.productId || this.persistedId;
        if (id && this.pendingAttrProduct) {
          const fromAttrs = this.merchFromAttributes(this.pendingAttrProduct);
          if (fromAttrs.style.length) this.form.style = fromAttrs.style;
          if (fromAttrs.decoration.length) this.form.decoration = fromAttrs.decoration;
          if (fromAttrs.sustainability.length) {
            this.form.sustainability = fromAttrs.sustainability;
          }
          this.customFilterValues = { ...this.customFilterValues, ...fromAttrs.customFilters };
          if (fromAttrs.sleeve) this.form.sleeve = fromAttrs.sleeve;
          if (fromAttrs.material) this.form.material = fromAttrs.material;
          if (fromAttrs.gender) this.form.gender = fromAttrs.gender;
          if (fromAttrs.fit) this.form.fit = fromAttrs.fit;
          if (fromAttrs.gsm) this.form.gsm = fromAttrs.gsm;
          if (fromAttrs.placements.length) this.form.placements = fromAttrs.placements;
          if (fromAttrs.privateLabel.length) this.form.privateLabel = fromAttrs.privateLabel;
          if (Object.keys(fromAttrs.serviceAddOns).length) {
            this.serviceAddOns = { ...fromAttrs.serviceAddOns };
          }
        }
      },
      error: () => {
        this.attrsLoaded = false;
      },
    });
  }

  /** Create GSM / placement / private_label / service_addons defs if missing. */
  private ensureDesignerAttributes(defs: AttributeDefinition[]) {
    if (this.ensuringDesignerAttrs) return;
    const needed: Array<{
      code: string;
      name: string;
      valueType: 'select' | 'multiselect' | 'text';
      options?: string[];
    }> = [
      { code: 'gsm', name: 'GSM', valueType: 'select', options: GSM_OPTIONS },
      {
        code: 'placement',
        name: 'Logo Placement',
        valueType: 'multiselect',
        options: PLACEMENT_OPTIONS,
      },
      {
        code: 'private_label',
        name: 'Private Label',
        valueType: 'multiselect',
        options: PRIVATE_LABEL_OPTIONS,
      },
      { code: 'service_addons', name: 'Service Add-ons', valueType: 'text' },
      { code: PRODUCT_SPECS_CODE, name: 'Product Specifications', valueType: 'text' },
    ];
    const missing = needed.filter((n) => !defs.some((d) => d.code === n.code));
    const placement = defs.find((d) => d.code === 'placement');
    const upgradePlacement =
      !!placement && placement.valueType !== 'multiselect' ? placement : null;
    if (!missing.length && !upgradePlacement) return;
    this.ensuringDesignerAttrs = true;
    let remaining = missing.length + (upgradePlacement ? 1 : 0);
    const done = () => {
      remaining -= 1;
      if (remaining > 0) return;
      this.ensuringDesignerAttrs = false;
      this.attrsLoaded = false;
      this.loadAttrDefs(true);
    };
    if (upgradePlacement) {
      this.catalog
        .updateAttribute(upgradePlacement.id, { valueType: 'multiselect' })
        .subscribe({ next: done, error: done });
    }
    for (const n of missing) {
      this.catalog
        .createAttribute({
          code: n.code,
          name: n.name,
          valueType: n.valueType,
          options: (n.options || []).map((label, i) => ({
            value: label
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, ''),
            label,
            sortOrder: i,
          })),
        })
        .subscribe({ next: done, error: done });
    }
  }

  private loadSizes() {
    if (this.sizesLoaded) return;
    this.sizesLoaded = true;
    this.catalog.getSizes().subscribe({
      next: (sizes) =>
        this.sizeOptions.set(
          [...sizes].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
        ),
      error: () => {
        this.sizesLoaded = false;
      },
    });
  }

  toggleSize(id: string, event: Event) {
    const checked = (event.target as HTMLInputElement).checked;
    if (checked) {
      if (!this.selectedSizeIds.includes(id)) {
        this.selectedSizeIds = [...this.selectedSizeIds, id];
      }
    } else {
      this.selectedSizeIds = this.selectedSizeIds.filter((x) => x !== id);
    }
  }

  focusColor(i: number) {
    this.focusedIndex.set(i);
    this.liveAngleIndex.set(0);
  }

  addVariant() {
    // UI-only add: append a blank row and focus it so details fields clear for editing.
    // Existing variants/products are untouched. Price and description start from the product
    // (and its other colours), and stay editable.
    const prices = [...new Set(this.colors.map((c) => c.priceOverride.trim()))];
    this.colors.push({
      id: this.uid(),
      name: '',
      hex: '',
      // every other colour has the same own price: the new one starts with it too
      priceOverride: prices.length === 1 ? prices[0] : '',
      description: '',
      autoDesc: true,
      isDefault: this.colors.length === 0,
      cardImage: '',
      webShoot: [],
      filters: {},
      tones: [],
      views: DEFAULT_ANGLES.map((label) => ({ label, angle: label.toLowerCase(), src: '' })),
      selected: false,
    });
    this.fillAutoDescription(this.colors[this.colors.length - 1]);
    this.newVariantName = '';
    this.newVariantHex = '';
    this.formError.set('');
    this.focusedIndex.set(this.colors.length - 1);
    this.liveAngleIndex.set(0);
  }

  removeColor(i: number) {
    const wasDefault = this.colors[i]?.isDefault;
    this.colors.splice(i, 1);
    if (wasDefault && this.colors.length) this.colors[0].isDefault = true;
    this.focusedIndex.set(Math.min(i, Math.max(0, this.colors.length - 1)));
  }

  readonly maxTones = MAX_EXTRA_TONES;

  /** The swatch of a colour: its HEX colour and its extra shades, split. */
  rowBackground(c: ColorFormRow): string {
    return toneBackground([this.normalizeHexInput(c.hex) || '', ...c.tones].filter(Boolean));
  }

  addTone(c: ColorFormRow) {
    if (c.tones.length >= MAX_EXTRA_TONES) return;
    // a first suggestion that differs from what is already there: white, or black on a white colour
    const used = new Set([this.normalizeHexInput(c.hex)?.toLowerCase(), ...c.tones].filter(Boolean));
    const pick = ['#ffffff', '#1a1a1a', '#e53935', '#1e88e5'].find((h) => !used.has(h)) || '#ffffff';
    c.tones = [...c.tones, pick];
  }

  onToneInput(c: ColorFormRow, i: number, event: Event) {
    const v = normTone((event.target as HTMLInputElement).value);
    if (v) c.tones = c.tones.map((t, j) => (j === i ? v : t));
  }

  onToneText(c: ColorFormRow, i: number, event: Event) {
    const input = event.target as HTMLInputElement;
    const v = normTone(input.value);
    if (v) c.tones = c.tones.map((t, j) => (j === i ? v : t));
    else input.value = c.tones[i]; // not a colour code: back to what it was
  }

  removeTone(c: ColorFormRow, i: number) {
    c.tones = c.tones.filter((_, j) => j !== i);
  }

  copyFromVariant(fromIdx: string) {
    const j = Number(fromIdx);
    const src = this.colors[j];
    const dest = this.focusedColor();
    if (!src || !dest || j === this.focusedIndex()) return;
    dest.hex = src.hex;
    dest.tones = [...src.tones];
    dest.priceOverride = src.priceOverride;
    dest.description = src.description;
    dest.autoDesc = false;
    dest.filters = Object.fromEntries(Object.entries(src.filters).map(([k, v]) => [k, [...v]]));
    dest.cardImage = src.cardImage;
    dest.views = src.views.map((v) => ({ ...v }));
  }

  applyBulkPrice() {
    const n = Number(this.bulkPrice);
    if (!(n > 0)) {
      alert('Enter a price greater than 0');
      return;
    }
    this.colors.filter((c) => c.selected).forEach((c) => (c.priceOverride = String(n)));
  }

  bulkDelete() {
    if (!this.colors.some((c) => c.selected)) return;
    if (!confirm('Delete selected variants?')) return;
    this.colors = this.colors.filter((c) => !c.selected);
    if (this.colors.length && !this.colors.some((c) => c.isDefault)) {
      this.colors[0].isDefault = true;
    }
    this.focusedIndex.set(0);
  }

  addAngle() {
    const c = this.focusedColor();
    if (!c) return;
    const label = this.newAngleLabel.trim() || `Angle ${c.views.length + 1}`;
    c.views.push({ label, angle: this.slugify(label), src: '' });
    this.newAngleLabel = '';
  }

  /** While the product is still loading, pictures cannot be added: the colours on screen are not the full ones yet. */
  private blockedWhileLoading(event: Event): boolean {
    if (!this.productLoadInFlight || !(this.productId || this.persistedId)) return false;
    (event.target as HTMLInputElement).value = '';
    this.formError.set(
      this.loadFailed()
        ? 'This product did not finish loading. Press Try again, then add the pictures.'
        : 'The product is still loading. Add pictures once every colour is in.',
    );
    return true;
  }

  /** Adds the chosen photos to the colour's web shoot; each uploads in the background as soon as it is picked. */
  async onWebShootFiles(event: Event, ci: number) {
    if (this.blockedWhileLoading(event)) return;
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    // all the photos picked together are one batch: the colour finishes once, after the last of them
    const owner = this.colors[ci];
    const batched = !!(owner && (this.productId || this.persistedId));
    if (batched) this.holdBatch(owner, true);
    try {
      for (const file of files) {
        const src = await this.readFile(file).catch(() => '');
        const at = owner ? this.colors.indexOf(owner) : ci;
        const row = this.colors[at];
        if (!src || !row) continue;
        const sortOrder = Math.max(0, ...row.webShoot.map((g) => g.sortOrder)) + 1;
        row.webShoot.push({ url: src, angle: 'other', sortOrder });
        void this.persistColorImageNow(at, src, { role: 'gallery', angle: 'other', sortOrder });
      }
    } finally {
      if (batched) this.holdBatch(owner, false);
    }
  }

  removeWebShot(ci: number, index: number) {
    const shot = this.colors[ci]?.webShoot[index];
    if (!shot) return;
    this.colors[ci].webShoot.splice(index, 1);
    this.setUpload(this.uploadKey(ci, 'gallery', shot.sortOrder), null);
  }

  addDefaultAngle() {
    const label = this.newDefaultAngleLabel.trim() || `Angle ${this.defaultAngles.length + 1}`;
    this.defaultAngles.push({ label, angle: this.slugify(label), src: '' });
    this.newDefaultAngleLabel = '';
  }

  /** Every image already on any variant (card images and angles), for reuse as the swatch/card image. */
  variantImageOptions(): { key: string; label: string; url: string }[] {
    const out: { key: string; label: string; url: string }[] = [];
    const seen = new Set<string>();
    this.colors.forEach((c, ci) => {
      const add = (url: string | undefined, what: string) => {
        const u = (url || '').trim();
        if (!u || seen.has(u)) return;
        seen.add(u);
        out.push({ key: `${ci}-${what}-${out.length}`, label: `${c.name || 'Variant'} · ${what}`, url: u });
      };
      add(c.cardImage, 'Card');
      c.views.forEach((v) => add(v.src, v.label || 'Angle'));
      c.webShoot.forEach((g, gi) => add(g.url, `Web shoot ${gi + 1}`));
    });
    return out;
  }

  pickVariantImage(url: string) {
    const c = this.colors[this.focusedIndex()];
    if (c) c.cardImage = url;
  }

  onColorCardImage(event: Event, i: number) {
    if (this.blockedWhileLoading(event)) return;
    this.readImage(event, 640, 0.62).then((src) => {
      if (!this.colors[i]) return;
      this.colors[i].cardImage = src;
      void this.persistColorImageNow(i, src, {
        role: 'card',
        angle: 'front',
        sortOrder: 0,
      });
    });
  }

  onColorAngleImage(event: Event, ci: number, vi: number) {
    if (this.blockedWhileLoading(event)) return;
    this.readImage(event, 520, 0.55).then((src) => {
      const row = this.colors[ci];
      if (!row?.views[vi]) return;
      row.views[vi].src = src;
      const angle = this.toImageAngle(row.views[vi].label || row.views[vi].angle);
      row.views[vi].angle = angle;
      void this.persistColorImageNow(ci, src, {
        role: 'view',
        angle,
        sortOrder: vi + 1,
      });
    });
  }

  /** Moves a web shoot photo to the front: the first photo is the colour's main image. Applies on Save. */
  makeFirstWebShot(ci: number, index: number) {
    const row = this.colors[ci];
    if (!row || index < 1 || this.webShootPending(row)) return;
    row.webShoot.unshift(...row.webShoot.splice(index, 1));
    row.webShoot.forEach((g, i) => (g.sortOrder = i + 1));
  }

  /** True while a web shoot photo of the colour is still on its way up (the order cannot change then). */
  webShootPending(c: ColorFormRow): boolean {
    return c.webShoot.some((g) => g.url.startsWith('data:'));
  }

  onDefaultAngleImage(event: Event, i: number) {
    if (this.blockedWhileLoading(event)) return;
    this.readImage(event, 520, 0.55).then((src) => {
      if (!this.defaultAngles[i]) return;
      this.defaultAngles[i].src = src;
      const angle = this.toImageAngle(
        this.defaultAngles[i].label || this.defaultAngles[i].angle,
      );
      this.defaultAngles[i].angle = angle;
      void this.persistProductImageNow(src, {
        role: 'view',
        angle,
        sortOrder: i + 1,
      });
    });
  }

  /** Remembers which images the product has on the server. */
  private rememberImageIds(p: Product | null | undefined) {
    if (!p) return;
    for (const im of [...(p.images || []), ...(p.colors || []).flatMap((c) => c.images || [])]) {
      if (im?.id) this.knownImageIds.add(im.id);
    }
  }

  private fetchProduct(productId: string): Promise<Product | null> {
    return new Promise((resolve) =>
      this.catalog.getProduct(productId, true).subscribe({ next: resolve, error: () => resolve(null) }),
    );
  }

  /**
   * After an upload the product has the old image and the new one with the same angle.
   * Pick the one that was not there before (the new upload), else the last one.
   */
  private newestImage<T extends { id: string }>(list: T[], priorIds: Set<string>): T | undefined {
    const fresh = list.filter((im) => !priorIds.has(im.id));
    return (fresh.length ? fresh : list).slice(-1)[0];
  }

  uploadInfo(ci: number, role: string, sortOrder: number) {
    return this.uploadState()[this.uploadKey(ci, role, sortOrder)] ?? null;
  }

  private uploadKey(ci: number, role: string, sortOrder: number): string {
    return `${ci}:${role}:${sortOrder}`;
  }

  private setUpload(key: string, v: UploadSlotState | null) {
    this.uploadState.update((st) => {
      const next = { ...st };
      if (v) next[key] = v;
      else delete next[key];
      return next;
    });
  }

  /** Whole-percent progress only, so a fast upload does not redraw the page hundreds of times. */
  private setProgress(key: string, progress: number) {
    const cur = this.uploadState()[key];
    if (!cur || cur.status !== 'uploading' || cur.progress === progress) return;
    this.setUpload(key, { status: 'uploading', progress, message: cur.message });
  }

  /**
   * Uploads for different slots run side by side (up to three); the same slot stays in order, so
   * two quick picks cannot race each other. `exclusive` is for a job that first has to save the
   * variants, which must not overlap other uploads.
   */
  private enqueueUpload<T>(key: string, job: () => Promise<T>, exclusive = false): Promise<T> {
    const prev = this.slotJobs.get(key) ?? Promise.resolve();
    const run = prev.then(() => this.gate.run(job, exclusive));
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.slotJobs.set(key, tail);
    void tail.then(() => {
      if (this.slotJobs.get(key) === tail) this.slotJobs.delete(key);
    });
    return run;
  }

  /** True while the slot still shows the local photo that is being uploaded (not replaced, cleared or removed). */
  private slotHolds(ci: number, role: string, sortOrder: number, dataUrl: string): boolean {
    if (ci < 0) return this.defaultAngles[sortOrder - 1]?.src === dataUrl;
    const row = this.colors[ci];
    if (role === 'card') return row?.cardImage === dataUrl;
    if (role === 'gallery') return !!row?.webShoot.some((g) => g.sortOrder === sortOrder && g.url === dataUrl);
    return row?.views[sortOrder - 1]?.src === dataUrl;
  }

  /** Swaps the local photo in a slot for the server copy, unless the slot was changed meanwhile. */
  private putUploadedUrl(
    ci: number,
    meta: { role: string; sortOrder: number },
    url: string | undefined,
    dataUrl: string,
  ): boolean {
    if (!url) return false;
    this.rememberPreview(url, dataUrl);
    if (!this.slotHolds(ci, meta.role, meta.sortOrder, dataUrl)) return true;
    if (ci < 0) {
      this.defaultAngles[meta.sortOrder - 1].src = url;
    } else if (meta.role === 'card') {
      this.colors[ci].cardImage = url;
    } else if (meta.role === 'gallery') {
      const shot = this.colors[ci].webShoot.find((g) => g.sortOrder === meta.sortOrder && g.url === dataUrl);
      if (shot) shot.url = url;
    } else {
      this.colors[ci].views[meta.sortOrder - 1].src = url;
    }
    return true;
  }

  private rememberPreview(url: string, dataUrl: string) {
    this.localPreview.delete(url);
    this.localPreview.set(url, dataUrl);
    // Keep only the latest few, and no more than ~40 MB of them, so a long session stays light.
    let total = 0;
    for (const v of this.localPreview.values()) total += v.length;
    while (this.localPreview.size > 1 && (this.localPreview.size > 24 || total > 40_000_000)) {
      const oldest = this.localPreview.keys().next().value as string;
      total -= this.localPreview.get(oldest)?.length ?? 0;
      this.localPreview.delete(oldest);
    }
  }

  /** What an image shows for a stored URL: the photo just uploaded from this computer, else the server copy. */
  shown(url: string): string {
    return this.localPreview.get(url) ?? this.catalog.normalizeMediaUrl(url);
  }

  /** What the upload endpoint answered: the new image, the whole product, or nothing we can read. */
  private readUploadAnswer(body: unknown): { image: ImageRow | null; product: Product | null } {
    const b = body as Record<string, unknown> | null;
    if (!b || typeof b !== 'object') return { image: null, product: null };
    if (Array.isArray(b['colors']) || Array.isArray(b['images'])) {
      return { image: null, product: b as unknown as Product };
    }
    const img = (typeof b['url'] === 'string' ? b : b['image']) as Record<string, unknown> | undefined;
    if (img && typeof img['url'] === 'string' && typeof img['id'] === 'string') {
      return { image: img as unknown as ImageRow, product: null };
    }
    return { image: null, product: null };
  }

  private isTransient(err: unknown): boolean {
    const e = err as { status?: number; name?: string };
    return e?.name === 'TimeoutError' || e?.status === undefined || e.status === 0 || e.status >= 500;
  }

  private errText(err: unknown): string {
    if (err instanceof Error && !('status' in err)) return err.message;
    return this.apiErrorMessage(err, 'Upload failed');
  }

  /**
   * One upload. There is no time limit: a big photo or a slow server is simply waited for.
   * Only a dropped connection or a server error is retried (3 tries).
   */
  private async uploadWithRetry(
    productId: string,
    file: File,
    meta: { role: string; angle: string; sortOrder: number; productColorId?: string; altText?: string },
    onProgress?: (percent: number) => void,
    onRetry?: (attempt: number) => void,
  ): Promise<unknown> {
    let last: unknown;
    let best = 0; // the bar never goes backwards
    for (let attempt = 1; attempt <= 3; attempt++) {
      let arrived = false;
      try {
        return await firstValueFrom(
          this.auth.ensureFreshAccessToken().pipe(
            switchMap(() => this.catalog.uploadProductImageEvents(productId, file, meta)),
            tap((ev) => {
              if (ev.type === HttpEventType.UploadProgress && ev.total) {
                if (ev.loaded >= ev.total) arrived = true;
                const p = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
                if (p > best) onProgress?.((best = p));
              }
            }),

            filter((ev): ev is HttpResponse<unknown> => ev.type === HttpEventType.Response),
            map((ev) => ev.body),
          ),
        );
      } catch (err) {
        last = err;
        if (!this.isTransient(err)) break;
        // The whole photo had reached the server before it stumbled: it is probably stored already.
        // Sending it again could store it twice, so the colour's save step checks instead.
        if (arrived) throw new MaybeStoredError();
        if (attempt === 3) break;
        onRetry?.(attempt + 1);
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
    throw last;
  }

  /** Scales a photo down (long side `maxPx`) at the given quality; used only when the server says a file is too big. */
  private async shrinkImage(file: File, maxPx: number, quality: number): Promise<File> {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const png = file.type === 'image/png';
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, png ? 'image/png' : 'image/jpeg', quality));
      // Only use the smaller copy if it really is smaller than what we already have.
      return blob && blob.size < file.size ? new File([blob], file.name, { type: blob.type }) : file;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /**
   * Sends the photo exactly as it is. Only if the server answers "too large" (413) is it
   * scaled down, in steps that keep it sharp (3000 px, 2200 px, 1600 px).
   */
  private async uploadAdaptive(
    productId: string,
    file: File,
    meta: { role: string; angle: string; sortOrder: number; productColorId?: string; altText?: string },
    onProgress?: (percent: number) => void,
    onRetry?: (attempt: number) => void,
  ): Promise<unknown> {
    const steps: Array<[number, number] | null> = [null, [3000, 0.95], [2200, 0.92], [1600, 0.9]];
    let last: unknown;
    for (const step of steps) {
      try {
        const f = step ? await this.shrinkImage(file, step[0], step[1]) : file;
        return await this.uploadWithRetry(productId, f, meta, onProgress, onRetry);
      } catch (err) {
        last = err;
        if ((err as { status?: number })?.status !== 413) throw err;
      }
    }
    throw last;
  }

  // ───── Upload sequence, one batch per colour ─────
  //  1. Prepare: a colour that is new is saved to the server ONCE, before its photos, alone
  //     (it waits for running uploads and nothing else starts meanwhile), so saves never clash with uploads.
  //  2. Upload: every photo of the colour goes up (up to three at a time over all colours). No save per photo.
  //  3. Finish: when the colour's last photo is done, ONE step puts the stored copies in place for that
  //     colour. Colours finish independently, side by side.

  private batchFor(row: ColorFormRow): ColourBatch {
    let b = this.batches.get(row);
    if (!b) {
      b = { row, jobs: 0, hold: 0, total: 0, failed: 0, lookups: [], ready: null };
      this.batches.set(row, b);
    }
    return b;
  }

  /** What the colour's upload batch is doing, for the line under its photos ('' when idle). */
  colourBatchText(c: ColorFormRow | null | undefined): string {
    return (c && this.batchText().get(c)) || '';
  }

  /** Keyed by the colour row itself: a new colour's id changes when it is first saved. */
  private setBatchText(row: ColorFormRow, text: string) {
    this.batchText.update((m) => {
      const next = new Map(m);
      if (text) next.set(row, text);
      else next.delete(row);
      return next;
    });
  }

  private batchProgressText(b: ColourBatch) {
    const name = b.row.name.trim() || 'this colour';
    const done = b.total - b.jobs;
    this.setBatchText(b.row, `Uploading ${name}: ${done} of ${b.total} photo${b.total === 1 ? '' : 's'} done…`);
  }

  /** Keeps a batch open while several photos are still being added (so it cannot finish after the first one). */
  private holdBatch(row: ColorFormRow | undefined, on: boolean) {
    if (!row) return;
    const b = this.batchFor(row);
    b.hold += on ? 1 : -1;
    if (!on) this.maybeFinishBatch(b);
  }

  private maybeFinishBatch(b: ColourBatch) {
    if (b.jobs > 0 || b.hold > 0) return;
    if (this.batches.get(b.row) === b) this.batches.delete(b.row);
    if (!b.total) return;
    const p = this.finishBatch(b).catch(() => undefined);
    this.finishing.add(p);
    void p.finally(() => this.finishing.delete(p));
  }

  /** Resolves when every upload AND every colour's finishing step is done (Save waits for this). */
  private async uploadsSettled(): Promise<void> {
    for (;;) {
      await this.gate.idle();
      const pending = [...this.finishing];
      if (!pending.length && !this.batches.size) return;
      await Promise.allSettled(pending.length ? pending : [new Promise((r) => setTimeout(r, 300))]);
    }
  }

  /** Step 3: once per colour, after all its photos are up. */
  private async finishBatch(b: ColourBatch) {
    const name = b.row.name.trim() || 'this colour';
    const productId = this.productId || this.persistedId;
    if (b.lookups.length && productId) {
      this.setBatchText(b.row, `Saving ${name}…`);
      // no time limit; only a real failure is tried again (3 tries)
      let fresh: Product | null = null;
      for (let attempt = 1; attempt <= 3 && !fresh; attempt++) {
        fresh = await this.fetchProduct(productId);
        if (!fresh && attempt < 3) await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
      const resend: typeof b.lookups = [];
      if (fresh) {
        this.rememberImageIds(fresh);
        for (const l of b.lookups) {
          const ci = this.colors.indexOf(b.row);
          if (ci < 0) break;
          const placed = this.applyUploadedColorImage(fresh, ci, l.colorId, l.meta, l.prior, l.dataUrl);
          // only a photo the server really does not have is sent again (no duplicates)
          if (!placed && l.verify && this.slotHolds(ci, l.meta.role, l.meta.sortOrder, l.dataUrl)) resend.push(l);
          else this.setUpload(this.uploadKey(ci, l.meta.role, l.meta.sortOrder), null);
        }
      } else {
        for (const l of b.lookups) {
          const ci = this.colors.indexOf(b.row);
          if (ci < 0) continue;
          const key = this.uploadKey(ci, l.meta.role, l.meta.sortOrder);
          if (l.verify) {
            // could not check: Retry is left to you rather than risking a second copy
            b.failed++;
            this.setUpload(key, { status: 'failed', message: 'Could not check it was stored. Open the product again, or Retry' });
          } else {
            // stored; the server copies appear when the product is opened again
            this.setUpload(key, null);
          }
        }
      }
      if (resend.length) {
        b.total -= resend.length;
        for (const l of resend) {
          const ci = this.colors.indexOf(b.row);
          if (ci >= 0) void this.persistColorImageNow(ci, l.dataUrl, l.meta);
        }
        if (!b.total) return;
      }
    }
    const ok = b.total - b.failed;
    this.setBatchText(
      b.row,
      b.failed
        ? `${name}: ${ok} of ${b.total} photos saved, ${b.failed} failed (press Retry on ${b.failed === 1 ? 'it' : 'them'}).`
        : `${name}: all ${b.total} photo${b.total === 1 ? '' : 's'} saved ✓`,
    );
    const row = b.row;
    setTimeout(() => {
      if (!this.batches.has(row) && !b.failed) this.setBatchText(row, '');
    }, 5000);
  }

  /** Step 1: a colour that is not on the server yet is saved once, alone, before its photos go up. */
  private prepareColour(b: ColourBatch, idOf: () => string): Promise<void> {
    if (idOf()) return Promise.resolve();
    if (!b.ready) {
      this.setBatchText(b.row, `Preparing ${b.row.name.trim() || 'this colour'}…`);
      b.ready = this.gate.run(() => this.ensureColorsPersisted(), true);
    }
    return b.ready;
  }

  /** Step 2: one photo of a colour. */
  private persistColorImageNow(
    colorIndex: number,
    dataUrl: string,
    meta: { role: string; angle: string; sortOrder: number },
  ): Promise<void> {
    const productId = this.productId || this.persistedId;
    const row = this.colors[colorIndex];
    if (!productId || !row || !dataUrl.startsWith('data:')) return Promise.resolve();
    const key = this.uploadKey(colorIndex, meta.role, meta.sortOrder);
    this.setUpload(key, { status: 'uploading', progress: 0 });
    const batch = this.batchFor(row);
    batch.jobs++;
    batch.total++;
    this.batchProgressText(batch);
    const keyNow = () => this.uploadKey(this.colors.indexOf(row), meta.role, meta.sortOrder);
    const idOf = () => (this.isUuid(row.id) ? row.id : '');

    const job = async () => {
      try {
        const ci = this.colors.indexOf(row);
        // Removed, replaced or cleared again before its turn: there is nothing left to send.
        if (ci < 0 || !this.slotHolds(ci, meta.role, meta.sortOrder, dataUrl)) {
          this.setUpload(keyNow(), null);
          return;
        }
        const colorId = idOf();
        if (!colorId) throw new Error('This colour could not be saved first. Press Save, then Retry.');
        const prior = new Set(this.knownImageIds);
        const file = this.dataUrlToFile(dataUrl, `${meta.role}-${meta.angle}.jpg`);
        let body: unknown;
        try {
          body = await this.uploadAdaptive(
            productId,
            file,
            { ...meta, productColorId: colorId },
            (p) => this.setProgress(keyNow(), p),
            (attempt) => {
              const cur = this.uploadState()[keyNow()];
              this.setUpload(keyNow(), {
                status: 'uploading',
                progress: cur?.progress,
                message: `Server busy, sending again (try ${attempt} of 3)…`,
              });
            },
          );
        } catch (err) {
          if (!(err instanceof MaybeStoredError)) throw err;
          // arrived, but the answer got lost: checked in the colour's save step, never sent twice
          batch.lookups.push({ colorId, meta, prior, dataUrl, verify: true });
          this.setUpload(keyNow(), { status: 'waiting' });
          return;
        }
        const at = this.colors.indexOf(row);
        const answer = this.readUploadAnswer(body);
        let placed = false;
        if (at >= 0 && answer.image) {
          this.knownImageIds.add(answer.image.id);
          placed = this.putUploadedUrl(at, meta, answer.image.url, dataUrl);
        } else if (at >= 0 && answer.product) {
          this.rememberImageIds(answer.product);
          placed = this.applyUploadedColorImage(answer.product, at, colorId, meta, prior, dataUrl);
        }
        if (placed) {
          this.setUpload(keyNow(), null);
        } else {
          // stored on the server; its copy is put in place in the colour's finishing step
          batch.lookups.push({ colorId, meta, prior, dataUrl });
          this.setUpload(keyNow(), { status: 'waiting' });
        }
      } catch (err) {
        batch.failed++;
        this.setUpload(keyNow(), { status: 'failed', message: this.errText(err) });
      } finally {
        batch.jobs--;
        if (batch.jobs > 0 || batch.hold > 0) this.batchProgressText(batch);
        this.maybeFinishBatch(batch);
      }
    };

    return this.prepareColour(batch, idOf).then(
      () => this.enqueueUpload(key, job),
      async (err) => {
        batch.failed++;
        this.setUpload(keyNow(), { status: 'failed', message: this.errText(err) });
        batch.jobs--;
        this.maybeFinishBatch(batch);
      },
    );
  }

  private applyUploadedColorImage(
    fresh: Product,
    colorIndex: number,
    colorId: string,
    meta: { role: string; angle: string; sortOrder: number },
    priorIds: Set<string>,
    dataUrl: string,
  ): boolean {
    const savedColor = fresh.colors?.find((c) => c.id === colorId) || fresh.colors?.[colorIndex];
    if (savedColor?.id && this.colors[colorIndex]) this.colors[colorIndex].id = savedColor.id;
    const imgs = this.dedupeImages([
      ...(savedColor?.images || []),
      ...(fresh.images || []).filter((im) => im.productColorId === (savedColor?.id || colorId)),
    ]);
    if (meta.role === 'card') {
      const card = this.newestImage(imgs.filter((im) => im.role === 'card'), priorIds)?.url;
      return this.putUploadedUrl(colorIndex, meta, card, dataUrl);
    }
    if (meta.role === 'gallery') {
      const shots = imgs.filter((im) => im.role === 'gallery' && im.sortOrder === meta.sortOrder);
      return this.putUploadedUrl(colorIndex, meta, this.newestImage(shots, priorIds)?.url, dataUrl);
    }
    const views = imgs.filter((im) => im.role === 'view');
    const match =
      this.newestImage(
        views.filter((im) => im.angle === meta.angle && im.sortOrder === meta.sortOrder),
        priorIds,
      ) || this.newestImage(views.filter((im) => im.angle === meta.angle), priorIds);
    return this.putUploadedUrl(colorIndex, meta, match?.url, dataUrl);
  }

  private persistProductImageNow(
    dataUrl: string,
    meta: { role: string; angle: string; sortOrder: number; altText?: string },
  ): Promise<void> {
    const productId = this.productId || this.persistedId;
    if (!productId || !dataUrl.startsWith('data:')) return Promise.resolve();
    const key = this.uploadKey(-1, meta.role, meta.sortOrder);
    this.setUpload(key, { status: 'uploading', progress: 0 });
    return this.enqueueUpload(key, async () => {
      try {
        if (!this.slotHolds(-1, meta.role, meta.sortOrder, dataUrl)) {
          this.setUpload(key, null);
          return;
        }
        const prior = new Set(this.knownImageIds);
        const file = this.dataUrlToFile(dataUrl, `${meta.role}-${meta.angle}.jpg`);
        const body = await this.uploadAdaptive(productId, file, meta, (p) => this.setProgress(key, p));
        this.setProgress(key, 100);
        const answer = this.readUploadAnswer(body);
        let done = false;
        if (answer.image) {
          this.knownImageIds.add(answer.image.id);
          done = this.putUploadedUrl(-1, meta, answer.image.url, dataUrl);
        } else if (answer.product) {
          done = this.applyUploadedProductImage(answer.product, meta, prior, dataUrl);
          this.rememberImageIds(answer.product);
        }
        if (!done) {
          const fresh = await this.fetchProduct(productId);
          if (fresh) {
            this.applyUploadedProductImage(fresh, meta, prior, dataUrl);
            this.rememberImageIds(fresh);
          }
        }
        this.setUpload(key, null);
      } catch (err) {
        this.setUpload(key, { status: 'failed', message: this.errText(err) });
      }
    });
  }

  private applyUploadedProductImage(
    fresh: Product,
    meta: { role: string; angle: string; sortOrder: number },
    priorIds: Set<string>,
    dataUrl: string,
  ): boolean {
    const match = this.newestImage(
      (fresh.images || []).filter(
        (im) =>
          !im.productColorId &&
          (im.role === 'view' || im.role === 'gallery') &&
          im.angle === meta.angle,
      ),
      priorIds,
    );
    return this.putUploadedUrl(-1, meta, match?.url, dataUrl);
  }

  /** "Retry" button on a slot whose upload failed. */
  retrySlot(ci: number, role: 'view' | 'card' | 'gallery', index: number) {
    if (ci < 0) {
      const v = this.defaultAngles[index];
      if (!v?.src.startsWith('data:')) return this.setUpload(this.uploadKey(-1, 'view', index + 1), null);
      void this.persistProductImageNow(v.src, {
        role: 'view',
        angle: this.toImageAngle(v.label || v.angle),
        sortOrder: index + 1,
      });
      return;
    }
    const row = this.colors[ci];
    if (!row) return;
    if (role === 'gallery') {
      // for a web shoot photo `index` is its sort order
      const shot = row.webShoot.find((g) => g.sortOrder === index);
      if (!shot?.url.startsWith('data:')) return this.setUpload(this.uploadKey(ci, 'gallery', index), null);
      void this.persistColorImageNow(ci, shot.url, { role: 'gallery', angle: shot.angle, sortOrder: index });
      return;
    }
    if (role === 'card') {
      if (!row.cardImage.startsWith('data:')) return this.setUpload(this.uploadKey(ci, 'card', 0), null);
      void this.persistColorImageNow(ci, row.cardImage, { role: 'card', angle: 'front', sortOrder: 0 });
      return;
    }
    const v = row.views[index];
    if (!v?.src.startsWith('data:')) return this.setUpload(this.uploadKey(ci, 'view', index + 1), null);
    void this.persistColorImageNow(ci, v.src, {
      role: 'view',
      angle: this.toImageAngle(v.label || v.angle),
      sortOrder: index + 1,
    });
  }

  // ───── colour codes ─────
  private guessHex(name: string | null | undefined): string | null {
    const words = (name || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    for (const w of words) if (COLOR_NAME_HEX[w]) return COLOR_NAME_HEX[w];
    return null;
  }

  /** Typing a colour name ("Navy") into a variant with no colour code fills the code in. */
  onVariantName(c: ColorFormRow) {
    this.fillAutoDescription(c);
    if (this.normalizeHexInput(c.hex)) return;
    const g = this.guessHex(c.name);
    if (g) c.hex = g;
  }

  /** Typing in the description makes it the admin's own: it stops following the colour name. */
  onColourDescription(c: ColorFormRow) {
    c.autoDesc = false;
  }

  /**
   * A new colour's description, written for it automatically (it stays editable):
   *  1. another colour of this product whose description names that colour → the same text with this colour's name;
   *  2. else the product's short description (or the first sentence of its description), opened with the colour name.
   */
  private fillAutoDescription(c: ColorFormRow) {
    if (!c.autoDesc) return;
    const name = c.name.trim();
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const o of this.colors) {
      const own = o.name.trim();
      const text = o.description.trim();
      if (o === c || !own || !text) continue;
      const re = new RegExp(`\\b${esc(own)}\\b`, 'gi');
      if (!re.test(text)) continue;
      c.description = text.replace(re, (m) => {
        const n = name || 'this colour';
        return m[0] === m[0].toUpperCase() ? n.charAt(0).toUpperCase() + n.slice(1) : n.toLowerCase();
      });
      return;
    }
    const plain = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    const short = plain(this.form.shortDescription || '');
    const firstSentence = plain(this.form.description || '').match(/^.*?[.!?](\s|$)/)?.[0]?.trim() || '';
    const base = short || firstSentence;
    const product = this.form.name.trim();
    if (!base && !product) return;
    const lead = name ? `${product ? `${name} ${product}` : name}.` : '';
    c.description = [lead, base].filter(Boolean).join(' ');
  }

  /**
   * The API needs a valid #RRGGBB for every variant. Blank or unreadable codes are filled in
   * (guessed from the name, else neutral grey) so saving never stops on this, and we say so.
   */
  private fixColourCodes() {
    const notes: string[] = [];
    this.colors.forEach((c, i) => {
      const raw = (c.hex || '').trim();
      const ok = raw ? this.normalizeHexInput(raw) : null;
      if (ok) {
        c.hex = ok;
        return;
      }
      const guessed = this.guessHex(raw) || this.guessHex(c.name);
      c.hex = guessed || NEUTRAL_HEX;
      const label = c.name.trim() || `Variant ${i + 1}`;
      notes.push(`“${label}” → ${c.hex}${guessed ? '' : ' (neutral grey: pick the real colour)'}`);
    });
    this.hexNotice.set(
      notes.length
        ? `A colour code was missing or not valid, so it was filled in: ${notes.join('; ')}. Change it in the HEX colour field if needed.`
        : '',
    );
  }

  /** Turns raw API validation text into something readable. */
  private friendly(text: string): string {
    const nameOf = (i: number) => {
      const n = this.colors[i]?.name?.trim();
      return n ? ` (“${n}”)` : '';
    };
    return text
      .replace(/colors\.(\d+)\.hex must match[^,]*/g, (_m, n) => `Variant ${Number(n) + 1}${nameOf(Number(n))} needs a colour code like #FF8800`)
      .replace(/colors\.(\d+)\.name [^,]*/g, (_m, n) => `Variant ${Number(n) + 1} needs a name`);
  }

  /** Persist color rows so new variants get server UUIDs before image upload. */
  private ensureColorsPersisted(): Promise<void> {
    const productId = this.productId || this.persistedId;
    if (!productId) return Promise.reject(new Error('Save the product first.'));
    if (this.productLoadInFlight) {
      return Promise.reject(new Error('Product still loading — try again in a moment.'));
    }
    if (!this.colors.length) {
      return Promise.reject(new Error('Add a colour variant before uploading images.'));
    }
    this.fixColourCodes();
    const colors = this.buildColorInputs();
    return new Promise((resolve, reject) => {
      this.auth
        .ensureFreshAccessToken()
        .pipe(switchMap(() => this.catalog.updateProduct(productId, { colors } as Partial<ProductWritePayload>)))
        .subscribe({
          next: (saved) => {
            this.syncLocalColorIds(saved);
            // The save already answered with every variant's id: no second look-up needed.
            if (this.colors.every((c) => this.isUuid(c.id))) {
              resolve();
              return;
            }
            this.catalog.getProduct(productId, true).subscribe({
              next: (fresh) => {
                this.syncLocalColorIds(fresh);
                resolve();
              },
              error: () => resolve(),
            });
          },
          error: (err) => reject(new Error(this.apiErrorMessage(err, 'Could not save the variants.'))),
        });
    });
  }

  private buildColorInputs(): ProductColorInput[] {
    return this.colors.map((c, i) => {
      const images: NonNullable<ProductColorInput['images']> = [];
      if (c.cardImage && !c.cardImage.startsWith('data:')) {
        images.push({ url: c.cardImage, role: 'card', angle: 'front', sortOrder: 0 });
      }
      for (const g of c.webShoot) {
        if (!g.url || g.url.startsWith('data:')) continue;
        images.push({ url: g.url, role: 'gallery', angle: this.toImageAngle(g.angle), sortOrder: g.sortOrder });
      }
      c.views.forEach((v, vi) => {
        if (!v.src || v.src.startsWith('data:')) return;
        images.push({
          url: v.src,
          role: 'view',
          angle: this.toImageAngle(v.label || v.angle),
          sortOrder: vi + 1,
        });
      });
      return {
        name: c.name.trim() || `Colour ${i + 1}`,
        hex: this.normalizeHexInput(c.hex) || this.guessHex(c.name) || NEUTRAL_HEX,
        isDefault: c.isDefault,
        sortOrder: i,
        priceOverride: c.priceOverride !== '' ? Number(c.priceOverride) : undefined,
        description: c.description.trim() || undefined,
        images: images.length ? images : undefined,
      };
    });
  }

  /** Map local colour rows onto freshly saved product colour UUIDs. */
  private syncLocalColorIds(saved: Product) {
    const list = saved.colors || [];
    const used = new Set<string>();
    this.colors.forEach((local, index) => {
      let match =
        (this.isUuid(local.id) ? list.find((c) => c.id === local.id) : null) || null;
      if (!match) {
        const hex = (this.normalizeHexInput(local.hex) || '').toLowerCase();
        const name = (local.name.trim() || `Colour ${index + 1}`).toLowerCase();
        match =
          list.find((c) => {
            if (used.has(c.id)) return false;
            const cHex = (this.normalizeHexInput(c.hex || '') || '').toLowerCase();
            return (c.name || '').toLowerCase() === name && cHex === hex;
          }) || null;
      }
      if (!match) {
        match = list.find((c) => !used.has(c.id) && c.sortOrder === index) || null;
      }
      if (!match) {
        match = list.find((c) => !used.has(c.id)) || null;
      }
      if (match?.id) {
        used.add(match.id);
        local.id = match.id;
        const n = this.normalizeHexInput(match.hex || '');
        if (n) local.hex = n;
      }
    });
  }

  save() {
    if (this.productLoadInFlight) {
      this.formError.set(
        this.loadFailed()
          ? 'This product did not finish loading, so it cannot be saved (that could overwrite its pictures). Press Try again first.'
          : 'The product is still loading — Save unlocks when every colour is in.',
      );
      return;
    }
    if (!this.flushPendingNewVariant()) {
      return;
    }
    if (!this.form.name.trim()) {
      this.formError.set('Name is required');
      return;
    }
    if (!this.selectedCategoryIds.length && !this.standalone) {
      this.formError.set('Pick at least one category so the product shows on the storefront');
      return;
    }
    const editingId = this.productId || this.persistedId;
    // Never wipe an existing product's variants with an empty colours array
    if (editingId && !this.colors.length && (this.pendingAttrProduct?.colors?.length || 0) > 0) {
      this.formError.set(
        'Colour variants failed to load. Refresh the page before saving so existing variants are not removed.',
      );
      return;
    }
    this.fixColourCodes();
    this.busy.set(true);
    this.formError.set('');

    const runSave = () => {
      const colors = this.buildColorInputs();
      const productImages: ProductWritePayload['images'] = [];
      // the product's own card image is not set here any more; one that is stored stays as it is
      if (this.form.cardImageUrl.trim() && !this.form.cardImageUrl.startsWith('data:')) {
        productImages.push({
          url: this.form.cardImageUrl.trim(),
          role: 'card',
          angle: 'front',
          sortOrder: 0,
        });
      }
      this.defaultAngles.forEach((v, i) => {
        if (!v.src || v.src.startsWith('data:')) return;
        productImages.push({
          url: v.src,
          role: 'view',
          angle: this.toImageAngle(v.label || v.angle),
          sortOrder: i + 1,
        });
      });

      const primaryId = this.selectedCategoryIds[0] || '';
      const extraCategoryIds = this.selectedCategoryIds.slice(1);
      const attributes = this.buildAttributeInputs();
      // If defs missing, don't send empty attributes (would wipe style/decoration)
      const hadAttrs = (this.pendingAttrProduct?.attributeValues || []).length > 0;
      if (!this.attrDefs().length && hadAttrs) {
        this.busy.set(false);
        this.formError.set('Attributes still loading — try Save again in a second.');
        this.loadAttrDefs(true);
        return;
      }

      const tagIds = [...this.otherTagIds, ...this.selectedBrandIds];
      const sizes = this.selectedSizeIds.map((sizeId, i) => ({
        sizeId,
        isAvailable: true,
        sortOrder: i,
      }));

      const payload: ProductWritePayload = {
        name: this.form.name.trim(),
        slug: this.form.slug.trim() || undefined,
        sku: this.form.sku.trim() || undefined,
        template: this.form.template.trim() || undefined,
        badge: this.form.badge.trim() || undefined,
        ecoTag: this.form.ecoTag.trim() || undefined,
        shortDescription: this.form.shortDescription.trim() || undefined,
        // Always sent so the description can also be cleared.
        description: this.form.description.trim(),
        basePrice:
          this.form.basePrice !== '' && this.form.basePrice != null
            ? Number(this.form.basePrice)
            : undefined,
        isActive: this.form.isActive,
        isFeatured: this.form.isFeatured,
        isStandalone: this.standalone || !primaryId,
        categoryId: primaryId || null,
        extraCategoryIds,
        tagIds,
        sizes,
        attributes,
        images: productImages.length ? productImages : undefined,
      };
      // Only include colours when we have rows (omit keeps existing on some APIs;
      // when present, ids are sent so rows update instead of full recreate wipe)
      if (colors.length) {
        payload.colors = colors;
      }

      // A hidden (Off) product is stored by the server, which then answers "not found" when it reads
      // it back for the reply. The changes are in: fetch the product and carry on with the rest of the save
      // (pictures, filters, colour tones) instead of stopping half-way.
      const write$ = editingId
        ? this.catalog.updateProduct(editingId, payload).pipe(
            catchError((err) =>
              (err as { status?: number })?.status === 404
                ? this.catalog.getProduct(editingId, true).pipe(catchError(() => throwError(() => err)))
                : throwError(() => err),
            ),
          )
        : payload.isActive === false
          ? // Created live and hidden straight after, so its id comes back (a hidden one answers "not found").
            this.catalog.createProduct({ ...payload, isActive: true }).pipe(
              switchMap((made) =>
                this.catalog.updateProduct(made.id, { isActive: false }).pipe(
                  catchError(() => of(made)),
                  switchMap(() => this.catalog.getProduct(made.id, true).pipe(catchError(() => of({ ...made, isActive: false })))),
                ),
              ),
            )
          : this.catalog.createProduct(payload);

      this.auth
        .ensureFreshAccessToken()
        .pipe(
          switchMap(() =>
            write$.pipe(
              retry({
                count: 2,
                delay: (err) => {
                  const status = (err as { status?: number })?.status;
                  if (status && status !== 0) {
                    return throwError(() => err);
                  }
                  return timer(1200);
                },
              }),
            ),
          ),
          switchMap((saved) => {
            this.persistedId = saved.id;
            this.loadedProductId = saved.id;
            this.syncLocalColorIds(saved);
            return this.uploadPendingImages(saved.id, saved).pipe(
              switchMap((uploadOk) =>
                this.catalog.getProduct(saved.id, true).pipe(
                  map((fresh) => ({ fresh, uploadOk })),
                  catchError(() => of({ fresh: saved, uploadOk })),
                ),
              ),
              catchError(() =>
                of({ fresh: saved, uploadOk: false as boolean }),
              ),
            );
          }),
        )
        .subscribe({
          next: ({ fresh, uploadOk }) => {
            this.busy.set(false);
            this.persistedId = fresh.id;
            this.loadedProductId = fresh.id;
            this.syncLocalColorIds(fresh);
            const keep = {
              rows: this.colors.map((c, i) => ({ name: this.colourName(c, i), filters: c.filters })),
              extras: this.productExtras,
            };
            const overlay = this.productOverlay();
            const toneRows = this.colors.map((c, i) => ({ name: this.colourName(c, i), tones: cleanTones(c.tones) }));
            this.applyProduct(fresh, false, keep);
            this.applyKeptTones(toneRows);
            void this.saveVariantFilters(fresh.id, keep.rows, overlay);
            void this.saveColourTones(fresh.id, toneRows);
            if (!uploadOk) {
              this.formError.set(
                'Details saved, but some images failed to upload. Fix media and hit Save again.',
              );
              return;
            }
            this.saved.emit(fresh);
          },
          error: (err) => {
            this.busy.set(false);
            this.formError.set(this.apiErrorMessage(err, 'Save failed'));
          },
        });
    };

    const start = () => {
      this.saveNote.set('');
      if (!this.attrDefs().length) {
        this.attrsLoaded = false;
        this.catalog.getAttributes().subscribe({
          next: (defs) => {
            this.attrsLoaded = true;
            this.attrDefs.set(defs.filter((d) => d.isActive !== false));
            runSave();
          },
          error: () => {
            this.attrsLoaded = false;
            runSave();
          },
        });
        return;
      }
      runSave();
    };
    // Photos still going up are let finish first, so they are neither lost nor sent twice.
    this.saveNote.set('Finishing uploads…');
    void this.uploadsSettled().then(start);
  }

  /** Text of the Save button: says what it is doing (finishing uploads, uploading images…). */
  saveLabel(): string {
    // while a product is opening, the button is waiting for it, not saving anything
    if (this.loadStage()) return 'Loading…';
    if (!this.busy()) return 'Save changes';
    return this.form.name.trim() ? this.saveNote() || 'Saving…' : 'Loading…';
  }

  onDelete() {
    const id = this.productId || this.persistedId;
    if (!id) return;
    this.formError.set('');
    this.deleteConfirmOpen.set(true);
  }

  cancelDeleteConfirm() {
    if (this.busy()) return;
    this.deleteConfirmOpen.set(false);
  }

  executeDelete() {
    const id = this.productId || this.persistedId;
    if (!id) return;
    this.busy.set(true);
    this.formError.set('');
    this.auth
      .ensureFreshAccessToken()
      .pipe(switchMap(() => this.catalog.deleteProduct(id)))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.deleteConfirmOpen.set(false);
          // Its pricing and per-product settings go too (runs in the background, never fails the delete).
          void this.cleanup.afterDelete(id);
          this.deleted.emit();
        },
        error: (err) => {
          this.busy.set(false);
          this.formError.set(this.apiErrorMessage(err, 'Could not permanently delete'));
        },
      });
  }

  private emptyForm() {
    return {
      name: '',
      slug: '',
      sku: '',
      categoryId: '',
      template: '',
      material: '',
      gender: '',
      fit: '',
      sleeve: '',
      style: [] as string[],
      priceRange: '',
      badge: '',
      ecoTag: '',
      shortDescription: '',
      description: '',
      basePrice: '' as string | number,
      isActive: true,
      isFeatured: false,
      cardImageUrl: '',
      decoration: [] as string[],
      sustainability: [] as string[],
      gsm: '',
      placements: [] as string[],
      privateLabel: [] as string[],
    };
  }

  private resetNew() {
    this.serviceAddOns = {};
    this.specs = emptySpecs();
    this.customFilterValues = {};
    this.productExtras = {};
    this.form = { ...this.emptyForm(), categoryId: this.categoryId || '' };
    this.standalone = this.startStandalone && !this.categoryId;
    this.slugTouched = false;
    this.cloneFromId = '';
    this.selectedCategoryIds = this.categoryId ? [this.categoryId] : [];
    this.selectedBrandIds = [];
    this.otherTagIds = [];
    this.selectedSizeIds = [];
    this.extraAttrs = [];
    this.syncPrimaryCategory();
    this.colors = [
      {
        id: this.uid(),
        name: 'Black',
        hex: '#1a1a1a',
        priceOverride: '',
        description: '',
        isDefault: true,
        cardImage: '',
        webShoot: [],
        filters: {},
        tones: [],
        views: DEFAULT_ANGLES.map((label) => ({ label, angle: label.toLowerCase(), src: '' })),
        selected: false,
      },
    ];
    this.defaultAngles = DEFAULT_ANGLES.map((label) => ({
      label,
      angle: label.toLowerCase(),
      src: '',
    }));
    this.focusedIndex.set(0);
    this.formError.set('');
  }

  /**
   * Opens a product in steps, so the admin sees it build up instead of waiting on an empty form:
   * 1. at once, what the product list already holds (name, details, prices, colours);
   * 2. the full product from the server (no time limit: a big one takes 20–30 s);
   * 3. each colour's pictures filled in one colour at a time.
   * Save stays locked until every step is done, so a half-loaded product can never overwrite the saved one.
   */
  private loadProduct(id: string, asClone = false) {
    const seq = ++this.loadSeq;
    this.lastLoad = { id, asClone };
    this.loadFailed.set(false);
    this.busy.set(true);
    this.productLoadInFlight = true;
    this.formError.set('');
    clearTimeout(this.slowLoadTimer);
    this.slowLoad.set(false);
    this.slowLoadTimer = setTimeout(() => this.slowLoad.set(true), 5000);

    // 1. the basics, straight away
    const preview = this.existingProducts.find((x) => x.id === id);
    let previewForm = '';
    let previewPictures = new Map<string, Pick<ColorFormRow, 'cardImage' | 'webShoot' | 'views'>>();
    if (preview) {
      this.applyProduct(preview, asClone, undefined, true);
      previewForm = JSON.stringify(this.form);
      // The product list does not hold every colour's pictures reliably, so show none of them yet:
      // each colour gets its own pictures from the full product, never somebody else's.
      for (const c of this.colors) {
        c.cardImage = '';
        c.webShoot = [];
        c.views = c.views.map((v) => ({ ...v, src: '' }));
      }
      this.defaultAngles = this.defaultAngles.map((v) => ({ ...v, src: '' }));
      previewPictures = new Map(this.colors.map((c) => [c.id, { cardImage: c.cardImage, webShoot: c.webShoot, views: c.views }]));
      this.loadingRows.set(new Set(this.colors));
      this.loadStage.set(`Details shown. Loading the pictures of ${this.colors.length || 'the'} colour${this.colors.length === 1 ? '' : 's'}…`);
    } else {
      this.loadStage.set('Loading the product…');
    }

    const finish = () => {
      this.loadingRows.set(new Set());
      clearTimeout(this.slowLoadTimer);
      this.slowLoad.set(false);
      this.loadStage.set('');
      this.busy.set(false);
      this.productLoadInFlight = false;
    };

    // 2. the full product
    this.catalog.getProduct(id).subscribe({
      next: (p) => {
        if (seq !== this.loadSeq) return; // another product was opened meanwhile
        clearTimeout(this.slowLoadTimer);
        this.slowLoad.set(false);
        // keep anything the admin typed into the details while waiting
        const typed = preview && JSON.stringify(this.form) !== previewForm ? this.form : null;
        this.applyProduct(p, asClone);
        if (typed) this.form = typed;

        // 3. fill in the colours one by one (each shows what it had in the preview until its turn)
        const rows = this.colors;
        this.loadingRows.set(new Set(rows));
        const full = rows.map((c) => ({ cardImage: c.cardImage, webShoot: c.webShoot, views: c.views }));
        rows.forEach((c) => {
          const before = previewPictures.get(c.id);
          c.cardImage = before?.cardImage ?? '';
          c.webShoot = before?.webShoot ?? [];
          c.views = before?.views ?? c.views.map((v) => ({ ...v, src: '' }));
        });
        let i = 0;
        const step = () => {
          if (seq !== this.loadSeq || this.colors !== rows) return;
          if (i >= rows.length) {
            finish();
            return;
          }
          Object.assign(rows[i], full[i]);
          this.loadingRows.update((s) => {
            const next = new Set(s);
            next.delete(rows[i]);
            return next;
          });
          this.loadStage.set(`Loaded colour ${i + 1} of ${rows.length}: ${rows[i].name || 'unnamed'}`);
          i++;
          setTimeout(step, 220);
        };
        step();
      },
      error: (err) => {
        if (seq !== this.loadSeq) return;
        clearTimeout(this.slowLoadTimer);
        this.slowLoad.set(false);
        this.loadStage.set('');
        this.busy.set(false);
        this.loadingRows.set(new Set());
        // Save stays locked: what is on screen is not the whole product
        this.productLoadInFlight = true;
        this.loadFailed.set(true);
        const msg = err?.error?.message;
        const status = err?.status;
        if (status === 502 || status === 503 || status === 504) {
          this.formError.set('The server is busy right now and could not send this product. Please try again in a moment.');
        } else if (!status || status === 0) {
          this.formError.set(
            'Failed to load product — cannot reach the API. Check your connection to threadgaff.rafehahmad.com or start the Nest backend on :3000.',
          );
        } else {
          this.formError.set(
            Array.isArray(msg) ? msg.join(', ') : msg || 'Failed to load product',
          );
        }
      },
    });
  }

  /** Opens the product again after it failed to load ("Try again"). */
  retryLoad() {
    if (this.lastLoad) this.loadProduct(this.lastLoad.id, this.lastLoad.asClone);
  }

  private applyProduct(
    p: Product,
    asClone: boolean,
    keep?: { rows: Array<{ name: string; filters: Record<string, string[]> }>; extras: Record<string, string[]> },
    /** The quick first view from the product list: skip the extra lookups, the full product follows. */
    quick = false,
  ) {
    this.pendingAttrProduct = p;
    this.knownImageIds = new Set();
    this.rememberImageIds(p);
    const fromAttrs = this.merchFromAttributes(p);
    const merch = this.parseMerch(p.shortDescription || '');
    this.form = {
      name: asClone ? `${p.name} (copy)` : p.name || '',
      slug: asClone ? '' : p.slug || '',
      sku: asClone ? '' : p.sku || '',
      categoryId: p.categoryId || p.category?.id || this.categoryId || '',
      template: p.template || '',
      material: fromAttrs.material || merch.material,
      gender: fromAttrs.gender || merch.gender,
      fit: fromAttrs.fit || merch.fit,
      sleeve: fromAttrs.sleeve || merch.sleeve || (this.isHoodieLike(p) ? 'Long' : ''),
      style: fromAttrs.style.length ? fromAttrs.style : merch.style,
      priceRange: fromAttrs.priceRange || merch.priceRange,
      badge: p.badge || '',
      ecoTag: p.ecoTag || '',
      shortDescription: this.isPackedMerch(p.shortDescription || '')
        ? ''
        : p.shortDescription || '',
      description: p.description || '',
      basePrice: p.basePrice ?? '',
      isActive: p.isActive !== false,
      isFeatured: !!p.isFeatured,
      cardImageUrl: this.ownCardImage(p),
      decoration: fromAttrs.decoration.length ? fromAttrs.decoration : merch.decoration,
      sustainability: fromAttrs.sustainability.length
        ? fromAttrs.sustainability
        : merch.sustainability,
      gsm: fromAttrs.gsm || merch.gsm,
      placements: fromAttrs.placements.length
        ? fromAttrs.placements
        : merch.placements,
      privateLabel: fromAttrs.privateLabel.length
        ? fromAttrs.privateLabel
        : merch.privateLabel,
    };
    this.serviceAddOns = { ...fromAttrs.serviceAddOns, ...merch.serviceAddOns };
    this.specs = specsOf(p);
    this.customFilterValues = { ...fromAttrs.customFilters };
    this.productExtras = {};
    this.extraAttrs = merch.extra;
    const primaryId = p.categoryId || p.category?.id || this.categoryId || '';
    const extras = [...(p.extraCategoryIds || []), ...merch.categoryIds].filter(Boolean);
    this.selectedCategoryIds = Array.from(
      new Set([...(primaryId ? [primaryId] : []), ...extras]),
    );
    this.syncPrimaryCategory();
    this.slugTouched = !asClone;
    if (asClone) this.onNameChange(this.form.name);

    const tags = p.tags || [];
    const brandTags = tags.filter(
      (t) => t.kind === 'brand' || (t.description || '').toLowerCase() === 'brand',
    );
    this.otherTagIds = tags
      .filter((t) => t.kind !== 'brand' && (t.description || '').toLowerCase() !== 'brand')
      .map((t) => t.id);
    this.selectedBrandIds = brandTags.map((t) => t.id);
    this.selectedSizeIds = (p.sizes || []).map((s) => s.sizeId).filter(Boolean);
    if (brandTags.length) {
      this.brandList.update((list) => {
        const map = new Map(list.map((b) => [b.id, b]));
        for (const b of brandTags) map.set(b.id, b);
        return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
      });
    }

    this.colors = (p.colors || []).map((c) => {
      const fromProduct = (p.images || []).filter(
        (im) => im.productColorId && im.productColorId === c.id,
      );
      const merged = this.dedupeImages([...(c.images || []), ...fromProduct]);
      // The card image is only ever the one saved as the card: an angle photo is never taken for it.
      const card = merged.find((im) => im.role === 'card')?.url || '';
      const views = this.slotsFromImages(merged);
      const galleries = merged
        .filter((im) => im.role === 'gallery' && !!im.url)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
      return {
        id: c.id || this.uid(),
        name: c.name,
        hex: this.normalizeHexInput(c.hex || '') || '',
        priceOverride: c.priceOverride != null ? String(c.priceOverride) : '',
        description: (c.description || '').trim(),
        isDefault: !!c.isDefault,
        cardImage: card,
        webShoot: galleries.map((g) => ({ url: g.url, angle: g.angle || 'other', sortOrder: g.sortOrder ?? 1 })),
        filters: {},
        tones: [],
        views: views.length
          ? views
          : DEFAULT_ANGLES.map((label) => ({ label, angle: label.toLowerCase(), src: '' })),
        selected: false,
      };
    });
    if (!this.colors.length) {
      // Do not invent a fake variant on edit — that would overwrite real colours on Save
      this.colors = [];
      this.focusedIndex.set(0);
    } else {
      this.focusedIndex.set(0);
    }
    this.liveAngleIndex.set(0);
    this.hydrateDefaultAngles(p);
    if (quick) return;
    // each colour's own filters (and the product's extra ticks) live in the site settings, by colour name
    if (keep) this.applyKept(keep.rows, keep.extras);
    else void this.loadVariantFilters(p.id);
    if (!keep) void this.loadColourTones(p.id);
  }

  /** The name a colour is saved under (the same fallback as in the colours sent on Save). */
  private colourName(c: ColorFormRow, i: number): string {
    return c.name.trim() || `Colour ${i + 1}`;
  }

  /** Puts what was just edited back onto the rebuilt colour rows (matched by colour name). */
  private applyKept(
    rows: Array<{ name: string; filters: Record<string, string[]> }>,
    extras: Record<string, string[]>,
  ) {
    const norm = (n: string) => n.toLowerCase().replace(/\s+/g, ' ').trim();
    const byName = new Map(rows.map((r) => [norm(r.name), r.filters]));
    this.colors.forEach((c, i) => (c.filters = byName.get(norm(this.colourName(c, i))) ?? {}));
    this.productExtras = extras;
  }

  /** Puts the saved filter ticks onto the colour rows (matched by colour name) and the product's extras. */
  private applyFilters(saved: {
    variants: Map<string, Record<string, string[]>>;
    product: Record<string, string[]>;
  }) {
    const norm = (n: string) => n.toLowerCase().replace(/\s+/g, ' ').trim();
    this.colors.forEach((c, i) => {
      const own = saved.variants.get(norm(this.colourName(c, i))) ?? {};
      c.filters = Object.fromEntries(Object.entries(own).map(([k, v]) => [k, [...v]]));
    });
    this.productExtras = {};
    for (const code of ['material', 'gender'] as const) {
      const more = (saved.product[code] || []).filter((v) => v.toLowerCase() !== this.form[code].toLowerCase());
      if (more.length) this.productExtras[code] = more;
    }
  }

  /** Puts the saved extra shades onto the colour rows (matched by colour name). */
  private async loadColourTones(productId: string) {
    const rows = this.colors;
    try {
      const saved = await this.colourTones.savedFor(productId);
      if (this.colors !== rows) return; // the form has moved on to another product meanwhile
      const norm = (n: string) => n.toLowerCase().replace(/\s+/g, ' ').trim();
      this.colors.forEach((c, i) => (c.tones = [...(saved.get(norm(this.colourName(c, i))) ?? [])]));
    } catch {
      /* the colours have no extra shades */
    }
  }

  /** Puts what was just edited back onto the rebuilt colour rows (matched by colour name). */
  private applyKeptTones(rows: Array<{ name: string; tones: string[] }>) {
    const norm = (n: string) => n.toLowerCase().replace(/\s+/g, ' ').trim();
    const byName = new Map(rows.map((r) => [norm(r.name), r.tones]));
    this.colors.forEach((c, i) => (c.tones = [...(byName.get(norm(this.colourName(c, i))) ?? [])]));
  }

  private async saveColourTones(productId: string, rows: Array<{ name: string; tones: string[] }>) {
    try {
      await this.colourTones.saveFor(productId, rows);
    } catch {
      this.formError.set('The product was saved, but the extra colours of its colours could not be saved. Press Save again.');
    }
  }

  private async loadVariantFilters(productId: string) {
    const rows = this.colors;
    try {
      const saved = await this.variantFilters.savedFor(productId);
      // the form may have moved on to another product meanwhile
      if (this.colors === rows) this.applyFilters(saved);
    } catch {
      /* the colours follow the product */
    }
  }

  private async saveVariantFilters(
    productId: string,
    rows: Array<{ name: string; filters: Record<string, string[]> }>,
    overlay: Record<string, string[]>,
  ) {
    try {
      await this.variantFilters.saveFor(productId, rows, overlay);
    } catch {
      this.formError.set(
        'The product was saved, but the filters set on its colours could not be saved. Press Save again.',
      );
    }
  }

  /** The product's own card image as it is stored (kept as it is on Save; it is no longer set in this editor). */
  private ownCardImage(p: Product): string {
    const own = (p.images || []).filter((i) => i.role === 'card' && !i.productColorId && !!i.url);
    return (own.find((i) => i.url.includes('/uploads/')) || own[0])?.url || '';
  }

  private isHoodieLike(p: Product): boolean {
    const t = `${p.template || ''} ${p.name || ''} ${p.slug || ''}`.toLowerCase();
    return t.includes('hood');
  }

  /**
   * Angle slots from the stored views. Each photo goes back to the slot it was saved in (its
   * sort order), so an empty first slot stays empty and a later angle never moves up into the
   * main window slot. Nothing is dropped: photos that share a slot simply follow each other.
   */
  private slotsFromImages(images: NonNullable<Product['images']>): AngleSlot[] {
    const views = images
      .filter((im) => im.role === 'view')
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const slots: AngleSlot[] = [];
    for (const im of views) {
      const at = Math.max(slots.length, (im.sortOrder ?? 1) - 1);
      while (slots.length < at) {
        const label = DEFAULT_ANGLES[slots.length] ?? `Angle ${slots.length + 1}`;
        slots.push({ label, angle: label.toLowerCase(), src: '' });
      }
      slots.push({ label: this.prettyAngleLabel(im.angle), angle: im.angle || 'front', src: im.url });
    }
    return slots;
  }

  private hydrateDefaultAngles(p: Product) {
    const productLevel = this.slotsFromImages(
      (p.images || []).filter((im) => !im.productColorId),
    );
    if (!productLevel.length) {
      if (!this.colors.length) {
        this.defaultAngles = DEFAULT_ANGLES.map((label) => ({
          label,
          angle: label.toLowerCase(),
          src: '',
        }));
      }
      return;
    }
    this.defaultAngles = productLevel;
  }

  private parseMerch(text: string) {
    const parts = text.split(' · ').map((s) => s.trim()).filter(Boolean);
    const out = {
      material: '',
      gender: '',
      fit: '',
      sleeve: '',
      style: [] as string[],
      priceRange: '',
      categoryIds: [] as string[],
      decoration: [] as string[],
      sustainability: [] as string[],
      gsm: '',
      placements: [] as string[],
      privateLabel: [] as string[],
      serviceAddOns: {} as Record<string, number>,
      extra: [] as ExtraAttr[],
    };
    for (const part of parts) {
      const idx = part.indexOf(':');
      if (idx < 0) continue;
      const key = part.slice(0, idx).trim();
      const value = part.slice(idx + 1).trim();
      if (key === 'Material') out.material = value;
      else if (key === 'Gender') out.gender = value;
      else if (key === 'Fit') out.fit = value;
      else if (key === 'Sleeve') out.sleeve = value;
      else if (key === 'Style') out.style = value.split(',').map((s) => s.trim()).filter(Boolean);
      else if (key === 'Price range') out.priceRange = value;
      else if (key === 'CategoryIds')
        out.categoryIds = value.split(',').map((s) => s.trim()).filter(Boolean);
      else if (key === 'Decoration') out.decoration = value.split(',').map((s) => s.trim()).filter(Boolean);
      else if (key === 'Sustainability')
        out.sustainability = value.split(',').map((s) => s.trim()).filter(Boolean);
      else if (key === 'GSM') out.gsm = value;
      else if (key === 'Placement' || key === 'Logo placement') {
        out.placements = value.split(',').map((s) => s.trim()).filter(Boolean);
      } else if (key === 'Private label')
        out.privateLabel = value.split(',').map((s) => s.trim()).filter(Boolean);
      else if (key === 'ServiceAddOns') {
        out.serviceAddOns = this.parseServiceAddOns(value);
      } else if (key !== 'Category' && key !== 'Brand') out.extra.push({ key, value });
    }
    return out;
  }

  private isPackedMerch(text: string): boolean {
    return /^(Material|Gender|Fit|Price range|CategoryIds|Decoration|Sustainability):/i.test(
      text.trim(),
    );
  }

  private merchFromAttributes(p: Product) {
    const out = {
      material: '',
      gender: '',
      fit: '',
      sleeve: '',
      style: [] as string[],
      priceRange: '',
      decoration: [] as string[],
      sustainability: [] as string[],
      gsm: '',
      placements: [] as string[],
      privateLabel: [] as string[],
      serviceAddOns: {} as Record<string, number>,
      customFilters: {} as Record<string, string[]>,
    };
    for (const av of p.attributeValues || []) {
      const code = av.attributeDefinition?.code || '';
      const label = av.option?.label || av.option?.value || av.valueText || '';
      const resolveMulti = (attrCode: string): string[] => {
        const def = this.attrDefs().find((d) => d.code === attrCode);
        const fromIds =
          av.optionIds
            ?.map((id) => def?.options?.find((o) => o.id === id)?.label)
            .filter((x): x is string => !!x) || [];
        if (fromIds.length) return fromIds;
        if (label) return [av.option?.label || this.prettyAngleLabel(label)];
        return [];
      };
      if (code === 'material' && label) out.material = av.option?.label || label;
      else if (code === 'gender' && label) out.gender = av.option?.label || label;
      else if (code === 'fit' && label) out.fit = av.option?.label || label;
      else if (code === 'sleeve' && label) {
        out.sleeve = av.option?.label || this.prettyAngleLabel(label);
      } else if (code === 'style') {
        out.style = resolveMulti('style');
      } else if (code === 'price_range' && label) {
        out.priceRange = av.option?.label || label;
      } else if (code === 'decoration') {
        out.decoration = resolveMulti('decoration');
      } else if (code === 'sustainability') {
        out.sustainability = resolveMulti('sustainability');
      } else if (code === 'gsm' && label) {
        out.gsm = av.option?.label || label;
      } else if (code === 'placement' || code === 'logo_placement') {
        out.placements = resolveMulti(code === 'logo_placement' ? 'logo_placement' : 'placement');
      } else if (code === 'private_label') {
        out.privateLabel = resolveMulti('private_label');
      } else if (code === 'service_addons' && av.valueText) {
        out.serviceAddOns = this.parseServiceAddOns(av.valueText);
      } else if (isCustomFilterCode(code)) {
        out.customFilters[code] = resolveMulti(code);
      }
    }
    return out;
  }

  private parseServiceAddOns(raw: string): Record<string, number> {
    const out: Record<string, number> = {};
    const text = (raw || '').trim();
    if (!text) return out;
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          const n = Number(v);
          if (k && Number.isFinite(n) && n > 0) out[k] = Math.round(n * 100) / 100;
        }
        return out;
      }
    } catch {
      // compact format: decoration|DTG Printing|1.5,placement|Front Centre|0.4
    }
    for (const part of text.split(',')) {
      const bits = part.split('|').map((s) => s.trim());
      if (bits.length < 3) continue;
      const n = Number(bits[2]);
      if (!Number.isFinite(n) || n <= 0) continue;
      out[`${bits[0]}:${bits[1]}`] = Math.round(n * 100) / 100;
    }
    return out;
  }

  private serializeServiceAddOns(): string {
    const cleaned: Record<string, number> = {};
    const keep = (kind: string, labels: string[]) => {
      for (const label of labels) {
        const key = this.addonKey(kind, label);
        const n = this.serviceAddOns[key];
        if (Number.isFinite(n) && n > 0) cleaned[key] = n;
      }
    };
    keep('decoration', this.form.decoration);
    keep('placement', this.form.placements);
    keep('private_label', this.form.privateLabel);
    if (this.form.gsm) keep('gsm', [this.form.gsm]);
    return Object.keys(cleaned).length ? JSON.stringify(cleaned) : '';
  }

  private buildAttributeInputs(): ProductAttributeInput[] {
    const defs = this.attrDefs();
    const inputs: ProductAttributeInput[] = [];
    const pick = (code: string, label: string) => {
      if (!label.trim()) return;
      const def = defs.find((d) => d.code === code);
      if (!def) return;
      const opt = this.matchOption(def, label);
      if (opt) {
        inputs.push({ attributeDefinitionId: def.id, optionId: opt.id });
        return;
      }
      const byValue = (def.options || []).find(
        (o) => o.value.toLowerCase() === label.trim().toLowerCase(),
      );
      if (byValue) {
        inputs.push({ attributeDefinitionId: def.id, optionId: byValue.id });
        return;
      }
      if (def.valueType === 'select' || def.valueType === 'multiselect') {
        return;
      }
      inputs.push({ attributeDefinitionId: def.id, valueText: label.trim() });
    };
    pick('material', this.form.material);
    pick('gender', this.form.gender);
    pick('fit', this.form.fit);
    pick('sleeve', this.form.sleeve);
    pick('price_range', this.form.priceRange);
    pick('gsm', this.form.gsm);

    const multi = (code: string, labels: string[]) => {
      if (!labels.length) return;
      const def = defs.find((d) => d.code === code);
      if (!def) return;
      const optionIds = labels
        .map((l) => this.matchOption(def, l)?.id)
        .filter((id): id is string => !!id);
      if (optionIds.length) {
        inputs.push({ attributeDefinitionId: def.id, optionIds });
      }
    };
    multi('style', this.form.style);
    multi('decoration', this.form.decoration);
    multi('sustainability', this.form.sustainability);
    multi('private_label', this.form.privateLabel);
    multi('placement', this.form.placements);
    for (const def of customFilterDefinitions(defs)) {
      multi(def.code, this.customFilterValues[def.code] || []);
    }

    const addOnsJson = this.serializeServiceAddOns();
    const addOnDef = defs.find((d) => d.code === 'service_addons');
    if (addOnDef && addOnsJson) {
      inputs.push({ attributeDefinitionId: addOnDef.id, valueText: addOnsJson });
    }

    const specsJson = serializeSpecs(this.specs);
    const specsDef = defs.find((d) => d.code === PRODUCT_SPECS_CODE);
    if (specsDef && specsJson) {
      inputs.push({ attributeDefinitionId: specsDef.id, valueText: specsJson });
    }
    return inputs;
  }

  private matchOption(def: AttributeDefinition, label: string) {
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/[’']/g, '')
        .replace(/£/g, '')
        .replace(/[^a-z0-9]+/g, '');
    const target = norm(label);
    return (def.options || []).find(
      (o) => norm(o.label) === target || norm(o.value) === target,
    );
  }

  /** True when any photo is still only on this computer (picked but not uploaded yet). */
  private hasPendingImages(): boolean {
    const local = (s: string | undefined) => !!s && s.startsWith('data:');
    return (
      this.defaultAngles.some((v) => local(v.src)) ||
      this.colors.some(
        (c) => local(c.cardImage) || c.views.some((v) => local(v.src)) || c.webShoot.some((g) => local(g.url)),
      )
    );
  }

  private uploadPendingImages(productId: string, saved: Product) {
    // Nothing waiting to go up: no need to look the product up again here.
    if (!this.hasPendingImages()) return of(true);
    // Refetch so we always have real color UUIDs after create/replace
    return this.catalog.getProduct(productId, true).pipe(
      catchError(() => of(saved)),
      switchMap((fresh) => {
        this.syncLocalColorIds(fresh);
        return this.runImageUploads(productId, fresh);
      }),
    );
  }

  private runImageUploads(productId: string, saved: Product) {
    type UploadMeta = {
      role: string;
      angle: string;
      sortOrder: number;
      productColorId?: string;
      altText?: string;
    };
    const jobs: import('rxjs').Observable<unknown>[] = [];
    let missingColorLink = false;
    let sent = 0;

    const queue = (dataUrl: string, meta: UploadMeta) => {
      if (!dataUrl?.startsWith('data:')) return;
      try {
        const file = this.dataUrlToFile(
          dataUrl,
          `${meta.role}-${meta.angle || meta.sortOrder}.jpg`,
        );
        jobs.push(
          from(
            this.gate
              .run(() => this.uploadAdaptive(productId, file, meta))
              .finally(() => this.saveNote.set(`Uploading images ${++sent} of ${jobs.length}…`)),
          ),
        );
      } catch {
        /* skip bad data URLs */
      }
    };

    const matchSavedColor = (local: ColorFormRow, index: number) => {
      const list = saved.colors || [];
      if (this.isUuid(local.id)) {
        const byId = list.find((c) => c.id === local.id);
        if (byId) return byId;
      }
      const hex = this.normalizedHex(local.hex).toLowerCase();
      const name = (local.name.trim() || `Colour ${index + 1}`).toLowerCase();
      const normHex = (h: string) => {
        const n = this.normalizeHexInput(h || '') || '';
        return n;
      };
      return (
        list.find(
          (c) =>
            (c.name || '').toLowerCase() === name &&
            normHex(c.hex || '') === hex,
        ) ||
        list.find((c) => c.sortOrder === index) ||
        list[index] ||
        null
      );
    };

    this.defaultAngles.forEach((v, i) => {
      if (v.src.startsWith('data:')) {
        queue(v.src, {
          role: 'view',
          angle: this.toImageAngle(v.label || v.angle),
          sortOrder: i + 1,
        });
      }
    });
    this.colors.forEach((c, i) => {
      const savedColor = matchSavedColor(c, i);
      const productColorId = savedColor?.id;
      if (savedColor?.id && this.colors[i]) {
        this.colors[i].id = savedColor.id;
      }
      const hasPending =
        c.cardImage.startsWith('data:') ||
        c.views.some((v) => v.src.startsWith('data:')) ||
        c.webShoot.some((g) => g.url.startsWith('data:'));
      if (hasPending && !productColorId) {
        missingColorLink = true;
        return;
      }
      if (c.cardImage.startsWith('data:')) {
        queue(c.cardImage, {
          role: 'card',
          angle: 'front',
          sortOrder: 0,
          productColorId,
        });
      }
      c.views.forEach((v, vi) => {
        if (v.src.startsWith('data:')) {
          queue(v.src, {
            role: 'view',
            angle: this.toImageAngle(v.label || v.angle),
            sortOrder: vi + 1,
            productColorId,
          });
        }
      });
      for (const g of c.webShoot) {
        if (g.url.startsWith('data:')) {
          queue(g.url, { role: 'gallery', angle: this.toImageAngle(g.angle), sortOrder: g.sortOrder, productColorId });
        }
      }
    });

    if (missingColorLink && !jobs.length) {
      return of(false);
    }
    if (!jobs.length) return of(true);
    this.saveNote.set(`Uploading images 0 of ${jobs.length}…`);
    return forkJoin(jobs).pipe(
      map(() => !missingColorLink),
      catchError(() => of(false)),
    );
  }

  private isUuid(value: string | null | undefined): boolean {
    return !!value &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value,
      );
  }

  private prettyAngleLabel(angle: string | null | undefined): string {
    const raw = (angle || 'front').trim();
    if (!raw) return 'Angle';
    return raw
      .split(/[-_\s]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  private dedupeImages(
    images: NonNullable<Product['images']>,
  ): NonNullable<Product['images']> {
    const seen = new Set<string>();
    const out: NonNullable<Product['images']> = [];
    for (const im of images) {
      const key = `${im.role}|${im.angle}|${im.url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(im);
    }
    return out;
  }

  private dataUrlToFile(dataUrl: string, filename: string): File {
    const [header, b64] = dataUrl.split(',');
    const mime = /data:(.*?);/.exec(header)?.[1] || 'image/jpeg';
    const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' } as Record<string, string>)[mime] || 'jpg';
    filename = filename.replace(/\.[a-z0-9]+$/i, '') + '.' + ext;
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new File([arr], filename, { type: mime });
  }

  private syncPrimaryCategory() {
    this.form.categoryId = this.selectedCategoryIds[0] || '';
    this.standalone = !this.form.categoryId;
  }

  private slugify(s: string): string {
    return s
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 180);
  }

  private toImageAngle(raw: string): string {
    const allowed = new Set([
      'front',
      'back',
      'sleeve',
      'collar',
      'front-right',
      'front-left',
      'back-right',
      'back-left',
      'side',
      'detail',
      'other',
    ]);
    const key = this.slugify(raw || '');
    return allowed.has(key) ? key : 'other';
  }

  private uid(): string {
    return 'c_' + Math.random().toString(36).slice(2, 10);
  }

  private apiErrorMessage(err: unknown, fallback: string): string {
    const e = err as {
      status?: number;
      message?: string;
      error?: { message?: string | string[]; error?: string; statusCode?: number };
    };
    const status = e?.status ?? e?.error?.statusCode;
    if (!status || status === 0) {
      // no answer at all: the connection dropped (there is no time limit in the app)
      return 'The connection to the server dropped before it answered. Your changes may already be saved: reload the product to check, then Save again if anything is missing.';
    }
    if (status === 401) {
      return 'Session expired — sign out, sign in again, then retry Save.';
    }
    if (status === 403) {
      return 'You need catalog manage permission to do this.';
    }
    if (status >= 500) {
      return 'Server error while saving. Wait a moment and try again.';
    }
    const msg = e?.error?.message ?? e?.message;
    if (Array.isArray(msg)) return this.friendly(msg.join(', '));
    if (typeof msg === 'string' && msg.trim()) return this.friendly(msg);
    if (typeof e?.error?.error === 'string' && e.error.error.trim()) {
      return e.error.error;
    }
    return fallback;
  }

  private readImage(event: Event, _maxPx: number, _quality: number): Promise<string> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return Promise.reject();
    return this.readFile(file);
  }

  /** One chosen photo as a data URL (see the note inside on what is kept). */
  private readFile(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject();
      reader.onload = () => {
        const img = new Image();
        // The photo is kept exactly as it was shot: same file bytes, same size, same format,
        // same background. Only a truly huge file (over 8 MB) is scaled down, and then at high
        // quality. (If the server later refuses a big file, uploadAdaptive() shrinks it step by step.)
        const original = String(reader.result || '');
        if (file.size <= 8 * 1024 * 1024) {
          resolve(original);
          return;
        }
        img.onload = () => {
          const scale = Math.min(1, 4096 / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(original);
            return;
          }
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.95));
        };
        img.onerror = () => resolve(original);
        img.src = original;
      };
      reader.readAsDataURL(file);
    });
  }
}
