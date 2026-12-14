// Reusable building blocks: the ticker card and its sparkline.

import { getTicker } from "./data.js";
import { formatPrice, formatChange, formatBig, displaySymbol, directionOf, esc } from "./format.js";

// The [date, close] pairs from the last `days` calendar days. Weekly series
// (mortgage rates) only have a few points in a month, so keep at least `minPoints`.
export function sliceHistory(history, days, minPoints = 8) {
  if (!history?.length) return [];
  const cutoff = new Date(history[history.length - 1][0]);
  cutoff.setDate(cutoff.getDate() - days);
  const from = cutoff.toISOString().slice(0, 10);
  const points = history.filter(([date]) => date >= from);
  return points.length < minPoints ? history.slice(-minPoints) : points;
}

export const recentValues = (history) => sliceHistory(history, 30).map(([, close]) => close);

// "Dec 11" for a ticker whose data stopped updating (stale in market.json), else null.
export function staleSince(t) {
  const iso = t?.stale && !t.live ? t.history?.at(-1)?.[0] : null;
  return iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : null;
}

// "Sun" for a ticker whose last price is newer than the stock market's last
// session (the S&P 500's latest date), e.g. futures and the dollar index on a
// Sunday evening; else null. Crypto trades every day, so it's left out.
export function newerThanClose(t) {
  const iso = t?.history?.at(-1)?.[0];
  const close = getTicker("^GSPC")?.history?.at(-1)?.[0];
  if (!iso || !close || iso <= close || t.type === "crypto") return null;
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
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
  if (!hasData) {
    card.classList.add("is-empty");
    card.disabled = true; // nothing to open, so it isn't clickable
  }

  // The change text follows the daily move; the sparkline follows its own
  // 30-day direction, so the line's color always matches its shape.
  const values = hasData ? recentValues(t.history) : [];
  const trend = values.length > 1 ? directionOf(values[values.length - 1] - values[0]) : "flat";
  const since = hasData ? staleSince(t) : null;
  const newer = hasData && !since ? newerThanClose(t) : null;

  card.dataset.symbol = symbol;
  card.classList.toggle("is-live", !!t?.live);
  card.innerHTML = `
    <span class="card-top">
      <span class="card-title">${esc(name)}</span>
      ${since ? `<span class="tag tag-stale" title="No new data since ${since}">As of ${since}</span>`
        : newer ? `<span class="tag" title="Last price is from ${newer}, after the stock market's last close">As of ${newer}</span>`
        // Shown by CSS only while crypto streams, on a coin that isn't on the feed (Monero).
        : t?.type === "crypto" ? `<span class="tag tag-hourly" title="Not on the live feed; updates hourly">Hourly</span>`
        : t?.frequency === "weekly" || t?.frequency === "monthly" ? `<span class="tag">${t.frequency === "weekly" ? "Weekly" : "Monthly"}</span>` : ""}
    </span>
    <span class="card-symbol">${esc(shortSymbol)}</span>
    <span class="card-price">${formatPrice(t?.price, t?.type)}</span>
    <span class="card-change chg ${change.dir}">${changeInner(hasData, change)}</span>
    ${sparkline(values, trend)}`;

  card.setAttribute("aria-label", cardLabel(symbol, t, change, hasData));
  if (onOpen) card.addEventListener("click", () => onOpen(symbol));
  return card;
}

// Updates a card's price and change in place (live crypto prices), without
// rebuilding it, so the sparkline doesn't replay and focus stays put.
export function updateCard(card, t) {
  const change = formatChange(t);
  card.querySelector(".card-price").textContent = formatPrice(t.price, t.type);
  const el = card.querySelector(".card-change");
  el.className = `card-change chg ${change.dir}`;
  el.innerHTML = changeInner(true, change);
  if (t.live) card.querySelector(".tag-stale")?.remove(); // a live price is current again
  card.classList.toggle("is-live", !!t.live);
  card.setAttribute("aria-label", cardLabel(card.dataset.symbol, t, change, true));
}

const changeInner = (hasData, change) => `
  ${hasData ? `${change.arrow} ${change.text}` : "No data"}
  ${hasData && change.sub ? `<span class="card-sub">${change.sub}</span>` : ""}`;

function cardLabel(symbol, t, change, hasData) {
  const name = t?.name ?? symbol;
  const shortSymbol = displaySymbol(symbol);
  const since = staleSince(t) ?? newerThanClose(t);
  return hasData
    ? `${name} (${shortSymbol}), ${formatPrice(t.price, t.type)}, ${change.dir === "flat" ? "unchanged" : change.dir} ${change.text}${since ? `, data as of ${since}` : ""}`
    : `${name} (${shortSymbol}), no data`;
}

// ---------- Stats grid (detail panel) ----------
// Which stats each ticker type shows (SPEC §6). A stat with no value is
// skipped entirely, never shown as "N/A".
const ALL = ["stock", "etf", "index", "future", "crypto", "yield", "mortgage", "spread", "housing"];
const TRADED = ["stock", "etf", "index", "future", "crypto"];
const STATS = [
  {
    label: "Market cap", needs: ["marketCap"], types: ["stock", "crypto"],
    tip: "The total value of all shares (or coins) at today's price.",
    value: (s) => formatBig(s.marketCap),
  },
  {
    label: "Fund assets", needs: ["totalAssets"], types: ["etf"],
    tip: "The total money invested in the fund (assets under management).",
    value: (s) => formatBig(s.totalAssets),
  },
  {
    label: "Beta", needs: ["beta"], types: ["stock"],
    tip: "How much the stock tends to move relative to the S&P 500; 1.0 = same as the market.",
    value: (s) => s.beta.toFixed(2),
  },
  {
    label: "P/E (trailing)", needs: ["trailingPE"], types: ["stock"],
    tip: "Price divided by the last 12 months of earnings per share. Higher means investors pay more for each dollar of profit.",
    value: (s) => s.trailingPE.toFixed(1),
  },
  {
    label: "Volume", needs: ["volume"], types: ["stock", "etf", "future", "crypto"],
    tip: "How much traded in the latest session. For crypto, the dollar value traded in 24 hours.",
    value: (s, t) => formatBig(s.volume, t.type === "crypto" ? "$" : ""),
  },
  {
    label: "Avg volume", needs: ["averageVolume"], types: ["stock", "etf", "future", "crypto"],
    tip: "The average daily volume over the past 3 months, for judging whether today was busy or quiet.",
    value: (s, t) => formatBig(s.averageVolume, t.type === "crypto" ? "$" : ""),
  },
  {
    label: "Day range", needs: ["dayLow", "dayHigh"], types: TRADED, wide: true,
    tip: "The lowest and highest price in the latest session. The marker shows the latest price.",
    range: ["dayLow", "dayHigh"],
  },
  {
    label: "52-week range", needs: ["fiftyTwoWeekLow", "fiftyTwoWeekHigh"], types: ALL, wide: true,
    tip: "The lowest and highest price over the past year. The marker shows where today's price sits.",
    range: ["fiftyTwoWeekLow", "fiftyTwoWeekHigh"],
  },
];

const usable = (v) => typeof v === "number" && Number.isFinite(v);

export function statGrid(t) {
  const s = t.stats ?? {};
  const rows = STATS.filter((st) => st.types.includes(t.type) && st.needs.every((k) => usable(s[k])));
  if (!rows.length) return "";

  return `<dl class="stat-grid">${rows.map((st, i) => {
    let value;
    if (st.range) {
      const [low, high] = st.range.map((k) => s[k]);
      const pos = usable(t.price) && high > low ? Math.min(100, Math.max(0, ((t.price - low) / (high - low)) * 100)) : null;
      value = `<span>${formatPrice(low, t.type)} – ${formatPrice(high, t.type)}</span>
        ${pos == null ? "" : `<span class="range-bar" aria-hidden="true"><span style="left:${pos.toFixed(1)}%"></span></span>`}`;
    } else {
      value = st.value(s, t);
    }
    const tipId = `tip-${i}`;
    return `<div class="stat${st.wide ? " stat-wide" : ""}">
      <dt>
        <span>${st.label}</span>
        <button type="button" class="info" aria-label="What is ${st.label}?" aria-describedby="${tipId}" aria-expanded="false">i</button>
        <span class="tip" id="${tipId}" role="tooltip">${st.tip}</span>
      </dt>
      <dd>${value}</dd>
    </div>`;
  }).join("")}</dl>`;
}
