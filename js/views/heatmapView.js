// Market heatmap: one panel per section, with a tile for every ticker that has
// a size. Tile area = market cap (fund assets for ETFs); color = daily % change.
// Indices, futures, rates and FRED data have no size, so they're left out.
// Clicking a tile opens the same detail panel as a card.

import { getMarket, getTicker } from "../data.js";
import { formatPct, formatBig, displaySymbol, esc } from "../format.js";

const CAP = 3; // colors max out at ±3%

// The size behind a tile's area, or null if the ticker has none.
function sizeOf(t) {
  if (!t || t.price == null) return null;
  const s = t.stats ?? {};
  const v = t.type === "etf" ? s.totalAssets : t.type === "stock" || t.type === "crypto" ? s.marketCap : null;
  return typeof v === "number" && v > 0 ? v : null;
}

// Grey at 0%, deepening to green or red at ±3%. The end colors are dark
// enough for white text to stay readable.
const NEUTRAL = [43, 50, 66], GREEN = [21, 128, 61], RED = [185, 28, 28];
function colorFor(pct) {
  if (pct == null) return `rgb(${NEUTRAL})`;
  const k = Math.min(Math.abs(pct), CAP) / CAP;
  const end = pct > 0 ? GREEN : RED;
  return `rgb(${NEUTRAL.map((n, i) => Math.round(n + (end[i] - n) * k))})`;
}

// Squarified treemap (Bruls, Huizing & van Wijk): fills a rectangle with
// rectangles whose areas match the values, keeping each as close to square
// as possible. Values must be sorted largest first.
export function squarify(values, x, y, w, h) {
  const total = values.reduce((a, b) => a + b, 0);
  const areas = values.map((v) => (v / total) * w * h);
  const out = [];
  // How stretched the worst rectangle in a row would be (1 = square).
  const worst = (row, side) => {
    const s = row.reduce((a, b) => a + b, 0);
    return Math.max((side * side * Math.max(...row)) / (s * s), (s * s) / (side * side * Math.min(...row)));
  };
  let i = 0;
  while (i < areas.length) {
    const side = Math.min(w, h);
    const row = [areas[i++]];
    while (i < areas.length && worst([...row, areas[i]], side) <= worst(row, side)) row.push(areas[i++]);
    const thick = row.reduce((a, b) => a + b, 0) / side;
    let offset = 0;
    for (const a of row) {
      const len = a / thick;
      out.push(w >= h ? { x, y: y + offset, w: thick, h: len } : { x: x + offset, y, w: len, h: thick });
      offset += len;
    }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
  }
  return out;
}

export function heatmapView(el, { onOpen } = {}) {
  // Each section's sized tickers, largest first; sections ordered by total size.
  const groups = getMarket().sections
    .map((s) => {
      const tiles = s.tickers
        .map((symbol) => ({ symbol, t: getTicker(symbol), size: sizeOf(getTicker(symbol)) }))
        .filter((x) => x.size != null)
        .sort((a, b) => b.size - a.size);
      return { section: s, tiles, total: tiles.reduce((a, x) => a + x.size, 0) };
    })
    .filter((g) => g.tiles.length)
    .sort((a, b) => b.total - a.total);

  const head = document.createElement("header");
  head.className = "section-head";
  head.innerHTML = `
    <div class="section-title-row">
      <h1>Heatmap</h1>
      <div class="heat-legend">
        <span>Size: market cap (fund assets for ETFs) · Color: today's change</span>
        <span class="heat-scale" aria-hidden="true">
          <span>−${CAP}%</span><span class="heat-bar"></span><span>+${CAP}%</span>
        </span>
      </div>
    </div>
    <div class="breadth" aria-hidden="true"><span class="flat" style="flex-grow:1"></span></div>`;

  // No ticker has a size (the market-cap download failed): say so instead of a blank page.
  if (!groups.length) {
    const empty = document.createElement("section");
    empty.className = "panel";
    empty.innerHTML = `<p class="panel-note">Market caps and fund sizes didn't load in the latest update, so the heatmap can't be drawn. Prices on the other tabs are unaffected; this should fix itself at the next hourly refresh.</p>`;
    el.append(head, empty);
    return;
  }

  const grid = document.createElement("div");
  grid.className = "heat-grid";
  for (const g of groups) {
    const panel = document.createElement("section");
    panel.className = "heat-panel";
    panel.innerHTML = `
      <h2 class="heat-head"><span>${esc(g.section.label)}</span><span class="heat-total">${formatBig(g.total)}</span></h2>
      <div class="heat-map"></div>`;
    grid.append(panel);
    const map = panel.querySelector(".heat-map");
    map._group = g;
  }

  grid.addEventListener("click", (e) => {
    const tile = e.target.closest("[data-symbol]");
    if (tile && onOpen) onOpen(tile.dataset.symbol);
  });

  el.append(head, grid);

  // Lay out each map now and again whenever its size changes (window resize,
  // phone rotation). The observer stops once the tab is closed.
  const observer = new ResizeObserver((entries) => {
    if (!grid.isConnected) return observer.disconnect();
    for (const entry of entries) layout(entry.target);
  });
  for (const map of grid.querySelectorAll(".heat-map")) observer.observe(map);
}

function layout(map) {
  const W = map.clientWidth, H = map.clientHeight;
  if (!W || !H) return;
  const { tiles } = map._group;
  const rects = squarify(tiles.map((x) => x.size), 0, 0, W, H);
  const GAP = 2;

  map.innerHTML = tiles.map(({ symbol, t, size }, i) => {
    const r = rects[i];
    const w = Math.max(0, r.w - GAP), h = Math.max(0, r.h - GAP);
    const sym = displaySymbol(symbol);
    const pct = t.changePct == null ? "—" : formatPct(t.changePct);
    const sizeWord = t.type === "etf" ? "fund assets" : "market cap";
    const label = `${t.name} (${sym}), ${formatBig(size)} ${sizeWord}, ${pct} today`;
    // Text only where it fits; small tiles still show it on hover.
    const fs = Math.max(11, Math.min(20, Math.min(w / 4.5, h / 2.8)));
    const showSym = w >= 34 && h >= 22;
    const showPct = w >= 44 && h >= 40;
    const showName = w >= 120 && h >= 84;
    return `<button type="button" class="heat-tile" data-symbol="${esc(symbol)}"
        style="left:${(r.x + GAP / 2).toFixed(1)}px;top:${(r.y + GAP / 2).toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;background:${colorFor(t.changePct)};font-size:${fs.toFixed(1)}px"
        title="${esc(label)}" aria-label="${esc(label)}">
      ${showSym ? `<span class="heat-sym">${esc(sym)}</span>` : ""}
      ${showName ? `<span class="heat-name">${esc(t.name)}</span>` : ""}
      ${showPct ? `<span class="heat-pct">${pct}</span>` : ""}
    </button>`;
  }).join("");
}
