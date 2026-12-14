// Number formatting by ticker type. Every view uses these, so all prices,
// changes and big numbers look the same across the site.

const MINUS = "−"; // a true minus sign lines up better than a hyphen

// Rates move in basis points. "spread" is a yield difference, like 2s10s.
export const isRate = (type) => type === "yield" || type === "mortgage" || type === "spread";

const fixed = (n, decimals) =>
  Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const signOf = (n) => (n > 0 ? "+" : n < 0 ? MINUS : "");

// Rounds halves away from zero, so +0.5 bp and −0.5 bp both round outward
// (JavaScript's Math.round(-0.5) gives 0 but Math.round(0.5) gives 1).
// Arrows and signs come from this rounded value, so "▼ 0 bp" can't happen.
export function roundHalfAway(n, decimals = 0) {
  const f = 10 ** decimals;
  return (Math.sign(n) * Math.round(Math.abs(n) * f)) / f;
}

const decimalsFor = (value, type) => (type === "crypto" && Math.abs(value) < 1 ? 4 : 2);

export function formatPrice(value, type) {
  if (value == null) return "—";
  const neg = value < 0 ? MINUS : "";
  if (type === "spread") { // 0.14 → +14 bp
    const bp = roundHalfAway(value * 100);
    return `${signOf(bp)}${Math.abs(bp)} bp`;
  }
  if (type === "housing") return `${neg}${fixed(value, 0)}K`; // thousands of units, annual rate
  if (isRate(type)) return `${neg}${fixed(value, 2)}%`;
  const body = fixed(value, decimalsFor(value, type));
  return type === "index" ? `${neg}${body}` : `${neg}$${body}`;
}

export function formatPct(pct) {
  const r = roundHalfAway(pct, 2); // so −0.004 shows "0.00%", not "−0.00%"
  return `${signOf(r)}${fixed(r, 2)}%`;
}

export const directionOf = (n) => (n > 0 ? "up" : n < 0 ? "down" : "flat");

// What a weekly or monthly change compares: "vs last week", "Oct vs Sep".
function periodLabel(t) {
  if (t.frequency === "weekly") return "vs last week";
  if (t.frequency === "monthly" && t.history?.length > 1) {
    const month = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short" });
    return `${month(t.history[t.history.length - 1][0])} vs ${month(t.history[t.history.length - 2][0])}`;
  }
  return "";
}

// The latest change for a card or the market strip.
// Rates show basis points (+3 bp); everything else shows a percent.
export function formatChange(t) {
  if (!t || t.change == null) return { dir: "flat", arrow: "", text: "—", sub: "" };
  const arrowFor = (dir) => (dir === "up" ? "▲" : dir === "down" ? "▼" : "");
  if (isRate(t.type)) {
    const bp = roundHalfAway(t.change * 100);
    const dir = directionOf(bp);
    return { dir, arrow: arrowFor(dir), text: `${signOf(bp)}${Math.abs(bp)} bp`, sub: periodLabel(t) };
  }
  // The direction follows the headline percent as displayed (2 decimals), or
  // the rounded price change when there is no percent.
  const decimals = decimalsFor(t.price, t.type);
  const rounded = roundHalfAway(t.change, decimals); // so a tiny move shows "0.00", not "−0.00"
  const dir = directionOf(t.changePct == null ? rounded : roundHalfAway(t.changePct, 2));
  const arrow = arrowFor(dir);
  const pctText = t.changePct == null ? "—" : formatPct(t.changePct);
  if (t.frequency !== "daily" && t.frequency) return { dir, arrow, text: pctText, sub: periodLabel(t) };
  const sub = `${signOf(rounded)}${fixed(rounded, decimals)}`;
  return { dir, arrow, text: pctText, sub };
}

// $2.95T, $64.1B, 3.1M
export function formatBig(n, prefix = "$") {
  if (n == null) return "—";
  const units = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];
  for (const [size, unit] of units) {
    if (Math.abs(n) >= size) return `${prefix}${(n / size).toFixed(n / size >= 100 ? 0 : n / size >= 10 ? 1 : 2)}${unit}`;
  }
  return `${prefix}${fixed(n, 0)}`;
}

// Short, readable symbols: ^GSPC → GSPC, BTC-USD → BTC, CL=F → CL, MORTGAGE30US → 30Y FRM
export function displaySymbol(sym) {
  if (sym === "DX-Y.NYB") return "DXY";
  const m = sym.match(/^MORTGAGE(\d+)US$/);
  if (m) return `${m[1]}Y FRM`;
  return sym.replace(/^\^/, "").replace(/-USD$/, "").replace(/=F$/, "");
}

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
