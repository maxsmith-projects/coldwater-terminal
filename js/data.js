// Loads data/market.json once and gives every view the same lookups.

let market = null;

export async function loadMarket() {
  const res = await fetch("data/market.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`Could not load market data (HTTP ${res.status})`);
  market = await res.json();
  return market;
}

export const getMarket = () => market;
export const getTicker = (symbol) => market?.tickers[symbol] ?? null;
export const getSection = (id) => market?.sections.find((s) => s.id === id) ?? null;
