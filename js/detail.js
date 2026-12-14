// The detail panel: opens when a card is clicked. It uses the browser's
// <dialog> element, which handles Esc, keeps keyboard focus inside the panel,
// and dims the page behind it.

import { getTicker } from "./data.js";
import { lineChart } from "./chart.js";
import { statGrid, sliceHistory, staleSince } from "./components.js";
import { formatPrice, formatChange, formatPct, displaySymbol, directionOf, isRate, esc, roundHalfAway } from "./format.js";

const RANGES = [
  { id: "1M", days: 30, words: "1 month" },
  { id: "6M", days: 182, words: "6 months" },
  { id: "1Y", days: 366, words: "1 year" },
];
const COLORS = { up: "#22C55E", down: "#EF4444", flat: "#8A93A6" };
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let dialog = null;
let current = null;       // { symbol, t }
let rangeId = "6M";       // remembered between panels
let returnFocus = null;

export function openDetail(symbol) {
  const t = getTicker(symbol);
  if (!t || t.price == null) return;
  dialog ??= createDialog();
  current = { symbol, t };
  returnFocus = document.activeElement;

  dialog.querySelector(".detail-panel").innerHTML = panelHtml(symbol, t);
  dialog.showModal();
  dialog.querySelector(".detail-panel").scrollTop = 0;
  drawChart();
  requestAnimationFrame(() => dialog.classList.add("is-open"));
}

function closeDetail() {
  dialog.classList.remove("is-open");
  setTimeout(() => {
    dialog.close();
    dialog.querySelector(".detail-chart")?._chart?.destroy();
    returnFocus?.focus();
  }, reduceMotion() ? 0 : 200);
}

function createDialog() {
  const d = document.createElement("dialog");
  d.className = "detail";
  d.setAttribute("aria-labelledby", "detail-title");
  d.innerHTML = `<div class="detail-panel"></div>`;
  document.body.append(d);

  d.addEventListener("cancel", (e) => { e.preventDefault(); closeDetail(); }); // Esc
  d.addEventListener("click", (e) => {
    if (e.target === d) return closeDetail(); // click on the dimmed backdrop
    if (e.target.closest(".detail-close")) return closeDetail();

    const rangeBtn = e.target.closest("[data-range]");
    if (rangeBtn) { rangeId = rangeBtn.dataset.range; drawChart(); return; }

    // ⓘ explanations: tap to toggle (hover and keyboard focus show them too).
    const info = e.target.closest(".info");
    for (const btn of d.querySelectorAll(".info[aria-expanded='true']")) {
      if (btn !== info) toggleTip(btn, false);
    }
    if (info) toggleTip(info, info.getAttribute("aria-expanded") !== "true");
  });
  return d;
}

function toggleTip(btn, open) {
  btn.setAttribute("aria-expanded", String(open));
  btn.nextElementSibling.classList.toggle("is-open", open);
}

function panelHtml(symbol, t) {
  const change = formatChange(t);
  const showLong = t.longName && t.longName !== t.name;

  return `
    <header class="detail-head">
      <div class="detail-names">
        <h2 id="detail-title">${esc(t.name)}</h2>
        <p class="detail-meta">
          <span class="detail-symbol">${esc(displaySymbol(symbol))}</span>
          ${showLong ? `<span>${esc(t.longName)}</span>` : ""}
        </p>
      </div>
      <button type="button" class="detail-close" aria-label="Close">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>
      </button>
    </header>

    <p class="detail-price">${formatPrice(t.price, t.type)}</p>
    <p class="detail-change chg ${change.dir}">${changeInner(change)}</p>

    <div class="range-row">
      <div class="seg" role="group" aria-label="Chart range">
        ${RANGES.map((r) => `<button type="button" data-range="${r.id}">${r.id}</button>`).join("")}
      </div>
      <p class="range-change" aria-live="polite"></p>
    </div>
    <div class="detail-chart"><canvas role="img"></canvas></div>

    ${statGrid(t)}
    <p class="detail-source">${sourceText(t)}</p>`;
}

const changeInner = (change) => `
  ${change.arrow} ${change.text}
  ${change.sub ? `<span class="card-sub">${change.sub}</span>` : ""}`;

function sourceText(t) {
  if (t.live) return "Price: live from Coinbase; the change is over the last 24 hours. Chart and stats: Yahoo Finance, via yfinance.";
  const since = staleSince(t);
  return (since ? `No new data since ${since}. ` : "") + (t.type === "mortgage" ? "Source: Freddie Mac weekly mortgage survey, via FRED."
    : t.type === "housing" ? "Source: U.S. Census Bureau, via FRED. Thousands of units at a seasonally adjusted annual rate; released monthly with a lag."
    : t.source === "fred" ? "Source: Federal Reserve Bank of St. Louis (FRED)."
    : "Source: Yahoo Finance, via yfinance. Prices may be delayed.");
}

// Live crypto prices: if the open panel shows one of these symbols, update its
// price, change and source line in place (the chart keeps the daily history).
export function refreshDetail(symbols) {
  if (!dialog?.open || !current || !symbols.has(current.symbol)) return;
  const { t } = current;
  const change = formatChange(t);
  dialog.querySelector(".detail-price").textContent = formatPrice(t.price, t.type);
  const el = dialog.querySelector(".detail-change");
  el.className = `detail-change chg ${change.dir}`;
  el.innerHTML = changeInner(change);
  dialog.querySelector(".detail-source").textContent = sourceText(t);
}

// Draws (or redraws) the chart for the selected range. The line is green or
// red depending on whether the price is up over that range.
function drawChart() {
  const { t } = current;
  const range = RANGES.find((r) => r.id === rangeId);
  const points = sliceHistory(t.history, range.days, 2);
  const first = points[0]?.[1], last = points[points.length - 1]?.[1];

  for (const btn of dialog.querySelectorAll("[data-range]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.range === rangeId));
  }

  // The color follows the move as displayed, after rounding.
  let moved, dir;
  if (isRate(t.type)) {
    const bp = roundHalfAway((last - first) * 100);
    dir = directionOf(bp);
    moved = `${bp > 0 ? "+" : bp < 0 ? "−" : ""}${Math.abs(bp)} bp`;
  } else {
    const pct = ((last - first) / first) * 100;
    dir = directionOf(roundHalfAway(pct, 2));
    moved = formatPct(pct);
  }
  dialog.querySelector(".range-change").innerHTML =
    `<span class="chg ${dir}">${moved}</span> over ${range.words}`;

  const box = dialog.querySelector(".detail-chart");
  box.querySelector("canvas").setAttribute("aria-label",
    `Price chart for ${t.name} over ${range.words}: ${dir === "flat" ? "unchanged" : dir} ${moved}`);

  // Axis labels use only the decimals they need: $250, $3.50, $0.25.
  const decimals = Math.abs(last) >= 10 ? 0 : 2;
  const prefix = t.type === "index" ? "" : "$";
  lineChart(box, [{ label: t.name, points, color: COLORS[dir] }], {
    format: (v) => formatPrice(v, t.type),
    tickFormat: isRate(t.type) || t.type === "housing"
      ? (v) => formatPrice(v, t.type)
      : (v) => prefix + v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
  });
}
