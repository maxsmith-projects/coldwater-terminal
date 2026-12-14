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
from datetime import date, datetime, timedelta, timezone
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


def change_fields(last, prev):
    """The move from prev to last, in price units and percent. Dividing by
    abs(prev) keeps the sign right when prev is negative (T10Y2Y can be)."""
    return {
        "change": round_price(last - prev),
        "changePct": round((last - prev) / abs(prev) * 100, 2) if prev else None,
    }


def build_entry(closes):
    """Turn a list of (date, close) pairs into price, change and history."""
    if len(closes) < 2:
        return None
    last, prev = closes[-1][1], closes[-2][1]
    return {
        "price": round_price(last),
        **change_fields(last, prev),
        "history": [[d, round_price(c)] for d, c in closes],
    }


def check_dates(entry, is_crypto, sessions, today):
    """Look for a missing session between the last two closes, and for a last
    close older than it should be. Crypto trades every day; everything else
    is compared with the S&P 500's trading days (`sessions`, sorted).
    Returns (gap, stale)."""
    dates = [date.fromisoformat(d) for d, _ in entry["history"][-2:]]
    prev, last = dates
    if is_crypto:
        return (last - prev).days > 1, last < today - timedelta(days=1)
    gap = any(prev < s < last for s in sessions)
    stale = bool(sessions) and last < sessions[-1]
    return gap, stale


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
    """Get the stats we display (market cap, P/E, 52-week range...), plus
    Yahoo's previous close, used when the daily history skips a session."""
    try:
        info = yf.Ticker(sym).info or {}
    except Exception as exc:
        print(f"  Stats for {sym} failed: {exc}")
        return sym, {}, None, None
    stats = {k: info[k] for k in STAT_FIELDS if info.get(k) is not None}
    return sym, stats, info.get("longName"), info.get("regularMarketPreviousClose")


def fetch_fred(series_id):
    """Download a FRED series (daily, weekly or monthly; no API key needed) and keep 1 year."""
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


def load_previous():
    """The tickers from the last file written, to fall back on when one fails."""
    try:
        return json.loads(OUTPUT_PATH.read_text())["tickers"]
    except (OSError, ValueError, KeyError):
        return {}


def main():
    config = json.loads(CONFIG_PATH.read_text())
    previous = load_previous()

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
        infos = {sym: rest for sym, *rest in pool.map(fetch_info, yahoo_syms)}
    # Without stats the heatmap has no sizes and the detail panels lose their
    # numbers, so say so (Yahoo rate-limits these calls more than prices).
    no_stats = [s for s, (stats, *_) in infos.items() if not stats]
    if no_stats:
        print(f"  No stats for {len(no_stats)}/{len(yahoo_syms)} symbols: {', '.join(no_stats)}")

    print(f"Downloading {len(fred_syms)} series from FRED...")
    for sym in fred_syms:
        prices[sym] = fetch_fred(sym)

    # The S&P 500's dates are the trading sessions other Yahoo tickers should have.
    sessions = [date.fromisoformat(d) for d, _ in (prices.get("^GSPC") or {}).get("history", [])]
    today = datetime.now(timezone.utc).date()
    gaps, stale_syms, reused = [], [], []
    failed = [s for s in meta if not prices.get(s)]  # before any fallback

    tickers = {}
    for sym, t in meta.items():
        entry = prices.get(sym) or {}
        stats, long_name, prev_close = infos.get(sym, ({}, None, None))
        stale = False
        old = previous.get(sym, {})
        if not entry and old.get("price") is not None:
            # Nothing came back this run: keep the last good data, marked stale,
            # rather than blanking the card until the next run.
            entry = {k: old.get(k) for k in ("price", "change", "changePct", "history")}
            stats = stats or old.get("stats", {})
            long_name = long_name or old.get("longName")
            stale = True
            reused.append(sym)
        # Yahoo's history sometimes skips a day (crypto was missing Dec 13), which
        # would make the "daily" change span two sessions. Use Yahoo's own previous
        # close instead, or leave the change blank if it has none.
        elif entry and t.get("source") != "fred":
            gap, stale = check_dates(entry, t["type"] == "crypto", sessions, today)
            if gap:
                gaps.append(sym)
                if prev_close:
                    entry.update(change_fields(entry["price"], prev_close))
                else:
                    entry.update(change=None, changePct=None)
            if stale:
                stale_syms.append(sym)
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
            "stale": stale,
            "stats": stats,
            "history": entry.get("history", []),
        }
        # Always include marketCap (or null); the heatmap sizes tiles by it.
        tickers[sym]["stats"].setdefault("marketCap", None)

    ok = len(tickers) - len(failed)
    print(f"Got prices for {ok}/{len(tickers)} tickers.")
    if failed:
        print(f"  Missing: {', '.join(failed)}")
    if reused:
        print(f"  Kept the last good data (marked stale) for: {', '.join(reused)}")
    if gaps:
        print(f"  History skips a session before the last close (change uses Yahoo's previous close): {', '.join(gaps)}")
    if stale_syms:
        print(f"  Stale (last close older than expected): {', '.join(stale_syms)}")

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
