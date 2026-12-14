// "Top movers": the 3 biggest daily gainers and losers across every ticker
// on the dashboard. Shown under the cards on the Overall Market tab.

import { getMarket } from "../data.js";
import { formatPrice, formatPct, displaySymbol, directionOf, isRate, esc, roundHalfAway } from "../format.js";

// Left out: stale tickers (their data stopped updating), rates (they move in basis points, so a % change means little),
// weekly and monthly data (not a daily move), and the VIX (a volatility
// gauge that swings ±10% on ordinary days and would top the list every time).
const EXCLUDE = new Set(["^VIX"]);

function movers() {
  const { tickers } = getMarket();
  return Object.entries(tickers) // each symbol once, even if it's in two sections
    .filter(([symbol, t]) =>
      !EXCLUDE.has(symbol) && !(t.stale && !t.live) && !isRate(t.type) && t.frequency === "daily" && t.changePct != null && t.price != null);
}

export function topMovers(el, { onOpen } = {}) {
  const list = movers().sort((a, b) => b[1].changePct - a[1].changePct);
  if (list.length < 2) return;
  const gainers = list.slice(0, 3).filter(([, t]) => t.changePct > 0);
  const losers = list.slice(-3).reverse().filter(([, t]) => t.changePct < 0);

  const box = document.createElement("section");
  box.className = "panel movers";
  box.setAttribute("aria-labelledby", "movers-title");
  box.innerHTML = `
    <div class="panel-head">
      <h2 id="movers-title">Top movers</h2>
      <p class="panel-note">Biggest daily % moves across all ${list.length} priced tickers</p>
    </div>
    <div class="movers-cols">
      ${column("Gainers", gainers)}
      ${column("Losers", losers)}
    </div>`;
  if (onOpen) {
    box.addEventListener("click", (e) => {
      const row = e.target.closest("[data-symbol]");
      if (row) onOpen(row.dataset.symbol);
    });
  }
  el.append(box);
}

function column(title, rows) {
  const body = rows.length
    ? rows.map(([symbol, t]) => {
        const dir = directionOf(roundHalfAway(t.changePct, 2)); // as displayed
        return `<li><button type="button" class="mover" data-symbol="${esc(symbol)}"
            aria-label="${esc(t.name)} (${esc(displaySymbol(symbol))}), ${formatPrice(t.price, t.type)}, ${dir} ${formatPct(t.changePct)}">
          <span class="mover-names">
            <span class="mover-name">${esc(t.name)}</span>
            <span class="mover-symbol">${esc(displaySymbol(symbol))}</span>
          </span>
          <span class="mover-price">${formatPrice(t.price, t.type)}</span>
          <span class="mover-pct ${dir}">${dir === "up" ? "▲" : dir === "down" ? "▼" : ""} ${formatPct(t.changePct)}</span>
        </button></li>`;
      }).join("")
    : `<li class="mover-none">None today</li>`;
  return `<div class="movers-col"><h3>${title}</h3><ul>${body}</ul></div>`;
}
