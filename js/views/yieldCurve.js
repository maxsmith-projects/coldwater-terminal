// The Treasury yield curve: every Treasury maturity in the data on one line,
// with the curve from one month earlier (dashed) for comparison.
// Shown under the cards on the Rates & Credit tab.

import { getTicker } from "../data.js";
import { lineChart } from "../chart.js";
import { formatPrice, roundHalfAway } from "../format.js";

// Shortest to longest. The fed funds rate is an overnight bank rate, not a
// Treasury, so it isn't on the curve.
const MATURITIES = [
  ["^IRX", "3M", "13-week bill"],
  ["DGS2", "2Y", "2-year"],
  ["^FVX", "5Y", "5-year"],
  ["^TNX", "10Y", "10-year"],
  ["^TYX", "30Y", "30-year"],
];

const shortDate = (iso) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

// The same day one month earlier, clamped to the end of that month:
// "2026-03-31" → "2026-02-28" (plain setMonth would roll over to Mar 3).
export function monthBefore(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const lastDay = new Date(y, m - 1, 0).getDate(); // days in the previous month
  const past = new Date(y, m - 2, Math.min(d, lastDay));
  const pad = (n) => String(n).padStart(2, "0");
  return `${past.getFullYear()}-${pad(past.getMonth() + 1)}-${pad(past.getDate())}`;
}

// The last value on or before `iso` (markets are closed some days).
const valueOn = (history, iso) => history.filter(([date]) => date <= iso).at(-1)?.[1] ?? null;

export function yieldCurve(el) {
  const rows = MATURITIES.map(([symbol, label, words]) => ({ symbol, label, words, t: getTicker(symbol) }))
    .filter((r) => r.t?.price != null && r.t.history?.length);
  if (rows.length < 2) return; // not enough data to draw a curve

  // "1 month ago" is one calendar month before the latest date in the data.
  const latest = rows.map((r) => r.t.history.at(-1)[0]).sort().at(-1);
  const pastIso = monthBefore(latest);

  const today = rows.map((r) => [r.label, r.t.price]);
  const before = rows.map((r) => [r.label, valueOn(r.t.history, pastIso)]);
  const pastLabel = shortDate(pastIso);

  const box = document.createElement("section");
  box.className = "panel curve";
  box.setAttribute("aria-labelledby", "curve-title");
  box.innerHTML = `
    <div class="panel-head">
      <h2 id="curve-title">Treasury yield curve</h2>
      <p class="panel-note">${describe(today, before)}</p>
    </div>
    <div class="curve-chart"><canvas role="img" aria-label="${ariaText(rows, today, before, pastLabel)}"></canvas></div>
    <p class="panel-foot">Each point is the yield on a US Treasury of that maturity. Normally longer loans pay more, so the line slopes up; when short rates are above long rates the curve is “inverted”.</p>`;
  el.append(box);

  const words = Object.fromEntries(rows.map((r) => [r.label, r.words]));
  lineChart(box.querySelector(".curve-chart"), [
    { label: `Latest (${shortDate(latest)})`, points: today, color: "#4F8CFF", pointRadius: 4 },
    { label: `1 month ago (${pastLabel})`, points: before, color: "#8A93A6", dash: [6, 5], pointRadius: 3 },
  ], {
    format: (v) => formatPrice(v, "yield"),
    tickFormat: (v) => `${v.toFixed(2)}%`,
    xLabel: (label) => label,
    xTitle: (label) => `${words[label]} Treasury`,
  });
}

// One line on the shape: "10Y minus 3M: +64 bp. Long rates fell 2 bp over the month."
function describe(today, before) {
  const bp = (n) => {
    const r = roundHalfAway(n * 100);
    return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r)} bp`;
  };
  const first = today[0], last = today.at(-1);
  const slope = roundHalfAway((last[1] - first[1]) * 100) / 100; // as displayed, so "0 bp" reads "flat"
  const shape = slope > 0 ? "upward-sloping" : slope < 0 ? "inverted" : "flat";
  const lastBefore = before.at(-1)[1];
  const moved = lastBefore == null ? "" : ` The ${last[0]} yield moved ${bp(last[1] - lastBefore)} over the month.`;
  return `${last[0]} minus ${first[0]}: <strong>${bp(slope)}</strong> (${shape}).${moved}`;
}

function ariaText(rows, today, before, pastLabel) {
  const pct = (v) => (v == null ? "no data" : `${v.toFixed(2)}%`);
  return `Treasury yield curve. ${rows.map((r, i) => `${r.label} ${pct(today[i][1])} (${pastLabel}: ${pct(before[i][1])})`).join("; ")}.`;
}
