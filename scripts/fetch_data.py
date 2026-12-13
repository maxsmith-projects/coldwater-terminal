"""Fetch market data and write data/market.json.

Reads config/sections.json, downloads 1 year of daily prices from Yahoo Finance
(via yfinance) plus rates and housing data from FRED, and writes one static JSON file
that the website reads. If most tickers fail, the old file is left untouched.
"""

import csv
import io
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT / "config" / "sections.json"
OUTPUT_PATH = ROOT / "data" / "market.json"

FRED_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={}"
STAT_FIELDS = [
    "marketCap", "beta", "trailingPE", "fiftyTwoWeekHigh", "fiftyTwoWeekLow",
    "dayHigh", "dayLow", "volume", "averageVolume", "totalAssets",
]


def round_price(value):
    """Keep 4 decimals for small prices (e.g. XLM at $0.25), 2 otherwise."""
    return round(float(value), 4 if abs(value) < 10 else 2)


def build_entry(closes):
    """Turn a list of (date, close) pairs into price, change and history."""
    if len(closes) < 2:
        return None
    last, prev = closes[-1][1], closes[-2][1]
    return {
        "price": round_price(last),
        "change": round_price(last - prev),
        "changePct": round((last - prev) / prev * 100, 2) if prev else None,
        "history": [[d, round_price(c)] for d, c in closes],
    }


def closes_from_frame(frame):
    """Extract (YYYY-MM-DD, close) pairs from a yfinance price table."""
    series = frame["Close"].dropna()
    return [(idx.strftime("%Y-%m-%d"), float(val)) for idx, val in series.items()]


def fetch_yahoo_prices(symbols):
    """One bulk download for all symbols, then retry any failures one by one."""
    results = {}
    data = yf.download(symbols, period="1y", interval="1d", group_by="ticker",
                       auto_adjust=False, progress=False, threads=True)
    for sym in symbols:
        try:
            results[sym] = build_entry(closes_from_frame(data[sym]))
        except Exception:
            results[sym] = None

    # yfinance's internal cache sometimes trips when downloading in parallel,
    # so give each failed symbol a second chance on its own.
    for sym in [s for s, v in results.items() if v is None]:
        try:
            single = yf.download(sym, period="1y", interval="1d", auto_adjust=False,
                                 progress=False, multi_level_index=False)
            results[sym] = build_entry(closes_from_frame(single))
        except Exception:
            pass
    return results


def fetch_info(sym):
    """Get the stats we display (market cap, P/E, 52-week range...)."""
    try:
        info = yf.Ticker(sym).info or {}
    except Exception:
        return sym, {}, None
    stats = {k: info[k] for k in STAT_FIELDS if info.get(k) is not None}
    return sym, stats, info.get("longName")


def fetch_fred(series_id):
    """Download a weekly FRED series (no API key needed) and keep 1 year."""
    try:
        with urllib.request.urlopen(FRED_URL.format(series_id), timeout=30) as resp:
            text = resp.read().decode("utf-8")
    except Exception as exc:
        print(f"  FRED {series_id} failed: {exc}")
        return None

    cutoff = (datetime.now(timezone.utc) - timedelta(days=366)).strftime("%Y-%m-%d")
    rows = []
    for row in csv.reader(io.StringIO(text)):
        if len(row) == 2 and row[0] >= cutoff and row[1] not in ("", "."):
            try:
                rows.append((row[0], float(row[1])))
            except ValueError:
                pass  # skips the header row
    entry = build_entry(rows)
    if entry:
        values = [v for _, v in rows]
        entry["stats"] = {"fiftyTwoWeekHigh": max(values), "fiftyTwoWeekLow": min(values)}
    return entry


def main():
    config = json.loads(CONFIG_PATH.read_text())

    # Collect each ticker once (NVDA appears in two sections).
    meta = {}
    for section in config["sections"]:
        for t in section["tickers"]:
            meta[t["symbol"]] = t
    # FRED series are marked "source": "fred" in the config; everything else is Yahoo.
    fred_syms = [s for s, t in meta.items() if t.get("source") == "fred"]
    yahoo_syms = [s for s in meta if s not in fred_syms]

    print(f"Downloading prices for {len(yahoo_syms)} Yahoo symbols...")
    prices = fetch_yahoo_prices(yahoo_syms)

    print("Downloading stats (2 at a time to stay under Yahoo's rate limit)...")
    with ThreadPoolExecutor(max_workers=2) as pool:
        infos = {sym: (stats, long_name) for sym, stats, long_name in pool.map(fetch_info, yahoo_syms)}

    print(f"Downloading {len(fred_syms)} series from FRED...")
    for sym in fred_syms:
        prices[sym] = fetch_fred(sym)

    tickers = {}
    for sym, t in meta.items():
        entry = prices.get(sym) or {}
        stats, long_name = infos.get(sym, ({}, None))
        stats = {**entry.get("stats", {}), **stats}
        # Yahoo sometimes reports a 52-week low of 0 (seen on ^TNX). If a value
        # is missing or not positive, use the year of closes we already have.
        closes = [c for _, c in entry.get("history", [])]
        if closes:
            if not (stats.get("fiftyTwoWeekLow") or 0) > 0:
                stats["fiftyTwoWeekLow"] = min(closes)
            if not (stats.get("fiftyTwoWeekHigh") or 0) > 0:
                stats["fiftyTwoWeekHigh"] = max(closes)
        tickers[sym] = {
            "name": t["name"],
            "longName": long_name or t["name"],
            "type": t["type"],
            "source": t.get("source", "yahoo"),
            "frequency": t.get("frequency", "daily"),
            "price": entry.get("price"),
            "change": entry.get("change"),
            "changePct": entry.get("changePct"),
            "stats": stats,
            "history": entry.get("history", []),
        }
        # Always include marketCap (or null) so a future heatmap can rely on it.
        tickers[sym]["stats"].setdefault("marketCap", None)

    failed = [s for s, t in tickers.items() if t["price"] is None]
    ok = len(tickers) - len(failed)
    print(f"Got prices for {ok}/{len(tickers)} tickers.")
    if failed:
        print(f"  Missing: {', '.join(failed)}")

    # Safety rule: if most tickers failed, keep the last good file.
    if ok < len(tickers) / 2:
        print("Too many failures; NOT overwriting data/market.json.")
        sys.exit(1)

    output = {
        "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sections": [
            {"id": s["id"], "label": s["label"], "tickers": [t["symbol"] for t in s["tickers"]]}
            for s in config["sections"]
        ],
        "tickers": tickers,
    }
    OUTPUT_PATH.parent.mkdir(exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(output, separators=(",", ":")))
    print(f"Wrote {OUTPUT_PATH.relative_to(ROOT)} ({OUTPUT_PATH.stat().st_size // 1024} KB).")


if __name__ == "__main__":
    main()
