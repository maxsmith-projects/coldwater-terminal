// Renders any ticker section: a header with market breadth, then the card grid.

import { getTicker } from "../data.js";
import { tickerCard } from "../components.js";
import { isRate, formatPct, formatChange, directionOf, esc } from "../format.js";

export function sectionView(el, section, { onOpen } = {}) {
  const tickers = section.tickers.map((symbol) => [symbol, getTicker(symbol)]);
  const hasCrypto = tickers.some(([, t]) => t?.type === "crypto");

  const head = document.createElement("header");
  head.className = "section-head";
  head.innerHTML = `
    <div class="section-title-row">
      <div class="section-title">
        <h1>${esc(section.label)}</h1>
        ${hasCrypto ? `<span class="live-badge live-only" title="Prices stream live from Coinbase. Coins Coinbase doesn't list update hourly.">Live</span>` : ""}
      </div>
      ${breadthSummary(tickers)}
    </div>
    ${breadthBar(tickers)}`;

  const grid = document.createElement("div");
  grid.className = "card-grid";
  tickers.forEach(([symbol, t], i) => grid.append(tickerCard(symbol, t, { index: i, onOpen })));

  el.append(head, grid);
}

// Live crypto prices: refresh the summary line, and the breadth bar only if
// its counts changed (replacing it replays its grow animation).
export function updateSectionHead(el, section) {
  const tickers = section.tickers.map((symbol) => [symbol, getTicker(symbol)]);
  const summary = el.querySelector(".section-summary");
  if (summary) summary.outerHTML = breadthSummary(tickers);
  const bar = el.querySelector(".breadth");
  const { up, flat, down } = counts(tickers);
  if (bar && bar.dataset.counts !== `${up}/${flat}/${down}`) bar.outerHTML = breadthBar(tickers);
}

// Left out of the breadth count and the average: the VIX (expected
// volatility, which usually falls when stocks rise), the dollar index (a
// currency, not a market advancing), and monthly economic data.
const NOT_IN_BREADTH = new Set(["^VIX", "DX-Y.NYB"]);

function counts(tickers) {
  const counted = tickers.filter(([symbol, t]) => !NOT_IN_BREADTH.has(symbol) && t?.frequency !== "monthly");
  const live = counted.map(([, t]) => t).filter((t) => t && t.change != null);
  // Count by the card's own arrow, so "4 rising" matches what the cards show.
  const dirs = live.map((t) => formatChange(t).dir);
  const up = dirs.filter((d) => d === "up").length;
  const down = dirs.filter((d) => d === "down").length;
  return { live, up, down, flat: counted.length - up - down };
}

// "5 advancing, 3 declining. Average move +0.42%."
function breadthSummary(tickers) {
  const { live, up, down } = counts(tickers);
  const mostlyRates = live.filter((t) => isRate(t.type)).length > live.length / 2;
  const [upWord, downWord] = mostlyRates ? ["rising", "falling"] : ["advancing", "declining"];

  // Averaging a percent change only makes sense for prices, not for yields,
  // and only describes the section when most of it is priced assets.
  const priced = live.filter((t) => !isRate(t.type) && t.changePct != null);
  let average = "";
  if (priced.length && priced.length >= live.length / 2) {
    const avg = priced.reduce((sum, t) => sum + t.changePct, 0) / priced.length;
    average = `<span class="section-avg">Average move <span class="chg ${directionOf(avg)}">${formatPct(avg)}</span></span>`;
  }
  return `<p class="section-summary">
    <span><span class="chg ${up ? "up" : "flat"}">${up} ${upWord}</span>, <span class="chg ${down ? "down" : "flat"}">${down} ${downWord}</span></span>
    ${average}
  </p>`;
}

// The section divider doubles as a chart: green / grey / red in proportion
// to how many tickers are up, flat or down.
function breadthBar(tickers) {
  const { up, flat, down } = counts(tickers);
  const seg = (cls, n) => (n ? `<span class="${cls}" style="flex-grow:${n}"></span>` : "");
  return `<div class="breadth" data-counts="${up}/${flat}/${down}" aria-hidden="true">${seg("up", up)}${seg("flat", flat)}${seg("down", down)}</div>`;
}
