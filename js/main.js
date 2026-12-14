// Entry point: loads the data, builds the header, market strip and tabs,
// and shows the tab named in the URL hash (#real-estate).

import { loadMarket, getMarket, getTicker, getSection } from "./data.js";
import { formatPrice, formatChange, esc } from "./format.js";
import { sectionView, updateSectionHead } from "./views/sectionView.js";
import { dealCalcView } from "./views/dealCalcView.js";
import { heatmapView } from "./views/heatmapView.js";
import { topMovers } from "./views/topMovers.js";
import { yieldCurve } from "./views/yieldCurve.js";
import { openDetail, refreshDetail } from "./detail.js";
import { updateCard } from "./components.js";
import { startLive } from "./live.js";

const STRIP = [
  ["^GSPC", "S&P 500"],
  ["^IXIC", "Nasdaq"],
  ["^TNX", "10Y Treasury"],
  ["BTC-USD", "Bitcoin"],
  ["GLD", "Gold (GLD)"], // the ETF's price, not spot gold
  ["MORTGAGE30US", "30Y Mortgage"],
];

// A small green dot, shown only while crypto prices stream (see "live-on" in setup()).
const LIVE_DOT = `<span class="live-dot live-only" title="Streaming live from Coinbase" aria-hidden="true"></span>`;

const $ = (id) => document.getElementById(id);
let views = [];
let currentId = null;

// Shows skeleton cards, loads the data, then builds the page once.
// If the data fails to load, shows a message with a Retry button.
let started = false;
async function start() {
  showSkeleton();
  try {
    await loadMarket();
  } catch (err) {
    showError(err);
    return;
  }
  $("view").removeAttribute("aria-busy");
  if (!started) {
    started = true;
    setup();
  }
}

function showSkeleton() {
  const view = $("view");
  view.setAttribute("aria-busy", "true");
  const card = `<div class="sk-card" aria-hidden="true">
    <span class="sk sk-w60"></span><span class="sk sk-w30"></span>
    <span class="sk sk-price"></span><span class="sk sk-w40"></span><span class="sk sk-spark"></span>
  </div>`;
  view.innerHTML = `
    <div class="sk-head" aria-hidden="true"><span class="sk sk-title"></span><span class="sk sk-bar"></span></div>
    <div class="card-grid">${card.repeat(10)}</div>
    <p class="visually-hidden" role="status">Loading market data…</p>`;
}

function showError(err) {
  const view = $("view");
  view.removeAttribute("aria-busy");
  view.innerHTML = `
    <div class="load-error" role="alert">
      <h1>Market data didn't load</h1>
      <p>The page couldn't fetch the latest prices. Check your internet connection, then try again.</p>
      <button type="button" class="button" id="retry">Retry</button>
      <p class="load-error-detail">${esc(err.message)}</p>
    </div>`;
  $("retry").addEventListener("click", start);
  $("retry").focus();
}

function setup() {
  // The view registry: every tab is one entry here, never hard-coded in the HTML.
  // A few sections add an extra panel under their cards.
  const extras = {
    "overall-market": (el) => topMovers(el, { onOpen: openDetail }),
    "rates-credit": yieldCurve,
  };
  const sectionTabs = getMarket().sections.map((s) => ({
    id: s.id,
    label: s.label,
    render: (el) => { sectionView(el, s, { onOpen: openDetail }); extras[s.id]?.(el); },
  }));
  views = [
    sectionTabs[0], // Overall Market stays the default tab
    { id: "heatmap", label: "Heatmap", render: (el) => heatmapView(el, { onOpen: openDetail }) },
    ...sectionTabs.slice(1),
    { id: "deal-calc", label: "Deal Calc", render: dealCalcView },
  ];

  renderStrip();
  renderStatus();
  setInterval(renderStatus, 60_000);
  renderTabs();
  window.addEventListener("hashchange", () => route());
  window.addEventListener("resize", () => { moveIndicator(); updateTabFade(); });
  $("tabs").addEventListener("scroll", updateTabFade, { passive: true });
  document.fonts?.ready.then(() => { moveIndicator(); scrollTabIntoView(false); updateTabFade(); });
  route(false);
  updateTabFade();
  // While crypto prices stream, the page root gets "live-on"; CSS then shows the
  // live dots (Crypto tab, Bitcoin in the strip), the Crypto "Live" pill and the
  // "Hourly" tag on coins not on the feed. The Crypto tab gets wider, so re-measure.
  startLive({
    onPrices: repaintLive,
    onStatus: (on) => {
      document.documentElement.classList.toggle("live-on", on);
      moveIndicator();
      updateTabFade();
    },
  });
}

// Live crypto prices arrived for these symbols: update them in place on the
// strip, the cards, the open tab's summary line and the detail panel.
function repaintLive(symbols) {
  if (STRIP.some(([s]) => symbols.has(s))) renderStrip();
  for (const card of $("view").querySelectorAll(".card[data-symbol]")) {
    if (symbols.has(card.dataset.symbol)) updateCard(card, getTicker(card.dataset.symbol));
  }
  const section = getSection(currentId);
  if (section?.tickers.some((s) => symbols.has(s))) updateSectionHead($("view"), section);
  refreshDetail(symbols);
}

function updateTabFade() {
  const tabs = $("tabs");
  tabs.classList.toggle("fade-left", tabs.scrollLeft > 1);
  tabs.classList.toggle("fade-right", tabs.scrollLeft + tabs.clientWidth < tabs.scrollWidth - 1);
}

function renderStrip() {
  $("strip").innerHTML = STRIP.map(([symbol, label]) => {
    const t = getTicker(symbol);
    const c = formatChange(t);
    return `<li class="strip-item">
      <span class="strip-label">${esc(label)}${symbol === "BTC-USD" ? LIVE_DOT : ""}</span>
      <span class="strip-price">${formatPrice(t?.price, t?.type)}</span>
      <span class="chg ${c.dir}">${c.text}</span>
    </li>`;
  }).join("");
}

// While US markets are open: "Updated 12 min ago", with a green dot if the
// data is under 2 hours old. While closed: "Markets closed · prices as of Fri close".
function renderStatus() {
  const updated = new Date(getMarket().updatedAt);
  const mins = Math.max(0, Math.round((Date.now() - updated) / 60000));
  const ago =
    mins < 1 ? "just now"
    : mins < 60 ? `${mins} min ago`
    : mins < 48 * 60 ? `${Math.round(mins / 60)} hr ago`
    : `on ${updated.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  const exact = updated.toLocaleString("en-US", {
    timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  const status = $("status");

  if (isMarketOpen(new Date())) {
    const live = mins < 120;
    status.title = `Data as of ${exact} ET`;
    status.innerHTML = `<span>Updated ${ago}</span>
      <span class="dot${live ? " is-live" : ""}" role="img" aria-label="${live ? "Data current" : "Data delayed"}"></span>`;
    return;
  }
  const close = lastClose();
  status.title = `Stocks, funds and rates as of ${close.long}. Crypto trades around the clock: it streams live from Coinbase while the green live dot shows on the Crypto tab, and otherwise updates with each refresh. Data updated ${exact} ET.`;
  status.innerHTML = `<span class="status-long">Markets closed · prices as of ${close.short}</span>
    <span class="status-short">Closed · ${close.short}</span>
    <span class="dot" role="img" aria-label="Markets closed"></span>`;
}

// The last US trading session in the data, from the S&P 500's latest date,
// so weekends and holidays come out right: "Fri close", "today's close".
function lastClose() {
  const iso = getTicker("^GSPC")?.history?.at(-1)?.[0];
  if (!iso) return { short: "last close", long: "the last close" };
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const todayET = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()); // YYYY-MM-DD
  const daysAgo = Math.round((Date.parse(todayET) - Date.parse(iso)) / 86_400_000);
  const long = `${date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })} close`;
  if (daysAgo === 0) return { short: "today's close", long };
  if (daysAgo < 7) return { short: `${date.toLocaleDateString("en-US", { weekday: "short" })} close`, long };
  return { short: `${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })} close`, long };
}

function isMarketOpen(now) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(now);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const minutes = (Number(p.hour) % 24) * 60 + Number(p.minute);
  return !["Sat", "Sun"].includes(p.weekday) && minutes >= 570 && minutes < 960; // 9:30–16:00 ET
}

function renderTabs() {
  $("tabs").innerHTML =
    views.map((v) => `<a class="tab" href="#${v.id}" data-id="${v.id}">${esc(v.label)}${v.id === "crypto" ? LIVE_DOT : ""}</a>`).join("") +
    `<span class="tab-indicator" id="tab-indicator" aria-hidden="true"></span>`;
}

function route(smooth = true) {
  const id = location.hash.slice(1);
  const view = views.find((v) => v.id === id) ?? views[0];

  for (const tab of $("tabs").querySelectorAll(".tab")) {
    if (tab.dataset.id === view.id) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }

  currentId = view.id;
  const el = $("view");
  el.replaceChildren();
  view.render(el);
  moveIndicator();
  scrollTabIntoView(smooth);
}

// Slides the underline under the active tab.
function moveIndicator() {
  const active = $("tabs").querySelector('[aria-current="page"]');
  const bar = $("tab-indicator");
  if (!active || !bar) return;
  bar.style.width = `${active.offsetWidth}px`;
  bar.style.transform = `translateX(${active.offsetLeft}px)`;
  requestAnimationFrame(() => bar.classList.add("is-ready")); // no slide on first paint
}

// On narrow screens the tab bar scrolls sideways; keep the active tab visible.
function scrollTabIntoView(smooth = true) {
  const tabs = $("tabs");
  const active = tabs.querySelector('[aria-current="page"]');
  if (!active) return;
  const left = active.offsetLeft, right = left + active.offsetWidth;
  if (left < tabs.scrollLeft || right > tabs.scrollLeft + tabs.clientWidth) {
    tabs.scrollTo({ left: left - 24, behavior: smooth ? "smooth" : "instant" });
  }
}

start();
