import { Component, ElementRef, computed, output, signal, viewChild } from '@angular/core';
import { GUIDE_CHAPTERS, GUIDE_QUICK_MAP, GUIDE_TOPICS, GuideTarget, GuideTopic } from './admin-guide.data';

function escapeRe(w: string): string {
  return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Matches a search word at the start of a word (so "vat" does not match "private"). */
function startOfWord(w: string): RegExp {
  return new RegExp(`(^|[^a-z0-9])${escapeRe(w)}`, 'i');
}

/** A piece of text, marked when it matches the search. */
interface Part {
  text: string;
  hit: boolean;
}

/**
 * The admin guide: a manual of the admin console with a search bar. Chapters on the left,
 * topics on the right; each topic has numbered steps, tips and a button that opens its screen.
 */
@Component({
  selector: 'tg-admin-guide',
  standalone: true,
  template: `
    <div class="topbar">
      <div>
        <h1>Admin guide</h1>
        <p>How to run the website from this console, step by step. Search or pick a chapter.</p>
      </div>
      <button type="button" class="btn btn-ghost" (click)="print()">Print / save as PDF</button>
    </div>

    <div class="search" role="search">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input
        #box
        type="search"
        placeholder="Search the guide: e.g. hide product, VAT, washing, slider, invoice…"
        aria-label="Search the admin guide"
        [value]="query()"
        (input)="query.set($any($event.target).value)"
        (keydown.escape)="query.set('')"
      />
      @if (query()) {
        <button type="button" class="clear" (click)="clear()" aria-label="Clear search">×</button>
      }
    </div>
    @if (query().trim()) {
      <p class="found" aria-live="polite">
        {{ results().length }} {{ results().length === 1 ? 'topic' : 'topics' }} found for “{{ query().trim() }}”
        @if (!results().length) {
          · try a shorter word, or browse the chapters
        }
      </p>
    }

    <div class="guide">
      <nav class="toc" aria-label="Guide chapters">
        <button type="button" class="toc-ch" [class.on]="!chapter() && !query().trim()" (click)="pick(null)">Start here</button>
        @for (ch of chapters; track ch) {
          <button type="button" class="toc-ch" [class.on]="chapter() === ch && !query().trim()" (click)="pick(ch)">
            {{ ch }} <span>{{ countIn(ch) }}</span>
          </button>
          @if (chapter() === ch && !query().trim()) {
            <div class="toc-topics">
              @for (t of topicsIn(ch); track t.id) {
                <button type="button" class="toc-t" (click)="jump(t.id)">{{ t.title }}</button>
              }
            </div>
          }
        }
      </nav>

      <div class="content">
        @if (!query().trim() && !chapter()) {
          <section class="card intro">
            <h2>Where do I change…?</h2>
            <table class="map">
              <thead>
                <tr><th>I want to…</th><th>Go to</th></tr>
              </thead>
              <tbody>
                @for (m of quickMap; track m.want) {
                  <tr>
                    <td><button type="button" class="link" (click)="jump(m.topic)">{{ m.want }}</button></td>
                    <td>{{ m.where }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </section>
        }

        @for (t of shown(); track t.id; let i = $index) {
          @if (!query().trim() && (i === 0 || shown()[i - 1].chapter !== t.chapter)) {
            <h2 class="ch-head">{{ t.chapter }}</h2>
          }
          <article class="card topic" [attr.id]="'g-' + t.id" [class.flash]="flash() === t.id">
            @if (query().trim()) {
              <div class="crumb">{{ t.chapter }}</div>
            }
            <h3>
              @for (p of mark(t.title); track $index) {
                @if (p.hit) {<mark>{{ p.text }}</mark>} @else {<span>{{ p.text }}</span>}
              }
            </h3>
            <p class="sum">
              @for (p of mark(t.summary); track $index) {
                @if (p.hit) {<mark>{{ p.text }}</mark>} @else {<span>{{ p.text }}</span>}
              }
            </p>
            @if (t.steps?.length) {
              <ol class="steps">
                @for (s of t.steps; track $index) {
                  <li>
                    @for (p of mark(s); track $index) {
                      @if (p.hit) {<mark>{{ p.text }}</mark>} @else {<span>{{ p.text }}</span>}
                    }
                  </li>
                }
              </ol>
            }
            @if (t.tips?.length) {
              <div class="tips">
                <b>Good to know</b>
                <ul>
                  @for (s of t.tips; track $index) {
                    <li>
                      @for (p of mark(s); track $index) {
                        @if (p.hit) {<mark>{{ p.text }}</mark>} @else {<span>{{ p.text }}</span>}
                      }
                    </li>
                  }
                </ul>
              </div>
            }
            @if (t.open; as o) {
              <button type="button" class="btn btn-dark open" (click)="go.emit(o)">{{ o.label }} →</button>
            }
          </article>
        } @empty {
          @if (query().trim()) {
            <section class="card empty">
              <p>Nothing found. Try another word (for example “price”, “colour”, “hide”), or pick a chapter on the left.</p>
            </section>
          }
        }
      </div>
    </div>
  `,
  styles: [
    `
      :host { display: block; }
      .topbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 14px; }
      .topbar h1 { margin: 0; }
      .topbar p { margin: 4px 0 0; color: var(--muted, #6b7280); font-size: 0.85rem; }
      .search { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 8px; padding: 10px 14px; background: #fff; border: 1px solid #d1d5db; border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.04); }
      .search svg { color: #6b7280; flex: none; }
      .search input { flex: 1; border: 0; outline: 0; font-size: 0.95rem; background: transparent; min-width: 0; }
      .search:focus-within { border-color: #111827; }
      .clear { border: 0; background: none; font-size: 1.2rem; cursor: pointer; color: #6b7280; line-height: 1; }
      .found { margin: 8px 2px 0; font-size: 0.8rem; color: #6b7280; }
      .guide { display: grid; grid-template-columns: 230px minmax(0, 1fr); gap: 20px; margin-top: 16px; align-items: start; }
      .toc { position: sticky; top: 64px; display: flex; flex-direction: column; gap: 2px; max-height: calc(100vh - 90px); overflow: auto; }
      .toc-ch { display: flex; justify-content: space-between; align-items: center; text-align: left; border: 0; background: none; padding: 8px 10px; border-radius: 8px; font-weight: 650; font-size: 0.85rem; cursor: pointer; color: inherit; }
      .toc-ch span { font-weight: 500; font-size: 0.72rem; color: #6b7280; }
      .toc-ch:hover { background: #f3f4f6; }
      .toc-ch.on { background: #111827; color: #fff; }
      .toc-ch.on span { color: #d1d5db; }
      .toc-topics { display: flex; flex-direction: column; margin: 2px 0 6px 10px; border-left: 2px solid #e5e7eb; }
      .toc-t { text-align: left; border: 0; background: none; padding: 5px 10px; font-size: 0.78rem; cursor: pointer; color: #374151; }
      .toc-t:hover { text-decoration: underline; }
      .content { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
      .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 18px 20px; scroll-margin-top: 70px; }
      .ch-head { margin: 10px 0 -2px; font-size: 1.05rem; }
      .crumb { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.06em; color: #6b7280; margin-bottom: 4px; }
      .topic h3 { margin: 0 0 6px; font-size: 1rem; }
      .sum { margin: 0 0 10px; color: #374151; font-size: 0.88rem; line-height: 1.5; }
      .steps { margin: 0 0 10px; padding-left: 22px; display: flex; flex-direction: column; gap: 6px; font-size: 0.86rem; line-height: 1.5; }
      .tips { background: #f9fafb; border-left: 3px solid #111827; border-radius: 6px; padding: 8px 12px; font-size: 0.82rem; margin-bottom: 10px; }
      .tips ul { margin: 4px 0 0; padding-left: 18px; }
      .open { font-size: 0.8rem; }
      .map { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
      .map th, .map td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #f3f4f6; vertical-align: top; }
      .map th { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: #6b7280; }
      .link { border: 0; background: none; padding: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
      .intro h2 { margin: 0 0 8px; font-size: 1rem; }
      mark { background: #fde68a; color: inherit; border-radius: 2px; padding: 0 1px; }
      .flash { animation: flash 1.6s ease; }
      @keyframes flash { 0%, 40% { box-shadow: 0 0 0 3px #fde68a; } 100% { box-shadow: none; } }
      .empty p { margin: 0; color: #6b7280; }
      @media (max-width: 860px) {
        .guide { grid-template-columns: 1fr; }
        .toc { position: static; max-height: none; flex-direction: row; flex-wrap: wrap; }
        .toc-topics { display: none; }
      }
      @media print {
        .search, .toc, .open, .topbar .btn, .found { display: none !important; }
        .guide { display: block; }
        .card { break-inside: avoid; border-color: #ccc; }
      }
    `,
  ],
})
export class AdminGuideComponent {
  /** "Open this screen": the admin page opens it. */
  readonly go = output<GuideTarget>();

  readonly chapters = GUIDE_CHAPTERS;
  readonly quickMap = GUIDE_QUICK_MAP;
  readonly query = signal('');
  readonly chapter = signal<string | null>(null);
  readonly flash = signal<string | null>(null);
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');

  /** The search words (2+ letters), lower case. */
  private readonly words = computed(() =>
    this.query()
      .toLowerCase()
      .split(/[^a-z0-9£%]+/i)
      .filter((w) => w.length >= 2),
  );

  /** Matching topics, best first: every word must appear somewhere; title hits rank higher. */
  readonly results = computed<GuideTopic[]>(() => {
    const words = this.words();
    if (!words.length) return [];
    const scored: { t: GuideTopic; score: number }[] = [];
    for (const t of GUIDE_TOPICS) {
      const title = t.title.toLowerCase();
      const keys = (t.keywords || []).join(' ').toLowerCase();
      const body = [t.summary, ...(t.steps || []), ...(t.tips || []), t.chapter].join(' ').toLowerCase();
      let score = 0;
      let all = true;
      for (const w of words) {
        const re = startOfWord(w);
        const s = (re.test(title) ? 6 : 0) + (re.test(keys) ? 4 : 0) + (re.test(body) ? 1 : 0);
        if (!s) {
          all = false;
          break;
        }
        score += s;
      }
      if (all) scored.push({ t, score });
    }
    return scored.sort((a, b) => b.score - a.score).map((x) => x.t);
  });

  /** What the right side shows: search results, one chapter, or the whole guide. */
  readonly shown = computed<GuideTopic[]>(() => {
    if (this.query().trim()) return this.results();
    const ch = this.chapter();
    return ch ? this.topicsIn(ch) : GUIDE_TOPICS;
  });

  topicsIn(ch: string): GuideTopic[] {
    return GUIDE_TOPICS.filter((t) => t.chapter === ch);
  }

  countIn(ch: string): number {
    return this.topicsIn(ch).length;
  }

  pick(ch: string | null) {
    this.query.set('');
    this.chapter.set(ch);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** Scrolls to a topic (opening its chapter view if needed) and flashes it. */
  jump(id: string) {
    const t = GUIDE_TOPICS.find((x) => x.id === id);
    if (!t) return;
    this.query.set('');
    this.chapter.set(t.chapter);
    setTimeout(() => {
      document.getElementById('g-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      this.flash.set(id);
      setTimeout(() => this.flash.set(null), 1700);
    }, 50);
  }

  clear() {
    this.query.set('');
    this.box()?.nativeElement.focus();
  }

  print() {
    // Print the whole guide, not just a chapter or search.
    this.query.set('');
    this.chapter.set(null);
    setTimeout(() => window.print(), 100);
  }

  /** Splits text so the search words can be highlighted. */
  mark(text: string): Part[] {
    const words = this.words();
    if (!words.length) return [{ text, hit: false }];
    // Marked from the start of a word, like the search: "vat" marks "VAT", not the middle of "private".
    const re = new RegExp(`(?<![a-z0-9])(${words.map(escapeRe).join('|')})`, 'gi');
    return text
      .split(re)
      .filter((s) => s !== '')
      .map((s) => ({ text: s, hit: words.includes(s.toLowerCase()) }));
  }
}
