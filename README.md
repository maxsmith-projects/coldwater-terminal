# Coldwater Terminal

A live market dashboard with a real estate focus: REITs, mortgage rates, Treasuries, homebuilders, commodities, crypto and more, plus a deal calculator that underwrites a property against today's rates. It updates itself every hour during market hours and runs entirely on free services.

**Live site: [maxsmith-projects.github.io/coldwater-terminal](https://maxsmith-projects.github.io/coldwater-terminal/)**

![The Real Estate tab: REIT, ETF and mortgage-rate cards with prices, daily changes and 30-day sparklines](docs/screenshot-dashboard.png)

## What it does

- **15 market sections, 86 tickers.** Overall Market (S&P 500, Dow, Nasdaq, Russell 2000, VIX, US Dollar Index), Real Estate (REITs, 30/15-year mortgage rates, housing starts and building permits), Rates & Credit (fed funds through the 30-year Treasury, the 2s10s curve spread, investment-grade and high-yield bond ETFs), Commodities, Energy, Crypto, Mega Caps, Construction & Homebuilders, Banks, Global Funds, Consumer, Defense, Semiconductors, Transports and Healthcare.
- **A card for every ticker:** price, daily change and a 30-day sparkline. Each section opens with a market-breadth bar showing how many tickers are up or down.
- **A market heatmap:** every stock, fund and coin as a tile, grouped by section, sized by market cap (fund assets for ETFs) and colored by today's move.
- **A Treasury yield curve** on the Rates & Credit tab, with last month's curve for comparison, and **top movers** (the day's 3 biggest gainers and losers) on Overall Market.
- **A detail panel for every card:** a 1-month, 6-month or 1-year chart, plus the key stats for that type of asset (market cap, P/E, beta, fund size, day and 52-week range). Every stat has a one-line, plain-English explanation.
- **A Deal Calculator** that underwrites one property: NOI, cap rate, mortgage payment, loan constant, cash flow and cash-on-cash return. It compares the cap rate with the **live 10-year Treasury yield** and pre-fills the loan rate with the **live 30-year mortgage rate**. It also flags negative leverage, which happens when the debt costs more per year than the property yields, so borrowing lowers the cash return.
- **A 12-second 3D opening intro**, drawn live from real market data with Three.js: a storm over Lower Manhattan, a dive down Wall Street, and a whale made of 86 price histories that turns into the site's name. Older devices and slow connections get a 6.5-second Canvas 2D version instead. It plays each time the page is opened or refreshed, but not on the back or forward button; "Skip ›" or any click, tap or key skips it, and it respects the "reduce motion" setting. "Replay intro" in the footer plays it again. A "Sound" button (off by default) adds thunder, rain, a splash and a whale call, all generated in the browser with the Web Audio API, so there are no audio files.

![The Heatmap tab: one treemap per section, tiles sized by market cap and colored green or red by today's move](docs/screenshot-heatmap.png)

![Top movers on the Overall Market tab: the day's 3 biggest gainers and 3 biggest losers across all tickers](docs/screenshot-top-movers.png)

![The Treasury yield curve on the Rates & Credit tab: today's curve from 3 months to 30 years, with the curve from 1 month ago dashed](docs/screenshot-yield-curve.png)

![The detail panel for VNQ: a 6-month price chart, fund assets, volume, and day and 52-week ranges](docs/screenshot-detail.png)

![The Deal Calculator: inputs on the left; on the right, a cap rate spread of +124 bp over the 10-year Treasury, a rate ladder, and tiles for NOI, cap rate, payment, loan constant, cash flow and cash-on-cash return](docs/screenshot-deal-calc.png)

## How it works

```mermaid
flowchart LR
    A["GitHub Actions<br/>(hourly on weekdays,<br/>daily on weekends)"] --> B["fetch_data.py"]
    B -->|prices + stats| C["Yahoo Finance<br/>(via yfinance)"]
    B -->|rates + housing data| D["FRED<br/>(St. Louis Fed)"]
    B --> E["data/market.json<br/>committed to the repo"]
    E --> F["GitHub Pages<br/>static website"]
    F --> G["Visitor's browser"]
```

1. A scheduled **GitHub Actions** job runs a Python script every hour while US markets are open (and once a day on weekends, for crypto).
2. The script reads one config file listing every section and ticker, downloads a year of prices and the key stats, and writes them to a single JSON file.
3. If the new file changed, the job commits it, and **GitHub Pages** republishes the site automatically.
4. The website is plain HTML, CSS and JavaScript. It loads that one JSON file and draws everything in the browser.
5. **Crypto streams live.** The browser also connects to Coinbase's free public WebSocket feed (no API key) and updates crypto prices and 24-hour changes in real time on the Crypto tab, the market strip and the detail panel, with a green live dot on the Crypto tab and next to Bitcoin, and a "Live" pill by the Crypto title, all shown only while the stream is connected. It reconnects by itself if the link drops, pauses while the browser tab is hidden, and goes back to the hourly prices if the stream keeps failing. Monero isn't listed on Coinbase, so it stays on hourly data.

## Key decisions

| Decision | Why |
|---|---|
| A static site, not a server | Free to host, fast to load, nothing to maintain or keep patched. |
| Fetch data on a schedule, not from the browser | Browsers block direct calls to these data sources, and any API keys would be exposed. |
| Except crypto, which streams from Coinbase | Coinbase's public WebSocket feed allows browser connections and needs no key, so crypto (which trades around the clock) can be live at no cost. The hourly data stays as the fallback. |
| Keep the last good data if a fetch fails | If Yahoo is down, the script exits without overwriting the file, so the site keeps working. |
| One config file drives everything | Adding a ticker is a one-line change that both the script and the website pick up. |
| One reusable card, panel and chart | The same components serve all 15 sections, so they stay consistent and new views are cheap to add. |
| Free data sources only | No paid API keys and no recurring cost. |

## How the project was run

- **Scoped before building.** A written spec defined the sections, layout, data pipeline, calculator formulas and a "definition of done" checklist, with a step-by-step build plan. Each step ended with a commit, so any step can be rolled back.
- **The riskiest part was tested first.** Before any front-end work, the data pipeline was run on GitHub's servers to confirm Yahoo doesn't block them. Fallback plans were written down in case it did.
- **Data was checked, not assumed.** The checks caught several real problems:
  - The lumber futures symbol was no longer valid on Yahoo, so it was replaced with the current contract.
  - Equity Residential (EQR) had no data after August 2026, so a comparable apartment REIT replaced it.
  - Yahoo reported a 52-week low of 0% for the 10-year Treasury, so the script now falls back to its own price history.
- **Issues were fixed at the root.** Two manually triggered runs collided while pushing data. The workflow now queues runs and catches up with the latest commits before pushing. The calculator's leverage check was corrected to use the loan constant (interest plus principal) rather than the interest rate alone.
- **Every view was verified** at phone, tablet and laptop widths, including the loading state, the error state and a ticker with missing data. The calculator was checked against a worked example: $1.5M price, $12,000/month rent and a 6% rate give NOI of $91,800, a 6.12% cap rate and a $6,744.94 monthly payment.

## Tech stack

- **Front end:** plain HTML, CSS and JavaScript modules, with no framework and no build step. [Chart.js](https://www.chartjs.org/) draws the detail charts; the sparklines are hand-drawn SVG.
- **Data:** Python 3 with [yfinance](https://github.com/ranaroussi/yfinance) for market data, and [FRED](https://fred.stlouisfed.org/) for mortgage rates, the fed funds rate, the 2-year Treasury, the 2s10s spread, and housing starts and permits.
- **Automation and hosting:** GitHub Actions and GitHub Pages.

## Run it locally

You need Python 3.

```bash
# 1. Install the one dependency in a virtual environment
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 2. (Optional) refresh the data; takes about 30 seconds
.venv/bin/python scripts/fetch_data.py

# 3. Start a local web server, then open http://localhost:8000
python3 -m http.server 8000
```

Opening `index.html` directly from the file system won't work: the browser blocks a page opened that way from loading the data file.

## Project layout

```
index.html, styles.css    page skeleton and dark theme
js/                       main.js (tabs and routing), cards, detail panel, chart, formatting,
                          live.js (live crypto prices from Coinbase), intro.js (opening intro)
js/intro3d/               the 3D opening intro, one file per scene
js/views/                 the section view (used by all 15 sections), heatmap, yield curve,
                          top movers and the Deal Calculator
config/sections.json      every section and ticker: the one place to add or remove one
scripts/fetch_data.py     downloads the data and writes data/market.json
.github/workflows/        the hourly refresh job
SPEC.md                   the full project spec and build plan
```

## Data and disclaimer

Market data comes from Yahoo Finance (via the unofficial yfinance library) and from FRED, the St. Louis Fed's data service (mortgage rates, Treasury yields, the fed funds rate, and housing starts and permits). Live crypto prices come from Coinbase's public feed. Other prices are delayed and may be incomplete. This is a portfolio project, not investment advice.

---

Built by **Maxwell Smith**. [LinkedIn](https://www.linkedin.com/in/maxwelldsmith04)
