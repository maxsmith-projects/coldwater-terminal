// Entry point: loads the data, builds the header, market strip and tabs,
// and shows the tab named in the URL hash (#real-estate).

import { loadMarket, getMarket, getTicker } from "./data.js";
import { formatPrice, formatChange, esc } from "./format.js";
import { sectionView } from "./views/sectionView.js";
import { dealCalcView } from "./views/dealCalcView.js";
import { openDetail } from "./detail.js";

const STRIP = [
  ["^GSPC", "S&P 500"],
  ["^IXIC", "Nasdaq"],
  ["^TNX", "10Y Treasury"],
  ["BTC-USD", "Bitcoin"],
  ["GLD", "Gold (GLD)"], // the ETF's price, not spot gold
  ["MORTGAGE30US", "30Y Mortgage"],
];

const $ = (id) => document.getElementById(id);
let views = [];

async function init() {
  try {
    await loadMarket();
  } catch (err) {
    $("view").textContent = err.message; // friendly error + retry come in step 5
    return;
  }

  // The view registry: every tab is one entry here, never hard-coded in the HTML.
  views = [
    ...getMarket().sections.map((s) => ({ id: s.id, label: s.label, render: (el) => sectionView(el, s, { onOpen: openDetail }) })),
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
      <span class="strip-label">${esc(label)}</span>
      <span class="strip-price">${formatPrice(t?.price, t?.type)}</span>
      <span class="chg ${c.dir}">${c.text}</span>
    </li>`;
  }).join("");
}

// "Updated 12 min ago" with a dot that is green while the data is fresh
// during US market hours, and grey otherwise.
function renderStatus() {
  const updated = new Date(getMarket().updatedAt);
  const mins = Math.max(0, Math.round((Date.now() - updated) / 60000));
  const ago =
    mins < 1 ? "just now"
    : mins < 60 ? `${mins} min ago`
    : mins < 48 * 60 ? `${Math.round(mins / 60)} hr ago`
    : `on ${updated.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  const live = mins < 120 && isMarketOpen(new Date());
  const exact = updated.toLocaleString("en-US", {
    timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  const status = $("status");
  status.title = `Data as of ${exact} ET`;
  status.innerHTML = `<span>Updated ${ago}</span>
    <span class="dot${live ? " is-live" : ""}" role="img" aria-label="${live ? "Markets open, data current" : "Markets closed or data delayed"}"></span>`;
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
    views.map((v) => `<a class="tab" href="#${v.id}" data-id="${v.id}">${esc(v.label)}</a>`).join("") +
    `<span class="tab-indicator" id="tab-indicator" aria-hidden="true"></span>`;
}

function route(smooth = true) {
  const id = location.hash.slice(1);
  const view = views.find((v) => v.id === id) ?? views[0];

  for (const tab of $("tabs").querySelectorAll(".tab")) {
    if (tab.dataset.id === view.id) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }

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

init();
