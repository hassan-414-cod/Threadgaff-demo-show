import {
  Component,
  DestroyRef,
  HostListener,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, catchError, forkJoin, map, of } from 'rxjs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AttributeDefinition, CatalogService } from '../../core/services/catalog.service';
import { AttributeImagesService } from '../../core/services/attribute-images.service';
import { SiteSettingsService } from '../../core/services/site-settings.service';
import { SwatchVisibilityService } from '../../core/services/swatch-visibility.service';
import { ColourTonesService } from '../../core/services/colour-tones.service';
import { VariantFiltersService } from '../../core/services/variant-filters.service';
import { FadeInDirective } from '../../shared/fade-in.directive';
import { Category, Product } from '../../core/models/catalog.models';
import { genderMatchesFilter } from '../../core/utils/gender';
import { priceLabel as formatProductPrice } from '../../core/utils/price';
import { calculatorPricesInUse, cardPriceLabel, publicPriceOf } from '../../core/utils/public-prices';
import { cardDescription } from '../../core/utils/description';
import {
  BUILTIN_FILTERS,
  customFilterDefinitions,
  filterOptionLabels,
  filterTitle,
} from '../../core/utils/filters';

/** One checklist in the filter panel. */
interface FilterGroup {
  code: string;
  title: string;
  options: string[];
}

interface FilterChip {
  code: string;
  title: string;
  value: string;
}

/** The extra built-in checklists the shop has always had besides the three managed filters. */
const EXTRA_FILTERS = [
  { code: 'fit', title: 'Fit' },
  { code: 'sleeve', title: 'Sleeve' },
  { code: 'style', title: 'Style' },
];

/** A catalogue's variants, in the order of the admin list. */
interface Section {
  key: string;
  title: string;
  items: Product[];
}

/** An attribute value that has a picture (shown when the customer clicks it). */
interface Pill {
  key: string;
  title: string;
  label: string;
  url: string;
}

/** One colour of a product in a tile's swatch row, with its first web shoot photo (the model). */
interface Swatch {
  id: string;
  name: string;
  hex: string;
  pic: string;
}

/** One product, shown in its main colour with that colour's own main picture. */
interface Tile {
  key: string;
  product: Product;
  colorId: string;
  colorName: string;
  hex: string;
  pic: string;
  /** Every colour of its product that has a picture: the row of colour dots under the tile. */
  swatches: Swatch[];
  /** The first colour of its product: it carries the product's anchor and attribute pictures. */
  first: boolean;
}

/** The tiles of one catalogue, under its heading. */
interface TileSection {
  key: string;
  title: string;
  tiles: Tile[];
  /** How many products the catalogue has (a product opened with "Show all" is still one). */
  count: number;
}

/** One picture in the viewer. */
interface Shot {
  url: string;
  label: string;
  colorId: string | null;
}

/**
 * The shop. Home sends a customer here by catalogue; this page shows every product once, in its main
 * colour (the first colour in the admin order) with that colour's first web shoot photo (the model),
 * the product name and price. Products are grouped under a heading per catalogue (T-Shirts, Hoodies…)
 * in the admin order of the catalogues. The colour dots under a tile switch it to another colour of the
 * product, showing that colour's first web shoot photo. Everything else (the other models, web shoot
 * photos and angles) is in the Custom Designer, which a click opens in the shown colour. Attribute
 * values that have a picture show it when clicked. Catalogue tabs, filters and sort are here too.
 */
@Component({
  selector: 'tg-products-page',
  standalone: true,
  imports: [RouterLink, FadeInDirective],
  template: `
    <div class="shop">
      <nav class="shop-tabs" aria-label="Catalogues">
        <div class="shop-tabs-inner">
          <div class="tab-row" role="tablist">
            <button
              type="button"
              role="tab"
              class="tab"
              [class.on]="!selectedSlug()"
              [attr.aria-selected]="!selectedSlug()"
              (click)="selectCollection(null)"
            >
              All
            </button>
            @for (c of collections(); track c.id) {
              <button
                type="button"
                role="tab"
                class="tab"
                [class.on]="selectedSlug() === c.slug"
                [attr.aria-selected]="selectedSlug() === c.slug"
                (click)="selectCollection(c)"
              >
                {{ c.name }}
              </button>
            }
          </div>
          <button
            type="button"
            class="tab tab-filter"
            [class.on]="filtersOpen()"
            [attr.aria-expanded]="filtersOpen()"
            aria-controls="shopFilters"
            (click)="toggleFilters()"
          >
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>
            Filters
            @if (chips().length) {
              <span class="tab-count">{{ chips().length }}</span>
            }
          </button>
        </div>
      </nav>

      @if (filtersOpen()) {
        <section id="shopFilters" class="shop-filters" aria-label="Filters">
          <div class="shop-filters-inner">
            @for (g of groups(); track g.code) {
              <fieldset class="fgroup">
                <legend>{{ g.title }}</legend>
                <div class="fopts">
                  @for (opt of g.options; track opt) {
                    <label class="fopt" [class.on]="isPicked(g.code, opt)">
                      <input type="checkbox" [checked]="isPicked(g.code, opt)" (change)="toggleOption(g.code, opt, $event)" />
                      <span>{{ opt }}</span>
                    </label>
                  }
                </div>
              </fieldset>
            } @empty {
              <p class="fnote">No filters have been set up yet.</p>
            }
          </div>
        </section>
      }

      <section class="shop-body">
        <h1 class="sr-only">Our product range</h1>
        <div class="shop-toolbar">
          <span class="count" aria-live="polite">
            @if (busy()) {
              Loading products…
            } @else {
              {{ tiles().length }} {{ tiles().length === 1 ? 'product' : 'products' }}
              @if (chips().length && tiles().length !== allCount()) {
                <span class="of">of {{ allCount() }}</span>
              }
            }
            @if (attrPending() && chips().length) {
              <span class="of">· loading filter details…</span>
            }
          </span>
          <p class="designer-note">
            Design your garment your way, custom, in the
            <a routerLink="/designer">Custom Designer →</a>
          </p>
          <label class="sort"
            >Sort by
            <select [value]="sort()" (change)="onSort($event)">
              <option value="featured">Default order</option>
              <option value="price-asc">Price: low to high</option>
              <option value="price-desc">Price: high to low</option>
              <option value="name">Name A–Z</option>
            </select>
          </label>
        </div>

        @if (chips().length) {
          <div class="chips" aria-label="Active filters">
            @for (chip of chips(); track chip.code + chip.value) {
              <button type="button" class="chip" (click)="removeChip(chip)" [attr.title]="'Remove ' + chip.title + ': ' + chip.value">
                <span class="chip-type">{{ chip.title }}</span>
                <span class="chip-val">{{ chip.value }}</span>
                <span aria-hidden="true">×</span>
              </button>
            }
            <button type="button" class="chip-reset" (click)="resetFilters()">Reset all</button>
          </div>
        }

        @if (error()) {
          <div class="alert alert-error">{{ error() }}</div>
        }

        @if (!busy() && !tiles().length && !error()) {
          <p class="empty">
            @if (chips().length) {
              No products match these filters.
              <button type="button" class="link" (click)="resetFilters()">Reset filters</button>
            } @else {
              No products in this catalogue yet.
            }
          </p>
        }

        @for (s of tileSections(); track s.key) {
        <section class="cat" [attr.aria-label]="s.title">
          <h2 class="cat-head" [attr.id]="'cat-' + s.key">{{ s.title }}<span class="cat-count">{{ s.count }}</span></h2>
          <div class="grid">
          @for (t of s.tiles; track t.key) {
            <article class="prod" [attr.id]="t.first ? 'p-' + t.product.id : null" [attr.data-colour]="viewOf(t).colorName" [class.flash]="t.first && flashId() === t.product.id">
              @let v = viewOf(t);
              <a
                class="prod-pic"
                [routerLink]="['/designer']"
                [queryParams]="designerParams(t.product, v.colorId)"
                [attr.aria-label]="'Customise ' + t.product.name"
                (pointerenter)="catalog.prefetchProduct(t.product.id)"
                (touchstart)="catalog.prefetchProduct(t.product.id)"
              >
                <span class="prod-frame">
                  @if (v.pic) {
                    <img tgFadeIn [src]="v.pic" [alt]="t.product.name" loading="lazy" decoding="async" />
                  } @else {
                    <span class="prod-empty">No picture yet</span>
                  }
                </span>
              </a>
              <h3 class="prod-name">
                <a [routerLink]="['/designer']" [queryParams]="designerParams(t.product, v.colorId)">{{ t.product.name }}</a>
              </h3>
              @if (descOf(t.product, v.colorId); as d) {
                <p class="prod-desc" [attr.title]="d">{{ d }}</p>
              }
              <div class="prod-price">{{ priceLabel(t.product, v.colorId) }}</div>
              @if (t.swatches.length > 1 && !swatchVis.hiddenOnShop(t.product.id) && !isExpanded(t.product.id)) {
                <div class="swatches" role="group" aria-label="Colours">
                  @for (x of t.swatches; track x.id) {
                    <button
                      type="button"
                      class="sw"
                      [class.on]="x.id === v.colorId"
                      [style.background]="tones.background(t.product.id, x.name, x.hex)"
                      [attr.aria-label]="x.name"
                      [attr.aria-pressed]="x.id === v.colorId"
                      (click)="pickColour(t, x.id)"
                    ></button>
                  }
                </div>
              }
              <!-- Customers can open a product shown as one tile (the admin's choice) but not fold an open one back. -->
              @if (canExpand(t.product.id) && !isExpanded(t.product.id)) {
                <button
                  type="button"
                  class="show-all"
                  aria-expanded="false"
                  [attr.aria-label]="'Show all variants of ' + t.product.name"
                  (click)="toggleExpanded(t.product.id)"
                >Show all</button>
              }

              @if (t.first && pillsOf(t.product).length) {
                <div class="pills" aria-label="Attributes">
                  @for (pl of pillsOf(t.product); track pl.key) {
                    <button type="button" class="pill" (click)="openAttribute(t.product, pl)" [attr.aria-label]="pl.title + ': ' + pl.label + ' — show picture'">
                      <img [src]="pl.url" alt="" loading="lazy" decoding="async" />
                      <span><b>{{ pl.title }}</b> {{ pl.label }}</span>
                    </button>
                  }
                </div>
              }
            </article>
          }
          </div>
        </section>
        }
      </section>

      @if (viewer(); as v) {
        <div class="lb" role="dialog" aria-modal="true" [attr.aria-label]="v.product.name" (click)="closeViewer()">
          <div class="lb-panel" (click)="$event.stopPropagation()">
            <button type="button" class="lb-close" (click)="closeViewer()" aria-label="Close">×</button>
            <div class="lb-stage">
              @if (v.list.length > 1) {
                <button type="button" class="lb-nav lb-prev" (click)="step(-1)" aria-label="Previous picture">‹</button>
              }
              <img tgFadeIn [src]="v.list[v.index].url" [alt]="v.product.name + ' ' + v.list[v.index].label" decoding="async" />
              @if (v.list.length > 1) {
                <button type="button" class="lb-nav lb-next" (click)="step(1)" aria-label="Next picture">›</button>
              }
            </div>
            <div class="lb-cap">
              <div>
                <strong>{{ v.product.name }}</strong>
                <span>{{ v.list[v.index].label }}</span>
                @if (v.list.length > 1) {
                  <em>{{ v.index + 1 }} / {{ v.list.length }}</em>
                }
              </div>
              <a class="pc-mini pc-mini-fill" [routerLink]="['/designer']" [queryParams]="designerParams(v.product, v.list[v.index].colorId)" (click)="closeViewer()">
                Customise in the designer →
              </a>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .shop { background: var(--paper); min-height: 60vh; }

    /* tab bar: jump between catalogues, switch the filters on and off */
    .shop-tabs {
      position: sticky;
      top: 0;
      z-index: 20;
      background: color-mix(in srgb, var(--paper) 94%, transparent);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--line);
    }
    .shop-tabs-inner {
      max-width: 1360px;
      margin: 0 auto;
      padding: 10px 28px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    .tab-row { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; flex: 1; min-width: 0; padding: 2px 0; }
    .tab-row::-webkit-scrollbar { display: none; }
    .tab {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      border: 1px solid var(--line);
      background: var(--panel);
      color: var(--ink);
      border-radius: 999px;
      padding: 8px 16px;
      font-family: 'Montserrat', sans-serif;
      font-size: 0.68rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      cursor: pointer;
      transition: background 0.2s, color 0.2s, border-color 0.2s;
    }
    .tab:hover { border-color: var(--forest); }
    .tab.on { background: var(--forest); border-color: var(--forest); color: #fff; }
    .tab-filter { flex: none; }
    .tab-count {
      background: #fff;
      color: var(--forest);
      border-radius: 999px;
      min-width: 18px;
      padding: 1px 6px;
      font-size: 0.62rem;
      text-align: center;
    }
    .tab:not(.on) .tab-count { background: var(--forest); color: #fff; }

    /* filter panel */
    .shop-filters { background: var(--forest-tint); border-bottom: 1px solid var(--line); animation: shopOpen 0.25s ease both; }
    @keyframes shopOpen { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
    .shop-filters-inner {
      max-width: 1360px;
      margin: 0 auto;
      padding: 18px 28px 22px;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 18px 28px;
    }
    .fgroup { border: 0; margin: 0; padding: 0; min-width: 0; }
    .fgroup legend {
      padding: 0 0 9px;
      font-family: 'Montserrat', sans-serif;
      font-size: 0.64rem;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--ink);
    }
    .fopts { display: flex; flex-wrap: wrap; gap: 7px; }
    .fopt {
      display: inline-flex;
      align-items: center;
      border: 1px solid var(--line);
      background: var(--panel);
      border-radius: 999px;
      padding: 6px 12px;
      font-size: 0.74rem;
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s, color 0.15s;
    }
    .fopt input { position: absolute; opacity: 0; pointer-events: none; }
    .fopt:hover { border-color: var(--forest); }
    .fopt.on { background: var(--forest); border-color: var(--forest); color: #fff; }
    .fopt:has(input:focus-visible) { outline: 2px solid var(--forest); outline-offset: 2px; }
    .fnote { margin: 0; color: var(--muted); font-size: 0.8rem; }

    /* the page title is read by screen readers only: the catalogue headings below it are what a customer sees */
    .sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }

    .shop-body { max-width: 1360px; margin: 0 auto; padding: 22px 28px 72px; }
    .shop-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin: 6px 0 14px; }
    .count { font-size: 0.74rem; color: var(--muted); }
    .count .of { margin-left: 4px; }
    /* a note in the middle of the bar, between the count and the sort: the Custom Designer is where a garment is made to order */
    .designer-note { flex: 1 1 auto; margin: 0; text-align: center; font-size: 0.76rem; color: var(--muted); }
    .designer-note a { color: var(--forest); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; white-space: nowrap; }
    .designer-note a:hover { color: var(--ink); }
    .sort { display: inline-flex; align-items: center; gap: 10px; font-size: 0.72rem; color: var(--muted); }
    .sort select {
      font: inherit;
      color: var(--ink);
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 4px;
      padding: 6px 10px;
    }
    .chips { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 16px; }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 1px solid var(--line);
      background: var(--panel);
      color: var(--ink);
      border-radius: 999px;
      padding: 5px 10px;
      font: inherit;
      font-size: 0.72rem;
      cursor: pointer;
    }
    .chip:hover { border-color: var(--forest); }
    .chip-type { font-weight: 700; font-size: 0.6rem; letter-spacing: 0.05em; text-transform: uppercase; color: var(--muted); }
    .chip-val { font-weight: 600; }
    .chip-reset, .link { background: none; border: 0; padding: 0; font: inherit; font-size: 0.72rem; color: var(--muted); text-decoration: underline; cursor: pointer; }
    .empty { color: var(--muted); font-size: 0.9rem; margin: 28px 0; }

    /* the catalogues, each under its own heading: T-Shirts, Hoodies … */
    .cat { margin-top: 18px; }
    .cat + .cat { margin-top: 68px; }
    .cat-head {
      display: flex; align-items: baseline; gap: 12px; margin: 0 0 22px; padding-bottom: 12px;
      border-bottom: 1px solid var(--line);
      font-family: 'Montserrat', sans-serif; font-size: 1.15rem; font-weight: 600;
      letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink);
    }
    .cat-count { font-size: 0.72rem; font-weight: 500; letter-spacing: 0.04em; color: var(--muted); }
    /* the products of a catalogue: one main picture per product, four across, name / price / colours underneath */
    .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 48px 28px; align-items: start; margin-top: 18px; }
    .cat .grid { margin-top: 0; }
    .prod { display: flex; flex-direction: column; align-items: center; min-width: 0; text-align: center; }
    .prod-pic { display: block; width: 100%; }
    /* The window follows its picture's proportions so the whole picture shows, but never gets taller than about
       4:5 (a little more, so a 3:4 picture is untouched): a very tall picture is shown whole with a plain margin
       at the sides, so one tile cannot stretch the whole row. */
    .prod-frame { display: block; overflow: hidden; background: #fff; border-radius: 8px; container-type: inline-size; }
    .prod-frame img {
      display: block;
      width: 100%;
      height: auto;
      max-height: 130cqw;
      object-fit: contain;
      transition: transform 0.35s ease, opacity 0.5s ease, filter 0.6s ease;
    }
    /* the photo sharpens in from a soft blur once it has arrived */
    .prod-frame img.tg-pending { opacity: 0; filter: blur(14px); }
    /* while the picture is on its way the window holds a portrait place, so the page does not jump */
    .prod-frame:has(img.tg-pending) {
      aspect-ratio: 4 / 5;
      background: var(--tg-ph);
      animation: tgPh 1.6s linear infinite;
    }
    .prod-pic:hover img { transform: scale(1.04); }
    .prod-pic:focus-visible { outline: 2px solid var(--forest); outline-offset: 4px; border-radius: 10px; }
    .prod-empty { display: grid; place-items: center; aspect-ratio: 4 / 5; color: var(--muted); font-size: 0.78rem; }
    .prod-name {
      margin: 14px 0 0;
      padding: 2px 6px;
      font-family: 'Montserrat', sans-serif;
      font-size: 0.74rem;
      font-weight: 500;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      line-height: 1.3;
      overflow-wrap: anywhere;
      border-radius: 6px;
      transition: background 0.4s ease;
    }
    .prod-name a { color: inherit; text-decoration: none; }
    .prod-name a:hover { text-decoration: underline; text-underline-offset: 3px; }
    .prod.flash .prod-name { background: color-mix(in srgb, var(--forest) 14%, transparent); }
    .prod-desc {
      margin: 4px 0 0;
      font-size: 0.74rem;
      line-height: 1.4;
      color: var(--muted);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .prod-price { margin-top: 6px; font-size: 0.74rem; color: var(--muted); }
    .swatches { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; max-width: 100%; margin-top: 12px; }
    /* a small pill under the tile: opens every colour variant of the product as its own tile, and closes them again */
    .show-all {
      margin-top: 10px; padding: 3px 12px; border: 1px solid var(--line, #d8d4cb); border-radius: 999px;
      background: transparent; color: var(--muted); font: inherit; font-size: 0.68rem; font-weight: 600;
      letter-spacing: 0.04em; cursor: pointer; transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }
    .show-all:hover { background: #fff; color: var(--ink, #1a1a1a); border-color: var(--ink, #1a1a1a); }
    .show-all:focus-visible { outline: 2px solid var(--forest, #3d4b37); outline-offset: 2px; }
    .show-all.is-open { color: var(--forest, #3d4b37); border-color: var(--forest, #3d4b37); }
    .sw {
      flex: none;
      width: 16px;
      height: 16px;
      padding: 0;
      border-radius: 50%;
      border: 1px solid rgba(0, 0, 0, 0.2);
      cursor: pointer;
      transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    .sw:hover, .sw:focus-visible { transform: scale(1.2); border-color: var(--ink); outline: none; }
    .sw.on { box-shadow: 0 0 0 2px var(--paper), 0 0 0 3px var(--ink); }

    .pills { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin: 14px 0 0; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      border: 1px solid var(--line);
      background: var(--panel);
      color: var(--ink);
      border-radius: 999px;
      padding: 4px 14px 4px 4px;
      font: inherit;
      font-size: 0.74rem;
      cursor: pointer;
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    .pill:hover { border-color: var(--forest); box-shadow: 0 2px 8px rgba(40, 36, 28, 0.1); }
    .pill img { width: 28px; height: 28px; border-radius: 50%; object-fit: cover; flex: none; }
    .pill b { font-family: 'Montserrat', sans-serif; font-size: 0.6rem; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); margin-right: 4px; }


    /* viewer */
    .lb {
      position: fixed;
      inset: 0;
      z-index: 200;
      background: rgba(20, 22, 16, 0.78);
      display: grid;
      place-items: center;
      padding: 24px;
      animation: lbIn 0.2s ease both;
      overscroll-behavior: contain;
    }
    @keyframes lbIn { from { opacity: 0; } to { opacity: 1; } }
    .lb-panel { position: relative; width: min(960px, 100%); max-height: 100%; display: flex; flex-direction: column; background: var(--panel); border-radius: 16px; overflow: hidden; }
    .lb-close {
      position: absolute;
      top: 10px;
      right: 10px;
      z-index: 3;
      width: 36px;
      height: 36px;
      border-radius: 50%;
      border: 1px solid var(--line);
      background: rgba(255, 255, 255, 0.92);
      font-size: 1.4rem;
      line-height: 1;
      cursor: pointer;
    }
    .lb-stage { position: relative; background: #fff; display: grid; place-items: center; min-height: 280px; padding: 14px; flex: 1; min-height: 0; }
    .lb-stage img { max-width: 100%; max-height: min(70vh, 720px); object-fit: contain; transition: opacity 0.3s ease; }
    .lb-stage img.tg-pending { opacity: 0; }
    .lb-nav {
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      width: 42px;
      height: 42px;
      border-radius: 50%;
      border: 1px solid var(--line);
      background: rgba(255, 255, 255, 0.92);
      font-size: 1.7rem;
      line-height: 1;
      cursor: pointer;
      z-index: 2;
    }
    .lb-prev { left: 12px; }
    .lb-next { right: 12px; }
    .lb-nav:hover, .lb-close:hover { border-color: var(--forest); }
    .lb-cap { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding: 14px 18px; border-top: 1px solid var(--line); }
    .lb-cap div { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
    .lb-cap strong { font-size: 0.95rem; }
    .lb-cap span { color: var(--muted); font-size: 0.82rem; }
    .lb-cap em { font-style: normal; color: var(--muted); font-size: 0.74rem; }

    @media (max-width: 1100px) {
      .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 40px 22px; }
    }
    @media (max-width: 900px) {
      .shop-tabs-inner, .shop-body, .shop-filters-inner { padding-left: 18px; padding-right: 18px; }
      .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 32px 14px; }
    }
    @media (max-width: 700px) {
      .designer-note { order: 3; flex-basis: 100%; text-align: left; }
    }
    @media (max-width: 560px) {
      .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 26px 10px; }
      .prod-name { font-size: 0.68rem; }
      .prod-desc { font-size: 0.66rem; }
    }
    @media (prefers-reduced-motion: reduce) {
      .shop-filters, .lb { animation: none; }
      .prod-frame:has(img.tg-pending) { animation: none; }
    }
  `,
})
export class ProductsPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly attrImages = inject(AttributeImagesService);
  readonly swatchVis = inject(SwatchVisibilityService);
  /** The extra shades of two-tone colours: a colour dot is split into them. */
  readonly tones = inject(ColourTonesService);
  private readonly variants = inject(VariantFiltersService);
  readonly catalog = inject(CatalogService);
  readonly site = inject(SiteSettingsService);

  readonly collections = signal<Category[]>([]);
  readonly selectedSlug = signal<string | null>(null);
  readonly products = signal<Product[]>([]);
  /** Ids of the categories the site shows; null when they could not be read (nothing is left out then). */
  private readonly visibleCats = signal<Set<string> | null>(null);
  /** True once the shown categories are known (or could not be read). */
  private readonly catsKnown = signal(false);
  /** Products whose category is off the site are not shown (nothing is deleted). */
  private readonly shown = computed(() => (this.catsKnown() ? this.products().filter((p) => this.isShown(p)) : []));
  /** True while the list or the shown categories are still on their way. */
  readonly busy = computed(() => this.loading() || !this.catsKnown());
  readonly loading = signal(true);
  readonly error = signal('');
  readonly attrDefs = signal<AttributeDefinition[]>([]);
  readonly filtersOpen = signal(false);
  readonly sort = signal('featured');
  /** Ticked checklist items, by filter code. */
  readonly picked = signal<Record<string, Set<string>>>({});
  /** True while the attribute details the filters need are still being fetched. */
  readonly attrPending = signal(false);

  /** The picture open in the viewer (an attribute picture). */
  readonly viewer = signal<{ product: Product; list: Shot[]; index: number } | null>(null);
  /** The variant just jumped to from an address (?product=…), highlighted for a moment. */
  readonly flashId = signal<string | null>(null);

  /** The products whose full record (attributes) has been fetched. */
  private readonly detailed = new Map<string, Product>();
  private loadedSlug: string | null | undefined;
  /** The product list request in flight: a newer catalogue click cancels it, so an older answer never lands last. */
  private listSub?: Subscription;
  private wantedProduct: string | null = null;
  private hydrateTimer: ReturnType<typeof setTimeout> | null = null;
  private hydrating = false;

  /** The checklists: the managed filters (unless hidden), fit / sleeve / style, and added ones. */
  readonly groups = computed<FilterGroup[]>(() => {
    const defs = this.attrDefs();
    const labels = (code: string) => this.withOwn(code, filterOptionLabels(defs.find((d) => d.code === code)));
    const out: FilterGroup[] = [];
    for (const b of BUILTIN_FILTERS) {
      if (this.site.isFilterHidden(b.code)) continue;
      const options = labels(b.code);
      if (options.length) out.push({ code: b.code, title: b.title, options });
    }
    for (const e of EXTRA_FILTERS) {
      const options = labels(e.code);
      if (options.length) out.push({ code: e.code, title: e.title, options });
    }
    for (const d of customFilterDefinitions(defs)) {
      if (this.site.isFilterHidden(d.code)) continue;
      const options = this.withOwn(d.code, filterOptionLabels(d));
      if (options.length) out.push({ code: d.code, title: d.name, options });
    }
    return out;
  });

  readonly chips = computed<FilterChip[]>(() => {
    const out: FilterChip[] = [];
    for (const g of this.groups()) {
      for (const value of this.picked()[g.code] || []) out.push({ code: g.code, title: g.title, value });
    }
    return out;
  });

  readonly filtered = computed<Product[]>(() => {
    let list = [...this.shown()];
    // The filters are applied per colour variant (see tiles), so every product is kept here.
    switch (this.sort()) {
      case 'price-asc':
        return list.sort((a, b) => this.sortPrice(a) - this.sortPrice(b));
      case 'price-desc': {
        const v = (p: Product) => (Number.isFinite(this.sortPrice(p)) ? this.sortPrice(p) : -1);
        return list.sort((a, b) => v(b) - v(a));
      }
      case 'name':
        return list.sort((a, b) => a.name.localeCompare(b.name));
      default:
        // the order of the admin list (the drag order)
        return list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    }
  });

  /**
   * Catalogue by catalogue, in the order the catalogues have in the admin, with each variant in
   * its admin order inside. A variant counts under the catalogue it is in (or the catalogue that
   * contains its sub-category); anything else goes last.
   */
  readonly sections = computed<Section[]>(() => {
    const cols = this.collections();
    const owner = new Map<string, Category>();
    const walk = (c: Category, root: Category) => {
      owner.set(c.id, root);
      (c.children || []).forEach((k) => walk(k, root));
    };
    cols.forEach((c) => walk(c, c));
    const groups = new Map<string, Product[]>();
    const rest: Product[] = [];
    // In a catalogue tab every product is that catalogue's (some carry it as an extra catalogue only).
    const picked = cols.find((c) => c.slug === this.selectedSlug());
    for (const p of this.filtered()) {
      const root = picked ?? owner.get(p.categoryId || p.category?.id || '');
      if (!root) {
        rest.push(p);
        continue;
      }
      const bucket = groups.get(root.id) ?? [];
      bucket.push(p);
      groups.set(root.id, bucket);
    }
    const out: Section[] = cols
      .filter((c) => groups.has(c.id))
      .map((c) => ({ key: c.slug, title: c.name, items: groups.get(c.id)! }));
    if (rest.length) out.push({ key: 'more', title: cols.length ? 'More' : 'All products', items: rest });
    return out;
  });

  /** The variants in one run, catalogue by catalogue in the admin order, with nothing between them. */
  readonly ordered = computed<Product[]>(() => this.sections().flatMap((s) => s.items));

  /** The colour a customer clicked in a product's swatch row, by product. */
  private readonly clicked = signal<Record<string, string>>({});

  /** What a tile shows now: its main colour, or the colour picked in its swatch row, each with that colour's first web shoot photo. */
  viewOf(t: Tile): { colorId: string; colorName: string; hex: string; pic: string } {
    // opened with "Show all": every tile is its own colour
    const id = this.isExpanded(t.product.id) ? undefined : this.clicked()[t.product.id];
    const s = id ? t.swatches.find((x) => x.id === id) : undefined;
    return s
      ? { colorId: s.id, colorName: s.name, hex: s.hex, pic: s.pic }
      : { colorId: t.colorId, colorName: t.colorName, hex: t.hex, pic: t.pic };
  }

  pickColour(t: Tile, colorId: string) {
    this.clicked.update((c) => ({ ...c, [t.product.id]: colorId }));
  }

  /** What a visitor chose with "Show all" / "Collapse", by product; a product they have not touched follows the admin's "Show all variants" tick. */
  private readonly chosen = signal<Record<string, boolean>>({});

  /** True when a product is opened: one tile for each of its colours instead of one for the product. */
  isExpanded(productId: string): boolean {
    return this.chosen()[productId] ?? this.swatchVis.showAllByDefault(productId);
  }

  /** "Show all" is offered when the product has more than one colour variant to show (with the filters on, that match them). */
  canExpand(productId: string): boolean {
    return (this.matched().get(productId)?.length ?? 0) > 1;
  }

  toggleExpanded(productId: string) {
    const open = !this.isExpanded(productId);
    this.chosen.update((c) => ({ ...c, [productId]: open }));
    if (!open) {
      // collapsed: back to the product's own tile, in its main colour
      this.clicked.update((c) => {
        const { [productId]: _gone, ...rest } = c;
        return rest;
      });
    }
  }

  /** The values of a filter for one tile: what is ticked on its colour variant, else what its product has. */
  private labelsOf(t: Tile, code: string): string[] {
    const own = this.variants.valuesOf(t.product.id, t.colorName)[code];
    if (own?.length) return own;
    const fromProduct = this.attrLabels(t.product, code);
    const more = (this.variants.productValues(t.product.id)[code] || []).filter(
      (m) => !fromProduct.some((x) => this.normalize(x) === this.normalize(m)),
    );
    return [...fromProduct, ...more];
  }

  /** A filter's checklist: its options, plus the values added on colour variants. */
  private withOwn(code: string, labels: string[]): string[] {
    const extra = this.variants
      .extraOptions(code)
      .filter((m) => !labels.some((x) => this.normalize(x) === this.normalize(m)));
    return [...labels, ...extra];
  }

  /**
   * One tile per colour of a product, in the admin order: the colour's own main picture (its first
   * web shoot photo, else its colour image or first angle). A colour with no picture is left out; a
   * product whose colours have none keeps one tile of its own, so no product goes missing.
   */
  private tilesOf(p: Product): Tile[] {
    const coloured: Swatch[] = [...(p.colors || [])]
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((c) => ({
        id: c.id,
        name: c.name || '',
        hex: /^#[0-9a-f]{3,8}$/i.test(c.hex || '') ? c.hex : '#9ca3af',
        pic: this.catalog.colourMainUrl(p, c.id),
      }))
      .filter((x) => !!x.pic);
    const tiles = coloured.map(
      (x, i): Tile => ({
        key: `${p.id}:${x.id}`,
        product: p,
        colorId: x.id,
        colorName: x.name,
        hex: x.hex,
        pic: x.pic,
        swatches: coloured,
        first: i === 0,
      }),
    );
    return tiles.length
      ? tiles
      : [
          {
            key: p.id,
            product: p,
            colorId: '',
            colorName: '',
            hex: '',
            pic: this.catalog.mainImageUrl(p),
            swatches: [],
            first: true,
          },
        ];
  }

  /**
   * One tile per product, in its main colour (the first in the admin order). Every filter is judged per
   * colour, as a colour can have its own ticks: while filters are on, a product is shown if any of its
   * colours matches, in the first colour that does.
   */
  readonly tiles = computed<Tile[]>(() => {
    const m = this.matched();
    const out: Tile[] = [];
    for (const p of this.ordered()) {
      const first = m.get(p.id)?.[0];
      if (first) out.push(first);
    }
    return out;
  });

  /** For each product, its colour tiles that match the filters, in the admin order of the colours. */
  private readonly matched = computed<Map<string, Tile[]>>(() => {
    const active = this.groups()
      .map((g) => ({ code: g.code, wanted: [...(this.picked()[g.code] || [])] }))
      .filter((a) => a.wanted.length);
    const out = new Map<string, Tile[]>();
    for (const p of this.ordered()) {
      const colours = this.tilesOf(p);
      const match = active.length
        ? colours.filter((t) =>
            active.every((a) => {
              const labels = this.labelsOf(t, a.code);
              return a.code === 'gender'
                ? a.wanted.some((sel) => labels.some((l) => genderMatchesFilter(l, sel)))
                : this.matches(labels, a.wanted);
            }),
          )
        : colours;
      if (match.length) out.set(p.id, match);
    }
    return out;
  });

  /** How many products the shop has before the filters (for the "of N" in the count). */
  readonly allCount = computed(() => this.shown().length);

  /** The tiles under their catalogue headings (T-Shirts, Hoodies…), the catalogues in the admin order. */
  readonly tileSections = computed<TileSection[]>(() => {
    const m = this.matched();
    return this.sections()
      .map((s) => {
        const products = s.items.filter((p) => m.has(p.id));
        return {
          key: s.key,
          title: s.title,
          // a product opened with "Show all" stands as one tile for each of its colours
          tiles: products.flatMap((p) => (this.isExpanded(p.id) ? m.get(p.id)! : [m.get(p.id)![0]])),
          count: products.length,
        };
      })
      .filter((s) => s.tiles.length);
  });

  /** The attribute values of each shown variant that have a picture. */

  private readonly pills = computed(() => {
    const defs = [...this.attrDefs()].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const out = new Map<string, Pill[]>();
    for (const p of this.filtered()) {
      const list: Pill[] = [];
      for (const def of defs) {
        for (const label of this.attrLabels(p, def.code)) {
          const url = this.attrImages.imageFor(def.code, label);
          if (url) list.push({ key: `${def.code}:${label}`, title: filterTitle(def), label, url });
        }
      }
      out.set(p.id, list);
    }
    return out;
  });


  pillsOf(p: Product): Pill[] {
    return this.pills().get(p.id) ?? [];
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent) {
    if (!this.viewer()) return;
    if (event.key === 'Escape') this.closeViewer();
    else if (event.key === 'ArrowRight') this.step(1);
    else if (event.key === 'ArrowLeft') this.step(-1);
  }

  /** A product is shown unless its category (or a parent of it) is off the site. */
  private isShown(p: Product): boolean {
    if (p.category?.isActive === false) return false;
    const ids = this.visibleCats();
    const cid = p.categoryId || p.category?.id;
    return !ids || !cid || ids.has(cid);
  }

  ngOnInit() {
    this.catalog.getVisibleCategoryIds().subscribe({
      next: (ids) => {
        this.visibleCats.set(ids);
        this.catsKnown.set(true);
      },
      error: () => this.catsKnown.set(true),
    });
    this.site.load();
    this.catalog.getAttributes().subscribe({
      next: (defs) => this.attrDefs.set(defs.filter((d) => d.isActive !== false)),
    });
    this.catalog.getCollectionCategories().subscribe({
      next: (cats) => {
        this.collections.set(cats);
        this.applySlug(this.route.snapshot.queryParamMap.get('collection'));
      },
      error: () => {
        this.error.set('Could not load the catalogues. Check the API connection.');
        this.applySlug(this.route.snapshot.queryParamMap.get('collection'));
      },
    });
    this.wantedProduct = this.route.snapshot.queryParamMap.get('product');
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      if (this.collections().length || this.error()) this.applySlug(params.get('collection'));
    });
    this.destroyRef.onDestroy(() => this.hydrateTimer && clearTimeout(this.hydrateTimer));
    this.destroyRef.onDestroy(() => this.listSub?.unsubscribe());
  }

  selectCollection(cat: Category | null) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: cat ? { collection: cat.slug } : {},
      replaceUrl: true,
    });
    this.applySlug(cat?.slug ?? null);
  }

  private applySlug(slug: string | null) {
    if (this.loadedSlug === slug) return;
    this.loadedSlug = slug;
    this.selectedSlug.set(slug);
    this.closeViewer();
    this.loadProducts(slug);
  }

  /** A catalogue and every sub-catalogue under it. */
  private subtreeIds(c: Category): string[] {
    return [c.id, ...(c.children || []).flatMap((k) => this.subtreeIds(k))];
  }

  private loadProducts(slug: string | null) {
    const cat = slug ? this.collections().find((c) => c.slug === slug) : null;
    this.loading.set(true);
    this.listSub?.unsubscribe();
    const inCat$ = this.catalog.getProducts({ limit: 100, isActive: true, categoryId: cat?.id, includeDescendants: true });
    // The server filters on the main catalogue only: a catalogue tab also shows the products that
    // carry it (or one of its sub-catalogues) as an extra catalogue.
    const all$ = cat
      ? this.catalog.getProducts({ limit: 100, isActive: true }).pipe(catchError(() => of(null)))
      : of(null);
    this.listSub = forkJoin([inCat$, all$])
      .pipe(
        map(([res, all]) => {
          if (!cat || !all) return res;
          const ids = new Set(this.subtreeIds(cat));
          const have = new Set((res.items || []).map((p) => p.id));
          const extra = (all.items || []).filter(
            (p) => !have.has(p.id) && (p.extraCategoryIds || []).some((id) => ids.has(id)),
          );
          return { ...res, items: [...(res.items || []), ...extra] };
        }),
      )
      .subscribe({
        next: (res) => {
          const live = (res.items || []).filter((p) => p.isActive !== false);
          // Products already fetched in full keep their details when the list changes.
          this.products.set(live.map((p) => this.detailed.get(p.id) ?? p));
          this.loading.set(false);
          this.error.set('');
          this.scheduleDetails();
          this.jumpToWanted();
        },
        error: () => {
          this.loading.set(false);
          this.error.set('Could not load the variants. Check the API connection.');
        },
      });
  }

  /** Scrolls to the variant named in the address (?product=…), once the list is there. */
  private jumpToWanted() {
    const id = this.wantedProduct;
    if (!id) return;
    this.wantedProduct = null;
    if (!this.products().some((p) => p.id === id)) return;
    setTimeout(() => {
      document.getElementById('p-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      this.flashId.set(id);
      setTimeout(() => this.flashId.set(null), 2500);
    }, 200);
  }

  // ───── filters ─────
  toggleFilters() {
    const next = !this.filtersOpen();
    this.filtersOpen.set(next);
    // The filters need each variant's attributes: fetch them now rather than wait.
    if (next) this.fetchDetails(5);
  }

  isPicked(code: string, opt: string): boolean {
    return !!this.picked()[code]?.has(opt);
  }

  toggleOption(code: string, opt: string, event: Event) {
    const checked = (event.target as HTMLInputElement).checked;
    this.picked.update((all) => {
      const next = new Set(all[code] || []);
      if (checked) next.add(opt);
      else next.delete(opt);
      return { ...all, [code]: next };
    });
    this.fetchDetails(5);
  }

  removeChip(chip: FilterChip) {
    this.picked.update((all) => {
      const next = new Set(all[chip.code] || []);
      next.delete(chip.value);
      return { ...all, [chip.code]: next };
    });
  }

  resetFilters() {
    this.picked.set({});
    this.sort.set('featured');
  }

  onSort(event: Event) {
    this.sort.set((event.target as HTMLSelectElement).value);
  }

  /**
   * Fetches the attribute details quietly once the pictures on screen have arrived, so the
   * ~20 detail requests don't compete with the pictures for the same server. Gives up waiting
   * after 8 s. Opening the filters fetches them straight away (see toggleFilters).
   */
  private scheduleDetails() {
    if (this.hydrateTimer) clearTimeout(this.hydrateTimer);
    const started = Date.now();
    const check = () => {
      const pending = Array.from(
        document.querySelectorAll<HTMLImageElement>('.prod-frame img.tg-pending'),
      ).some((img) => {
        const r = img.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight;
      });
      if (!pending || Date.now() - started > 8000) this.fetchDetails(2);
      else this.hydrateTimer = setTimeout(check, 400);
    };
    this.hydrateTimer = setTimeout(check, 400);
  }

  /** The list has no attributes; the full record of each variant has them. A few at a time. */
  private fetchDetails(concurrency: number) {
    if (this.hydrating) return;
    const need = this.products().filter((p) => !this.detailed.has(p.id));
    if (!need.length) return;
    this.hydrating = true;
    this.attrPending.set(true);
    let n = 0;
    const flush = () =>
      this.products.update((list) => list.map((p) => this.detailed.get(p.id) ?? p));
    this.catalog
      .hydrateProducts(need, concurrency)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (full) => {
          const base = this.products().find((p) => p.id === full.id);
          this.detailed.set(full.id, { ...(base ?? full), ...full, sortOrder: base?.sortOrder ?? full.sortOrder });
          if (++n % 3 === 0) flush();
        },
        complete: () => {
          flush();
          this.hydrating = false;
          this.attrPending.set(false);
          // variants that arrived (another catalogue) while this ran
          if (this.products().some((p) => !this.detailed.has(p.id))) this.fetchDetails(concurrency);
        },
        error: () => {
          this.hydrating = false;
          this.attrPending.set(false);
        },
      });
  }

  private normalize(v: string): string {
    return v.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  /**
   * True when a variant has one of the ticked values. Whole values only (after normalising case and
   * punctuation): a part match would let "V-Neck" pick every "Neck" variant and the other way round.
   */
  private matches(productLabels: string[], wanted: string[]): boolean {
    if (!productLabels.length) return false;
    const have = new Set(productLabels.map((pl) => this.normalize(pl)).filter(Boolean));
    return wanted.some((sel) => {
      const b = this.normalize(sel);
      return !!b && have.has(b);
    });
  }

  /** The values a variant has for one attribute (by code). */
  private attrLabels(p: Product, code: string): string[] {
    const out: string[] = [];
    const push = (raw: string | null | undefined) => {
      const v = (raw || '').trim();
      if (v && !out.some((x) => this.normalize(x) === this.normalize(v))) out.push(v);
    };
    const def = this.attrDefs().find((d) => d.code === code);
    for (const av of p.attributeValues || []) {
      const matchesDef =
        av.attributeDefinition?.code === code ||
        (!!def && (av.attributeDefinitionId === def.id || av.attributeDefinition?.id === def.id));
      if (!matchesDef) continue;
      push(av.option?.label);
      push(av.valueText);
      for (const id of [...(av.optionIds || []), ...(av.optionId ? [av.optionId] : [])]) {
        push(def?.options?.find((o) => o.id === id)?.label);
      }
    }
    if (code === 'sustainability' && p.ecoTag) push(p.ecoTag);
    return out;
  }

  // ───── viewer ─────
  openAttribute(p: Product, pill: Pill) {
    this.viewer.set({
      product: p,
      list: [{ url: pill.url, label: `${pill.title} · ${pill.label}`, colorId: null }],
      index: 0,
    });
  }

  closeViewer() {
    this.viewer.set(null);
  }

  step(dir: 1 | -1) {
    this.viewer.update((v) => {
      if (!v || v.list.length < 2) return v;
      return { ...v, index: (v.index + dir + v.list.length) % v.list.length };
    });
  }

  /** The marketing line under a card: the colour's own text, else the short or full description. */
  descOf(p: Product, colorId?: string | null): string {
    return cardDescription(p, colorId);
  }

  priceLabel(p: Product, colorId?: string): string {
    const pp = this.site.settings().publicPrices;
    const item = publicPriceOf(pp, p.id);
    if (item) return cardPriceLabel(item, pp.currency);
    // Prices switched off by the admin: no older price is shown either.
    if (calculatorPricesInUse(pp)) return 'Quote on request';
    return formatProductPrice(p, colorId || null, { from: true });
  }

  /** Price used for sorting: the published MOQ price, else the base price; no price sorts last. */
  private sortPrice(p: Product): number {
    const item = publicPriceOf(this.site.settings().publicPrices, p.id);
    const n = item ? item.tiers[0].price : Number(p.basePrice);
    return Number.isFinite(n) && n > 0 ? n : Number.POSITIVE_INFINITY;
  }

  /** Opens the Custom Designer on this variant (and colour). */
  designerParams(p: Product, colorId?: string | null): Record<string, string> {
    const color = colorId || p.colors?.find((c) => c.isDefault)?.id || p.colors?.[0]?.id || '';
    return { product: p.id, name: p.name, category: p.template || '', color };
  }
}
