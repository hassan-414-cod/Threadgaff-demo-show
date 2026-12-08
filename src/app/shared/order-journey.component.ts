import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** The five stages a customer goes through, shown on the shop, in the designer and on the quote page. */
export const ORDER_STAGES = [
  { n: 1, label: 'Browse Products', sub: 'Pick a garment' },
  { n: 2, label: 'Customise Your Product', sub: 'Colour, branding, labels' },
  { n: 3, label: 'Calculate Estimated Price', sub: 'Quantities, MOQ, VAT' },
  { n: 4, label: 'Request Final Quotation', sub: 'Send us your spec' },
  { n: 5, label: 'Approve Sample & Place Order', sub: 'We make your sample' },
] as const;

@Component({
  selector: 'tg-order-journey',
  standalone: true,
  imports: [RouterLink],
  template: `
    <nav class="journey" aria-label="Your order, step by step">
      <ol>
        @for (s of stages; track s.n) {
          <li [class.done]="s.n < stage()" [class.active]="s.n === stage()" [attr.aria-current]="s.n === stage() ? 'step' : null">
            @if (s.n === 1 && stage() > 1) {
              <a routerLink="/products" class="j-in">
                <span class="dot">✓</span>
                <span class="txt"><b>{{ s.label }}</b><small>{{ s.sub }}</small></span>
              </a>
            } @else {
              <span class="j-in">
                <span class="dot">@if (s.n < stage()) { ✓ } @else { {{ s.n }} }</span>
                <span class="txt"><b>{{ s.label }}</b><small>{{ s.sub }}</small></span>
              </span>
            }
          </li>
        }
      </ol>
    </nav>
  `,
  styles: `
    :host { display: block; }
    .journey { background: #fff; border: 1px solid #e4e0d6; border-radius: 12px; padding: 12px 14px; margin: 0 0 18px; overflow-x: auto; }
    ol { list-style: none; margin: 0; padding: 0; display: flex; gap: 6px; min-width: 640px; }
    li { flex: 1; min-width: 0; position: relative; }
    li + li::before { content: ''; position: absolute; top: 13px; left: -6px; width: 6px; height: 2px; background: #e4e0d6; }
    li.done + li::before, li.active::before { background: #3d4b37; }
    .j-in { display: flex; gap: 8px; align-items: flex-start; text-decoration: none; color: inherit; padding: 2px 4px; }
    a.j-in:hover b { text-decoration: underline; }
    .dot {
      flex: none; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center;
      font-size: 0.74rem; font-weight: 700; border: 2px solid #d6d1c4; color: #6b6f63; background: #fff;
    }
    li.done .dot, li.active .dot { background: #3d4b37; border-color: #3d4b37; color: #fff; }
    li.active .dot { box-shadow: 0 0 0 3px #dfe7d8; }
    .txt { display: flex; flex-direction: column; min-width: 0; }
    b { font-size: 0.76rem; line-height: 1.25; color: #6b6f63; font-weight: 600; }
    li.done b { color: #1c1f1b; }
    li.active b { color: #3d4b37; font-weight: 800; }
    small { font-size: 0.66rem; color: #8a8e83; margin-top: 2px; }
  `,
})
export class OrderJourneyComponent {
  /** The stage the customer is on (1–5). */
  readonly stage = input(1);
  readonly stages = ORDER_STAGES;
}
