// Number formatting by ticker type. Every view uses these, so all prices,
// changes and big numbers look the same across the site.

const MINUS = "−"; // a true minus sign lines up better than a hyphen

export const isRate = (type) => type === "yield" || type === "mortgage";

const fixed = (n, decimals) =>
  Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const signOf = (n) => (n > 0 ? "+" : n < 0 ? MINUS : "");

const decimalsFor = (value, type) => (type === "crypto" && Math.abs(value) < 1 ? 4 : 2);

export function formatPrice(value, type) {
  if (value == null) return "—";
  const neg = value < 0 ? MINUS : "";
  if (isRate(type)) return `${neg}${fixed(value, 2)}%`;
  const body = fixed(value, decimalsFor(value, type));
  return type === "index" ? `${neg}${body}` : `${neg}$${body}`;
}

export const formatPct = (pct) => `${signOf(pct)}${fixed(pct, 2)}%`;

export const directionOf = (n) => (n > 0 ? "up" : n < 0 ? "down" : "flat");

// Daily change for a card or the market strip.
// Rates show basis points (+3 bp); everything else shows a percent.
export function formatChange(t) {
  if (!t || t.change == null) return { dir: "flat", arrow: "", text: "—", sub: "" };
  const dir = directionOf(t.change);
  const arrow = dir === "up" ? "▲" : dir === "down" ? "▼" : "";
  if (isRate(t.type)) {
    const bp = Math.round(t.change * 100);
    return { dir, arrow, text: `${signOf(bp)}${Math.abs(bp)} bp`, sub: t.type === "mortgage" ? "vs last week" : "" };
  }
  const decimals = decimalsFor(t.price, t.type);
  const rounded = Number(t.change.toFixed(decimals)); // so a tiny move shows "0.00", not "−0.00"
  const sub = `${signOf(rounded)}${fixed(rounded, decimals)}`;
  return { dir, arrow, text: t.changePct == null ? "—" : formatPct(t.changePct), sub };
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
  const m = sym.match(/^MORTGAGE(\d+)US$/);
  if (m) return `${m[1]}Y FRM`;
  return sym.replace(/^\^/, "").replace(/-USD$/, "").replace(/=F$/, "");
}

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
