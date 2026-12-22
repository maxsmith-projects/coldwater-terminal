// Loads data/market.json once and gives every view the same lookups.

let market = null;
let loading = null; // the request in progress, so the intro and main.js share one download

export function loadMarket() {
  loading ??= fetchMarket().catch((err) => {
    loading = null; // so Retry starts a new request
    throw err;
  });
  return loading;
}

async function fetchMarket() {
  const res = await fetch("data/market.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`Could not load market data (HTTP ${res.status})`);
  market = await res.json();
  return market;
}

export const getMarket = () => market;
export const getTicker = (symbol) => market?.tickers[symbol] ?? null;
export const getSection = (id) => market?.sections.find((s) => s.id === id) ?? null;
