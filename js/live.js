// Live crypto prices from Coinbase's public WebSocket feed (no API key).
// It writes each new price into the same ticker objects the page already
// reads, then tells main.js which symbols changed so it can repaint them.
//
// - A coin Coinbase doesn't list (e.g. Monero) is ignored by the feed and
//   simply keeps its hourly data.
// - If the connection drops, it reconnects with growing waits (1s, 2s, 4s…
//   up to 60s). After 3 failed tries in a row it puts the hourly prices back.
// - While the browser tab is hidden, it disconnects; it reconnects on return.

import { getMarket } from "./data.js";

const FEED = "wss://ws-feed.exchange.coinbase.com";
const FALLBACK_AFTER = 3;     // failed tries before showing hourly data again
const MAX_WAIT = 60_000;      // longest wait between reconnect tries
const SILENCE_LIMIT = 90_000; // no message this long → assume the link is dead
const REPAINT_EVERY = 1_000;  // batch updates: at most one repaint a second

let symbols = [];
let hourly = new Map();       // symbol → { price, change, changePct } from market.json
let socket = null;
let failures = 0;
let connected = false;
let retryTimer = null;
let silenceTimer = null;
let repaintTimer = null;
const changed = new Set();
let handlers = {};

// onPrices(Set of symbols): repaint those tickers. onStatus(bool): show/hide "Live".
export function startLive({ onPrices, onStatus }) {
  if (!("WebSocket" in window)) return;
  handlers = { onPrices, onStatus };
  const tickers = getMarket().tickers;
  symbols = Object.keys(tickers).filter((s) => tickers[s].type === "crypto" && tickers[s].price != null);
  if (!symbols.length) return;
  for (const s of symbols) {
    const { price, change, changePct } = tickers[s];
    hourly.set(s, { price, change, changePct });
  }
  document.addEventListener("visibilitychange", () => (document.hidden ? disconnect() : connect()));
  connect();
}

function connect() {
  if (socket || document.hidden) return;
  clearTimeout(retryTimer);
  const ws = new WebSocket(FEED);
  socket = ws;
  ws.onopen = () => {
    ws.send(JSON.stringify({ type: "subscribe", product_ids: symbols, channels: ["ticker"] }));
    resetSilenceTimer();
  };
  ws.onmessage = (e) => {
    if (socket !== ws) return;
    resetSilenceTimer();
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    if (msg.type === "ticker") applyTicker(msg);
    // Other messages ("subscriptions", or an "error" naming a coin Coinbase
    // doesn't list) need no action: the rest of the coins still stream.
  };
  ws.onclose = () => {
    if (socket !== ws) return; // closed on purpose by disconnect()
    socket = null;
    clearTimeout(silenceTimer);
    setConnected(false);
    failures++;
    if (failures >= FALLBACK_AFTER) restoreHourly();
    const wait = Math.min(MAX_WAIT, 1000 * 2 ** (failures - 1));
    retryTimer = setTimeout(connect, wait);
  };
  // An error is always followed by a close, which handles the retry.
}

// Tab hidden: close the link without counting it as a failure.
function disconnect() {
  clearTimeout(retryTimer);
  clearTimeout(silenceTimer);
  if (socket) {
    const ws = socket;
    socket = null;
    ws.close();
  }
  setConnected(false);
}

function resetSilenceTimer() {
  clearTimeout(silenceTimer);
  silenceTimer = setTimeout(() => socket?.close(), SILENCE_LIMIT);
}

// A ticker message: { product_id: "BTC-USD", price: "47763.83", open_24h: "47720.61", … }
// Coinbase's product ids match our symbols, so no mapping is needed.
function applyTicker(msg) {
  const t = getMarket().tickers[msg.product_id];
  const price = Number(msg.price);
  const open = Number(msg.open_24h);
  if (!t || !hourly.has(msg.product_id) || !(price > 0)) return;
  t.price = price;
  if (open > 0) {
    t.change = price - open;
    t.changePct = ((price - open) / open) * 100;
  }
  t.live = true;
  failures = 0;
  setConnected(true);
  queueRepaint(msg.product_id);
}

// The stream failed: show the hourly prices again rather than stale live ones.
function restoreHourly() {
  const tickers = getMarket().tickers;
  for (const [s, saved] of hourly) {
    if (!tickers[s].live) continue;
    Object.assign(tickers[s], saved, { live: false });
    queueRepaint(s);
  }
}

function queueRepaint(symbol) {
  changed.add(symbol);
  repaintTimer ??= setTimeout(() => {
    repaintTimer = null;
    const batch = new Set(changed);
    changed.clear();
    handlers.onPrices(batch);
  }, REPAINT_EVERY);
}

function setConnected(on) {
  if (on === connected) return;
  connected = on;
  handlers.onStatus(on);
}
