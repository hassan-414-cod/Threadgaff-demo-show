/** Shared look of the pricing calculator screens (matches the product editor's cards). */
export const PRICING_UI_STYLES = `
  :host { display: block; color: #1c1f1b; }
  .pc-card {
    background: #fff; border: 1px solid #e4e0d6; border-radius: 12px;
    padding: 18px 20px; box-shadow: 0 1px 2px rgba(28, 31, 27, 0.04); margin-top: 16px;
  }
  .pc-h { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
  .pc-h h2 { margin: 0; font-size: 1.05rem; }
  .pc-h p { margin: 4px 0 0; color: #6b6f63; font-size: 0.82rem; max-width: 70ch; }
  .pc-sub { margin: 18px 0 8px; font-size: 0.74rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: #4a4e46; }
  label { display: block; font-size: 0.68rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; margin: 0 0 5px; color: #4a4e46; }
  input[type='text'], input[type='number'], select, textarea {
    width: 100%; padding: 9px 10px; border: 1px solid #e4e0d6; border-radius: 8px;
    background: #fff; font: inherit; font-size: 0.86rem; color: #1c1f1b; box-sizing: border-box;
  }
  input:focus, select:focus, textarea:focus { outline: 2px solid #b9c7ae; border-color: #3d4b37; }
  .hint { margin: 4px 0 0; font-size: 0.72rem; color: #6b6f63; line-height: 1.4; }
  .grid { display: grid; gap: 12px; }
  .g2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .g3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .g4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .btn {
    border: 0; cursor: pointer; padding: 8px 12px; font-weight: 600; font-size: 0.78rem;
    border-radius: 8px; font-family: inherit; display: inline-flex; align-items: center; gap: 6px;
    background: #fff; color: #1c1f1b; white-space: nowrap;
  }
  .btn-main { background: #3d4b37; color: #fff; }
  .btn-ghost { border: 1px solid #e4e0d6; }
  .btn-danger { background: #f8e8e6; color: #8b3a2f; border: 1px solid #efd2cd; }
  .btn-x { padding: 4px 8px; border: 1px solid #e4e0d6; color: #8b3a2f; background: #fff; }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .note { padding: 10px 12px; border-radius: 8px; font-size: 0.82rem; margin-bottom: 12px; background: #eef2ea; color: #2f3b2a; }
  .note.err { background: #f8e8e6; color: #8b3a2f; }
  .note.warn { background: #fbf3df; color: #6d5313; }
  .empty { padding: 18px; border: 1px dashed #d6d1c4; border-radius: 10px; text-align: center; color: #6b6f63; font-size: 0.86rem; }
  .empty .row { justify-content: center; margin-top: 10px; }
  table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
  th, td { padding: 7px 8px; border-bottom: 1px solid #efece4; text-align: left; vertical-align: middle; }
  th { font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.04em; color: #6b6f63; font-weight: 700; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tr.key td { font-weight: 700; background: #f4f6f1; }
  tr.sub td { color: #6b6f63; font-size: 0.76rem; }
  tr.sub td:first-child { padding-left: 22px; }
  .ok { color: #2f6b2f; }
  .bad { color: #a33a2c; font-weight: 700; }
  .chip { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 999px; border: 1px solid #e4e0d6; background: #fff; font-size: 0.8rem; cursor: pointer; }
  .chip.on { border-color: #3d4b37; background: #eef2ea; font-weight: 700; }
  .chip .tag { font-size: 0.62rem; text-transform: uppercase; letter-spacing: 0.05em; background: #3d4b37; color: #fff; border-radius: 999px; padding: 1px 6px; }
  .scroll { overflow-x: auto; }
  @media (max-width: 760px) { .g2, .g3, .g4 { grid-template-columns: 1fr; } }
`;
