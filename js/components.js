// Reusable building blocks: the ticker card and its sparkline.

import { formatPrice, formatChange, displaySymbol, directionOf, esc } from "./format.js";

// The last ~30 days of closes. Weekly series (mortgage rates) only have a few
// points in 30 days, so always keep at least `minPoints`.
export function recentValues(history, days = 30, minPoints = 8) {
  if (!history?.length) return [];
  const cutoff = new Date(history[history.length - 1][0]);
  cutoff.setDate(cutoff.getDate() - days);
  const from = cutoff.toISOString().slice(0, 10);
  let points = history.filter(([date]) => date >= from);
  if (points.length < minPoints) points = history.slice(-minPoints);
  return points.map(([, close]) => close);
}

// A hand-drawn SVG line chart. The dashed line marks where the period started.
let gradientId = 0;
export function sparkline(values, dir) {
  const W = 200, H = 48, PAD = 3;
  if (values.length < 2) {
    return `<svg class="spark is-empty" viewBox="0 0 ${W} ${H}" aria-hidden="true"><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}"/></svg>`;
  }
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const x = (i) => ((i / (values.length - 1)) * W).toFixed(1);
  const y = (v) => (PAD + (1 - (v - min) / span) * (H - 2 * PAD)).toFixed(1);
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join("");
  const id = `spark-fill-${++gradientId}`;
  return `<svg class="spark ${dir}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="currentColor" stop-opacity="0.22"/>
      <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
    </linearGradient></defs>
    <line class="spark-ref" x1="0" x2="${W}" y1="${y(values[0])}" y2="${y(values[0])}"/>
    <path class="spark-area" d="${line}L${W},${H}L0,${H}Z" fill="url(#${id})"/>
    <path class="spark-line" d="${line}" pathLength="1"/>
  </svg>`;
}

// One card design for every ticker in every section.
export function tickerCard(symbol, t, { index = 0, onOpen } = {}) {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "card";
  card.style.setProperty("--i", index);

  const hasData = t && t.price != null;
  const change = formatChange(t);
  const name = t?.name ?? symbol;
  const shortSymbol = displaySymbol(symbol);
  if (!hasData) card.classList.add("is-empty");

  // The change text follows the daily move; the sparkline follows its own
  // 30-day direction, so the line's color always matches its shape.
  const values = hasData ? recentValues(t.history) : [];
  const trend = values.length > 1 ? directionOf(values[values.length - 1] - values[0]) : "flat";

  card.innerHTML = `
    <span class="card-top">
      <span class="card-title">${esc(name)}</span>
      ${t?.type === "mortgage" ? '<span class="tag">Weekly</span>' : ""}
    </span>
    <span class="card-symbol">${esc(shortSymbol)}</span>
    <span class="card-price">${formatPrice(t?.price, t?.type)}</span>
    <span class="card-change chg ${change.dir}">
      ${hasData ? `${change.arrow} ${change.text}` : "No data"}
      ${hasData && change.sub ? `<span class="card-sub">${change.sub}</span>` : ""}
    </span>
    ${sparkline(values, trend)}`;

  const spoken = hasData
    ? `${name} (${shortSymbol}), ${formatPrice(t.price, t.type)}, ${change.dir === "flat" ? "unchanged" : change.dir} ${change.text}`
    : `${name} (${shortSymbol}), no data`;
  card.setAttribute("aria-label", spoken);
  if (onOpen) card.addEventListener("click", () => onOpen(symbol));
  return card;
}
