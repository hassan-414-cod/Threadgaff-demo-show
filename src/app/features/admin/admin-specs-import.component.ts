import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AttributeDefinition, CatalogService, ProductAttributeInput } from '../../core/services/catalog.service';
import { Product } from '../../core/models/catalog.models';
import { SPECS_SHEET_NOTES, SPECS_SHEET_ROWS, SPECS_SHEET_SOURCE, SheetAttrs, SpecsSheetRow } from '../../core/data/specs-sheet';
import { PRODUCT_SPECS_CODE, SPEC_FIELDS, SpecKey, parseSpecs, serializeSpecs } from '../../core/utils/product-specs';
import { PRICING_UI_STYLES } from './pricing-ui.styles';

type ChangeKind = 'description' | 'short' | 'spec' | 'single' | 'multi';

interface Change {
  id: string;
  kind: ChangeKind;
  label: string;
  current: string;
  next: string;
  /** spec field key, or attribute code */
  key: string;
  /** For multi: the option labels to add. */
  add?: string[];
  on: boolean;
}

interface Plan {
  row: SpecsSheetRow;
  product: Product | null;
  changes: Change[];
  on: boolean;
  open: boolean;
  status: '' | 'saving' | 'done' | 'error';
  error: string;
}

interface Backup {
  at: string;
  items: { id: string; name: string; description: string | null; shortDescription: string | null; attributes: ProductAttributeInput[] }[];
}

const BACKUP_KEY = 'tg_specs_import_backup';
const SINGLE: { code: keyof SheetAttrs; label: string }[] = [
  { code: 'gender', label: 'Gender' },
  { code: 'fit', label: 'Fit' },
  { code: 'material', label: 'Material' },
  { code: 'gsm', label: 'GSM class' },
  { code: 'sleeve', label: 'Sleeve' },
];
const MULTI: { code: keyof SheetAttrs; label: string }[] = [
  { code: 'style', label: 'Style' },
  { code: 'decoration', label: 'Decoration' },
  { code: 'sustainability', label: 'Sustainability' },
];

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '');

/**
 * Admin → Products → Specs import. Fills product descriptions, written specs and filters from the
 * "Product Specs" sheet. Shows every change first (each can be unticked), keeps a backup in this
 * browser, and can undo. Everything stays editable in the product editor afterwards.
 */
@Component({
  selector: 'tg-admin-specs-import',
  standalone: true,
  template: `
    <div class="head">
      <p class="kicker">Products / Specs import</p>
      <h1>Specifications from the Excel sheet</h1>
      <p class="lede">
        {{ source }}. Review the changes, untick anything you don't want, then press Apply. Afterwards every value
        stays editable in each product's editor (Details &amp; Pricing → Product description and Specifications).
      </p>
    </div>

    @if (msg()) {
      <div class="note" [class.err]="msgErr()" role="status">{{ msg() }}</div>
    }

    <section class="pc-card">
      <div class="pc-h">
        <div>
          <h2>About this sheet</h2>
        </div>
      </div>
      <ul class="notes">
        @for (n of notes; track n) { <li>{{ n }}</li> }
      </ul>
    </section>

    @if (loading()) {
      <div class="empty">Loading the products…</div>
    } @else {
      <section class="pc-card">
        <div class="pc-h">
          <div>
            <h2>Changes</h2>
            <p>{{ selectedCount() }} change(s) ticked on {{ selectedProducts() }} product(s). Nothing is saved until you press Apply.</p>
          </div>
          <div class="row">
            @if (backup()) {
              <button type="button" class="btn btn-ghost" (click)="undo()" [disabled]="busy()">Undo last import ({{ backup()!.items.length }} products, {{ when(backup()!.at) }})</button>
            }
            <button type="button" class="btn btn-ghost" (click)="toggleAll(true)" [disabled]="busy()">Open all</button>
            <button type="button" class="btn btn-main" (click)="apply()" [disabled]="busy() || !selectedCount()">
              {{ busy() ? 'Saving…' : 'Apply ' + selectedCount() + ' change(s)' }}
            </button>
          </div>
        </div>

        @for (p of plans(); track p.row.slug) {
          <div class="prod" [class.off]="!p.on">
            <div class="prod-h">
              <label class="chk">
                <input type="checkbox" [checked]="p.on" (change)="p.on = $any($event.target).checked; bump()" [disabled]="!p.product || !p.changes.length || busy()" />
                <b>{{ p.row.name }}</b>
              </label>
              <span class="slug">{{ p.row.slug }}</span>
              @if (!p.product) { <span class="tag bad">Not found on the site</span> }
              @else if (!p.changes.length) { <span class="tag">Already up to date</span> }
              @else { <span class="tag">{{ countOn(p) }} / {{ p.changes.length }} changes</span> }
              @if (p.row.flags.length) { <span class="tag warn">{{ p.row.flags.length }} note(s)</span> }
              @if (p.status === 'done') { <span class="tag ok">Saved</span> }
              @if (p.status === 'saving') { <span class="tag">Saving…</span> }
              @if (p.status === 'error') { <span class="tag bad">Failed: {{ p.error }}</span> }
              <button type="button" class="btn btn-ghost sm" (click)="p.open = !p.open; bump()">{{ p.open ? 'Hide' : 'Show' }}</button>
            </div>
            @if (p.open) {
              <p class="raw"><span>Sheet text:</span> {{ p.row.raw }}</p>
              @for (f of p.row.flags; track f) { <p class="flag">⚠ {{ f }}</p> }
              @if (p.changes.length) {
                <table>
                  <thead><tr><th></th><th>Field</th><th>Now on the site</th><th>After import</th></tr></thead>
                  <tbody>
                    @for (c of p.changes; track c.id) {
                      <tr>
                        <td><input type="checkbox" [checked]="c.on" (change)="c.on = $any($event.target).checked; bump()" [disabled]="!p.on || busy()" [attr.aria-label]="c.label" /></td>
                        <td class="f">{{ c.label }}</td>
                        <td class="cur">{{ c.current || '—' }}</td>
                        <td class="nxt">{{ c.next }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              }
            }
          </div>
        }
      </section>
    }
  `,
  styles: [
    PRICING_UI_STYLES,
    `
      .head { margin-bottom: 4px; }
      .kicker { margin: 0; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #6b6f63; }
      .head h1 { margin: 4px 0 0; font-size: 1.5rem; }
      .lede { margin: 6px 0 12px; color: #6b6f63; max-width: 85ch; font-size: 0.88rem; }
      .notes { margin: 0; padding-left: 18px; font-size: 0.82rem; color: #4a4e46; display: grid; gap: 4px; }
      .prod { border: 1px solid #efece4; border-radius: 10px; padding: 10px 12px; margin-top: 10px; }
      .prod.off { opacity: 0.55; }
      .prod-h { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
      .chk { display: inline-flex; gap: 8px; align-items: center; text-transform: none; letter-spacing: 0; font-size: 0.9rem; margin: 0; color: #1c1f1b; cursor: pointer; }
      .slug { font-size: 0.72rem; color: #8a8e83; }
      .tag { font-size: 0.68rem; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: #f1efe9; color: #6b6f63; }
      .tag.ok { background: #e3eedd; color: #2f6b2f; }
      .tag.warn { background: #fbf3df; color: #6d5313; }
      .tag.bad { background: #f8e8e6; color: #8b3a2f; }
      .sm { padding: 4px 10px; margin-left: auto; }
      .raw { margin: 10px 0 4px; font-size: 0.78rem; color: #4a4e46; background: #f7f5ef; padding: 6px 10px; border-radius: 6px; }
      .raw span { font-weight: 700; }
      .flag { margin: 4px 0; font-size: 0.78rem; color: #6d5313; }
      td.f { font-weight: 600; white-space: nowrap; }
      td.cur { color: #8a8e83; }
      td.nxt { color: #1c1f1b; }
    `,
  ],
})
export class AdminSpecsImportComponent implements OnInit {
  private readonly catalog = inject(CatalogService);

  readonly products = input<Product[]>([]);
  readonly done = output<void>();

  readonly source = SPECS_SHEET_SOURCE;
  readonly notes = SPECS_SHEET_NOTES;
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly msg = signal('');
  readonly msgErr = signal(false);
  readonly plans = signal<Plan[]>([]);
  readonly backup = signal<Backup | null>(this.readBackup());
  private readonly rev = signal(0);
  private defs: AttributeDefinition[] = [];

  readonly selectedCount = computed(() => {
    this.rev();
    return this.plans().reduce((n, p) => n + (p.on && p.product ? p.changes.filter((c) => c.on).length : 0), 0);
  });
  readonly selectedProducts = computed(() => {
    this.rev();
    return this.plans().filter((p) => p.on && p.product && p.changes.some((c) => c.on)).length;
  });

  async ngOnInit() {
    await this.buildPlans();
  }

  bump() {
    this.rev.update((n) => n + 1);
    this.plans.update((l) => [...l]);
  }

  countOn(p: Plan): number {
    return p.changes.filter((c) => c.on).length;
  }

  toggleAll(open: boolean) {
    for (const p of this.plans()) p.open = open;
    this.bump();
  }

  when(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  }

  private async buildPlans() {
    this.loading.set(true);
    try {
      this.defs = await firstValueFrom(this.catalog.getAttributes());
      const plans: Plan[] = [];
      for (const row of SPECS_SHEET_ROWS) {
        // The admin list may still be loading: fall back to looking the product up by its slug.
        const listedId =
          this.products().find((p) => p.slug === row.slug)?.id ||
          (await firstValueFrom(this.catalog.getProductBySlug(row.slug)).catch(() => null))?.id;
        const product = listedId ? await firstValueFrom(this.catalog.getProduct(listedId)).catch(() => null) : null;
        const changes = product ? this.changesFor(row, product) : [];
        plans.push({ row, product, changes, on: !!product && changes.length > 0, open: false, status: '', error: '' });
      }
      this.plans.set(plans);
    } catch {
      this.say('Could not load the products or attributes. Check that you are signed in.', true);
    } finally {
      this.loading.set(false);
    }
  }

  private changesFor(row: SpecsSheetRow, p: Product): Change[] {
    const out: Change[] = [];
    const id = (k: string) => `${row.slug}:${k}`;
    const desc = (p.description || '').trim();
    if (row.description && desc !== row.description) {
      out.push({ id: id('desc'), kind: 'description', label: 'Product description', key: 'description', current: desc, next: row.description, on: true });
    }
    const short = (p.shortDescription || '').trim();
    if (row.shortDescription && short !== row.shortDescription) {
      out.push({ id: id('short'), kind: 'short', label: 'Card description', key: 'shortDescription', current: short, next: row.shortDescription, on: true });
    }
    const specs = parseSpecs(this.valueOf(p, PRODUCT_SPECS_CODE)?.valueText);
    for (const f of SPEC_FIELDS) {
      const next = (row.specs[f.key] || '').trim();
      if (next && specs[f.key].trim() !== next) {
        out.push({ id: id('spec-' + f.key), kind: 'spec', label: f.label, key: f.key, current: specs[f.key], next, on: true });
      }
    }
    for (const s of SINGLE) {
      const next = row.attrs[s.code] as string | undefined;
      if (!next) continue;
      const def = this.def(s.code);
      if (!def || !this.option(def, next)) continue; // only existing options
      const cur = this.labelsOf(p, s.code)[0] || '';
      if (norm(cur) !== norm(next)) {
        out.push({ id: id(s.code), kind: 'single', label: s.label, key: s.code, current: cur, next, on: true });
      }
    }
    for (const m of MULTI) {
      const wanted = (row.attrs[m.code] as string[] | undefined) || [];
      const def = this.def(m.code);
      if (!def || !wanted.length) continue;
      const cur = this.labelsOf(p, m.code);
      const add = wanted.filter((w) => this.option(def, w) && !cur.some((c) => norm(c) === norm(w)));
      if (add.length) {
        out.push({
          id: id(m.code), kind: 'multi', label: m.label + ' (add)', key: m.code, add,
          current: cur.join(', '), next: [...cur, ...add.map((a) => this.option(def, a)!.label)].join(', '), on: true,
        });
      }
    }
    return out;
  }

  async apply() {
    const targets = this.plans().filter((p) => p.on && p.product && p.changes.some((c) => c.on));
    if (!targets.length) return;
    const total = targets.reduce((n, p) => n + this.countOn(p), 0);
    if (!confirm(`Save ${total} change(s) to ${targets.length} live product(s)?\n\nA backup of the current values is kept in this browser so you can undo.`)) return;
    this.busy.set(true);
    this.msg.set('');
    try {
      const specsDef = await this.ensureSpecsDef();
      const backup: Backup = { at: new Date().toISOString(), items: [] };
      let ok = 0;
      for (const plan of targets) {
        plan.status = 'saving';
        this.bump();
        try {
          // Always start from the latest saved product, never from what was loaded for the preview.
          const fresh = await firstValueFrom(this.catalog.getProduct(plan.product!.id, true));
          const attrs = this.inputsOf(fresh);
          backup.items.push({
            id: fresh.id, name: fresh.name,
            description: fresh.description ?? null, shortDescription: fresh.shortDescription ?? null,
            attributes: attrs.map((a) => ({ ...a })),
          });
          this.writeBackup(backup);
          const payload: { description?: string; shortDescription?: string; attributes: ProductAttributeInput[] } = { attributes: attrs };
          const specs = parseSpecs(this.valueOf(fresh, PRODUCT_SPECS_CODE)?.valueText);
          let specsChanged = false;
          for (const c of plan.changes.filter((x) => x.on)) {
            if (c.kind === 'description') payload.description = c.next;
            else if (c.kind === 'short') payload.shortDescription = c.next;
            else if (c.kind === 'spec') { specs[c.key as SpecKey] = c.next; specsChanged = true; }
            else if (c.kind === 'single') this.setSingle(attrs, c.key, c.next);
            else if (c.kind === 'multi') this.addMulti(attrs, c.key, c.add || []);
          }
          if (specsChanged && specsDef) {
            const json = serializeSpecs(specs);
            const i = attrs.findIndex((a) => a.attributeDefinitionId === specsDef.id);
            if (i >= 0) attrs.splice(i, 1);
            if (json) attrs.push({ attributeDefinitionId: specsDef.id, valueText: json });
          }
          await firstValueFrom(this.catalog.updateProduct(fresh.id, payload));
          plan.status = 'done';
          ok++;
        } catch (err) {
          plan.status = 'error';
          plan.error = this.errText(err);
        }
        this.bump();
      }
      this.backup.set(backup);
      const failed = targets.length - ok;
      this.say(
        `Saved ${ok} product(s).` + (failed ? ` ${failed} failed; nothing else was changed on those.` : '') + ' Undo is available above.',
        failed > 0,
      );
      this.done.emit();
      await this.rebuildKeepingStatus();
    } finally {
      this.busy.set(false);
    }
  }

  async undo() {
    const b = this.backup();
    if (!b) return;
    if (!confirm(`Put back the descriptions, specs and filters of ${b.items.length} product(s) as they were before the import (${this.when(b.at)})?`)) return;
    this.busy.set(true);
    let ok = 0;
    for (const item of b.items) {
      try {
        await firstValueFrom(
          this.catalog.updateProduct(item.id, {
            description: item.description ?? '',
            shortDescription: item.shortDescription ?? '',
            attributes: item.attributes,
          }),
        );
        ok++;
      } catch {
        /* reported below */
      }
    }
    this.busy.set(false);
    if (ok === b.items.length) {
      localStorage.removeItem(BACKUP_KEY);
      this.backup.set(null);
      this.say(`Undone: ${ok} product(s) are back as they were.`);
    } else {
      this.say(`Undo restored ${ok} of ${b.items.length} products; the backup is kept so you can try again.`, true);
    }
    this.done.emit();
    await this.buildPlans();
  }

  private async rebuildKeepingStatus() {
    const before = new Map(this.plans().map((p) => [p.row.slug, p]));
    await this.buildPlans();
    for (const p of this.plans()) {
      const old = before.get(p.row.slug);
      if (old?.status) { p.status = old.status; p.error = old.error; }
    }
    this.bump();
  }

  /** The product's current attributes as write inputs (so nothing unrelated is lost). */
  private inputsOf(p: Product): ProductAttributeInput[] {
    const out: ProductAttributeInput[] = [];
    for (const av of p.attributeValues || []) {
      const defId = av.attributeDefinitionId || av.attributeDefinition?.id;
      if (!defId) continue;
      if (av.optionIds?.length) out.push({ attributeDefinitionId: defId, optionIds: [...av.optionIds] });
      else if (av.optionId) out.push({ attributeDefinitionId: defId, optionId: av.optionId });
      else if (av.valueText && av.valueText.trim()) out.push({ attributeDefinitionId: defId, valueText: av.valueText });
    }
    return out;
  }

  private setSingle(attrs: ProductAttributeInput[], code: string, label: string) {
    const def = this.def(code);
    const opt = def && this.option(def, label);
    if (!def || !opt) return;
    const i = attrs.findIndex((a) => a.attributeDefinitionId === def.id);
    const entry: ProductAttributeInput =
      def.valueType === 'multiselect' ? { attributeDefinitionId: def.id, optionIds: [opt.id] } : { attributeDefinitionId: def.id, optionId: opt.id };
    if (i >= 0) attrs[i] = entry;
    else attrs.push(entry);
  }

  private addMulti(attrs: ProductAttributeInput[], code: string, labels: string[]) {
    const def = this.def(code);
    if (!def) return;
    const ids = labels.map((l) => this.option(def, l)?.id).filter((x): x is string => !!x);
    const i = attrs.findIndex((a) => a.attributeDefinitionId === def.id);
    if (i >= 0) {
      const cur = attrs[i].optionIds?.length ? attrs[i].optionIds! : attrs[i].optionId ? [attrs[i].optionId!] : [];
      attrs[i] = { attributeDefinitionId: def.id, optionIds: [...new Set([...cur, ...ids])] };
    } else if (ids.length) {
      attrs.push({ attributeDefinitionId: def.id, optionIds: ids });
    }
  }

  private async ensureSpecsDef(): Promise<AttributeDefinition | null> {
    const found = this.defs.find((d) => d.code === PRODUCT_SPECS_CODE);
    if (found) return found;
    const created = await firstValueFrom(
      this.catalog.createAttribute({ code: PRODUCT_SPECS_CODE, name: 'Product Specifications', valueType: 'text' }),
    );
    this.defs = [...this.defs, created];
    return created;
  }

  private def(code: string): AttributeDefinition | undefined {
    return this.defs.find((d) => d.code === code);
  }

  private option(def: AttributeDefinition, label: string) {
    return (def.options || []).find((o) => norm(o.label) === norm(label) || norm(o.value) === norm(label));
  }

  private valueOf(p: Product, code: string) {
    return (p.attributeValues || []).find((a) => (a.attributeDefinition?.code || this.defs.find((d) => d.id === a.attributeDefinitionId)?.code) === code);
  }

  /** Option labels currently set on the product for one attribute. */
  private labelsOf(p: Product, code: string): string[] {
    const def = this.def(code);
    const av = this.valueOf(p, code);
    if (!av) return [];
    const ids = av.optionIds?.length ? av.optionIds : av.optionId ? [av.optionId] : [];
    const labels = ids.map((i) => def?.options?.find((o) => o.id === i)?.label || av.option?.label || '').filter(Boolean);
    if (!labels.length && av.valueText) labels.push(av.valueText);
    return labels;
  }

  private readBackup(): Backup | null {
    try {
      const b = JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null') as Backup | null;
      return b && Array.isArray(b.items) && b.items.length ? b : null;
    } catch {
      return null;
    }
  }

  private writeBackup(b: Backup) {
    try {
      localStorage.setItem(BACKUP_KEY, JSON.stringify(b));
    } catch {
      /* storage full: the import still works, without undo */
    }
  }

  private errText(err: unknown): string {
    const e = err as { status?: number; error?: { message?: string | string[] } };
    const m = e?.error?.message;
    return (Array.isArray(m) ? m.join(', ') : m) || (e?.status ? `HTTP ${e.status}` : 'network error');
  }

  private say(text: string, err = false) {
    this.msg.set(text);
    this.msgErr.set(err);
  }
}
