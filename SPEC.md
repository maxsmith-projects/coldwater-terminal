# Coldwater Terminal — Spec

## 1. Summary

A sleek, dark, multi-asset market dashboard, published as a free public website. It shows stocks, indices, rates, commodities, crypto and real estate across 15 tabbed sections. Each ticker appears as a card with its price, daily change and a small sparkline. Clicking a card opens a detail panel with key stats and a 1M/6M/1Y price chart. A Deal Calculator tab compares a property's cap rate against the live 10-year Treasury yield.

A small Python script fetches the data, and GitHub Actions runs it automatically every hour during market hours. The data comes only from free sources and needs no paid API keys.

**Purpose:** a resume project for real estate (development/acquisitions) and project management recruiting. It shows that one person can scope, build, ship and explain a complete project: data pipeline, front end, automation and hosting.

**Constraints**
- Built by a beginner in **one session of about 6 hours**. A polished, working app is better than a large unfinished one.
- The simplest possible stack: no frameworks, no build step, no database, no paid services.
- The owner must be able to explain every part of it in an interview (see §11).

---

## 2. Architecture

```
 ┌──────────────── GitHub (free) ────────────────────────────────┐
 │                                                               │
 │  GitHub Actions (cron, hourly on weekdays)                    │
 │     └─ runs scripts/fetch_data.py                             │
 │           ├─ Yahoo Finance (via yfinance) → prices + stats    │
 │           └─ FRED CSV (no key)            → rates + housing   │
 │     └─ writes data/market.json, commits it to the repo        │
 │                                                               │
 │  GitHub Pages  ── serves index.html + styles.css + js/        │
 │                   + data/market.json                          │
 └───────────────────────────────────────────────────────────────┘
                              │
                     Visitor's browser
              js/ loads data/market.json and renders it
```

**Why it is built this way:** FRED and Yahoo can't be called directly from a web page; the browser blocks the requests, and any API keys would be exposed. Fetching the data on a schedule and saving it as a static file keeps the site fast and free. The site also keeps working if a data source goes down, because the last good file stays in place.

### Tech choices
| Piece | Choice | Why |
|---|---|---|
| Front end | Plain HTML, CSS and JavaScript | No build tools; easy to explain |
| Detail chart | Chart.js, loaded from a CDN `<script>` tag | One dependency, no install |
| Sparklines | Hand-drawn inline SVG (~20 lines of JS) | Lightweight; there are about 85 of them across the tabs |
| Font | Inter (Google Fonts), with tabular numbers | Polished look; numbers line up in columns |
| Data script | Python 3 + `yfinance` (pandas comes with it) | Free, covers every ticker symbol used here |
| Rates & housing data | FRED `fredgraph.csv` download (no key needed) | Official series: weekly mortgage rates (Freddie Mac), daily fed funds, 2-yr Treasury and 2s10s spread, monthly housing starts and permits |
| Automation | GitHub Actions | Free scheduled runs |
| Hosting | GitHub Pages | Free; lives in the same repo |

---

## 3. File structure

```
coldwater-terminal/
├── index.html                 # page skeleton: header, market strip, tab bar, panels
├── styles.css                 # dark theme, card grid, detail panel, responsive rules
├── js/                        # plain ES modules (<script type="module">), no build step
│   ├── main.js                # loads data, builds tab bar from the view registry, routing
│   ├── intro.js               # the opening intro: picks 3D or 2D, and draws the 2D one (§13)
│   ├── intro3d/               # the 12-second 3D intro, Three.js (§13)
│   ├── live.js                # live crypto prices over Coinbase's public WebSocket (§13)
│   ├── data.js                # fetches market.json; helpers: getTicker(), getSection()
│   ├── format.js              # price/%/bp/big-number formatting by type
│   ├── components.js          # tickerCard(), sparkline(), statGrid()
│   ├── chart.js               # lineChart(el, series[]): wraps Chart.js, takes 1+ series
│   ├── detail.js              # detail panel
│   └── views/
│       ├── sectionView.js     # renders any ticker section (used by all 15 tabs)
│       └── dealCalcView.js    # Deal Calculator tab
├── config/
│   └── sections.json          # SINGLE source of truth: sections, tickers, display names, types
├── scripts/
│   └── fetch_data.py          # reads sections.json → fetches → writes data/market.json
├── data/
│   └── market.json            # generated; committed by the Action
├── requirements.txt           # yfinance
├── .gitignore                 # .env.local, .venv/, __pycache__/, .DS_Store
├── .env.local                 # ONLY if a key is ever needed (§5.1); never committed
├── .github/workflows/
│   └── refresh.yml            # schedule + run script + commit
├── README.md                  # screenshot, live link, how it works, how to run
└── SPEC.md
```

`config/sections.json` drives both the Python script and the website. To add or remove a ticker, you edit one line there.

**View registry (makes Phase 2 easy to add):** `main.js` builds the tab bar from one list:
```js
const views = [
  ...sections.map(s => ({ id: s.id, label: s.label, render: el => sectionView(el, s) })),
  { id: "deal-calc", label: "Deal Calc", render: dealCalcView },
];
```
A new tab is one new file in `js/views/` plus one line in this list. Nothing else changes. See §13.

---

## 4. Sections and tickers

Every ticker has a `type`, which controls how it is formatted and which stats it shows (see §6).

| # | Section (tab label) | Tickers | Type(s) |
|---|---|---|---|
| 1 | Overall Market | ^GSPC (S&P 500), ^DJI (Dow), ^IXIC (Nasdaq), ^RUT (Russell 2000), ^VIX (VIX), DX-Y.NYB (US Dollar Index, shown as DXY) | index |
| 2 | Real Estate | VNQ, RKT, PLD (industrial), O (retail), AMT (towers), MAA (residential; replaced EQR, which has no data after Aug 2026) + 30-yr & 15-yr mortgage rates (FRED, weekly) + housing starts `HOUST` & building permits `PERMIT` (FRED, monthly) | etf / stock / mortgage / housing |
| 3 | Rates & Credit | `EFFR` (effective fed funds, FRED), ^IRX (13-wk), `DGS2` (2-yr, FRED), ^FVX (5-yr), ^TNX (10-yr), ^TYX (30-yr), `T10Y2Y` (2s10s spread, FRED), LQD (IG corporate bonds), HYG (high yield bonds) | yield / spread / etf |
| 4 | Commodities | GLD, SLV, CL=F (crude), HG=F (copper), NG=F (nat gas), LBR=F (lumber), LIT (lithium ETF) | etf / future |
| 5 | Energy | XLE (energy ETF), XOM, CVX | etf / stock |
| 6 | Crypto | BTC-USD, ETH-USD, XRP-USD, QNT-USD, XMR-USD, ADA-USD, XLM-USD | crypto |
| 7 | Mega Caps | AAPL, MSFT, GOOGL, AMZN, META, TSLA, NVDA | stock |
| 8 | Construction & Homebuilders | ITB (home construction ETF), DHI, LEN, PHM, SDHC, CAT, VMC | etf / stock |
| 9 | Banks | JPM, BAC, GS, WFC, MS | stock |
| 10 | Global Funds | VXUS, EFA, EEM, FXI | etf |
| 11 | Consumer | WMT, COST, KO, PG, NKE | stock |
| 12 | Defense | LMT, NOC, RTX, GD | stock |
| 13 | Semiconductors | NVDA, AMD, TSM, AVGO, SMH | stock / etf |
| 14 | Transports | IYT, UNP, FDX, UPS | etf / stock |
| 15 | Healthcare | XLV, UNH, LLY, JNJ | etf / stock |
| — | Deal Calc | (calculator; see §7) | — |

Notes:
- A ticker that appears in more than one section (NVDA) is fetched once and shown in both.
- Crypto uses Yahoo's `-USD` symbols.
- FRED series are marked `"source": "fred"` and `"frequency"` (daily / weekly / monthly) in the config. Weekly and monthly cards carry a tag, and their change reads "vs last week" or "Oct vs Sep" (monthly data is released with a lag).
- Types added after the first build: `spread` (a yield difference, shown in bp, e.g. 2s10s `+14 bp`) and `housing` (thousands of units at a seasonally adjusted annual rate, shown as `1,309K`).
- Left out of a section's breadth bar and average: ^VIX and the dollar index (not market direction) and monthly economic data. The average move is shown only when most of a section is priced assets.
- **Check during build step 1:** `LBS=F` (lumber) may be stale on Yahoo, because CME replaced that contract. If it returns no recent data, swap in `LBR=F`, or the `WOOD` ETF as a fallback. Also confirm that `QNT-USD` and `XMR-USD` return data, and drop or replace any symbol that doesn't.
- **Check during build step 1:** how Yahoo quotes `^TNX`, `^FVX`, `^TYX` and `^IRX` (yield as a percent, e.g. 4.21, or ×10). Convert them so they always display as a percent.

**Market strip** (always visible above the tabs): S&P 500, Nasdaq, 10-yr yield, Bitcoin, Gold (GLD), 30-yr mortgage.

---

## 5. Data pipeline

### `scripts/fetch_data.py`
1. Read `config/sections.json` and collect the unique symbols (86: 79 from Yahoo, 7 from FRED, marked `"source": "fred"`).
2. **Price history:** a single `yf.download(symbols, period="1y", interval="1d")` call. From each ticker's daily closes, compute:
   - `price` = latest close (or latest intraday price during market hours)
   - `change` and `changePct` vs the previous close (`changePct` divides by the absolute previous value, so a negative spread keeps the right sign)
   - `history` = 1 year of `[date, close]` pairs (feeds the sparkline and the detail chart)
   - **Gaps and stale data:** Yahoo's history sometimes skips a day (all crypto was missing Dec 13, 2026). The script checks the last two dates against the expected sessions: every day for crypto, the S&P 500's trading days for everything else. If a session is missing in between, `change` and `changePct` use Yahoo's `regularMarketPreviousClose` instead, or are left `null` if Yahoo has none. A ticker whose last close is older than expected gets `"stale": true`, and its card shows an "As of <date>" tag. FRED series aren't checked, because they normally lag by a day or more.
3. **Stats:** `yf.Ticker(sym).info` for each Yahoo symbol, 2 at a time (a low thread count avoids Yahoo's rate limit). Keep only these fields if present: `marketCap`, `beta`, `trailingPE`, `fiftyTwoWeekHigh`, `fiftyTwoWeekLow`, `dayHigh`, `dayLow`, `volume`, `averageVolume`, `totalAssets` (ETFs), `longName`. Each failure is logged with its reason, followed by a count of symbols with no stats; without them the heatmap shows a message instead of tiles.
4. **FRED series:** for each of the 7 FRED symbols (weekly `MORTGAGE30US`, `MORTGAGE15US`; daily `EFFR`, `DGS2`, `T10Y2Y`; monthly `HOUST`, `PERMIT`), download `https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID>`. Keep 1 year of values, the latest value, the change vs the prior observation (week, day or month), and the 52-week high and low.
5. Write `data/market.json` (shape below). It never crashes on one bad ticker: a ticker that fails keeps its entry from the previous file, marked `"stale": true`; with no previous entry, its values are `null`.
6. **Safety rule:** if most tickers fail in this run (e.g. Yahoo is down), exit **without** overwriting the existing file, so the site keeps the last good data. Tickers kept from the previous file count as failures here.

### 5.1 API keys and secrets
- Neither data source needs a key today: yfinance has none, and FRED's `fredgraph.csv` download is public.
- **If FRED ever requires a key** (or we switch to the official FRED API), it is handled like this:
  - **Locally:** `FRED_API_KEY=...` goes in `.env.local` in the project root. `.gitignore` lists that file, so it is never committed. The script reads it with a few lines of plain Python (no extra library).
  - **On GitHub:** the key is stored as a repository secret named `FRED_API_KEY` (Settings → Secrets and variables → Actions). The workflow passes it in with `env: FRED_API_KEY: ${{ secrets.FRED_API_KEY }}`.
  - The code only ever reads `os.environ["FRED_API_KEY"]`. **A key never appears in code, config, logs or any committed file.**
  - Before every commit, check `git status` and confirm that `.env.local` is not listed.

### `data/market.json` shape
```json
{
  "updatedAt": "2026-12-14T15:30:00Z",
  "sections": [ { "id": "real-estate", "label": "Real Estate", "tickers": ["VNQ", "RKT", "..."] } ],
  "tickers": {
    "VNQ": {
      "name": "Vanguard Real Estate ETF", "type": "etf",
      "price": 88.12, "change": 0.52, "changePct": 0.59, "stale": false,
      "stats": { "fiftyTwoWeekHigh": 95.1, "fiftyTwoWeekLow": 78.3, "dayHigh": 88.4, "dayLow": 87.6, "volume": 3100000, "totalAssets": 6.4e10 },
      "history": [["2025-12-15", 84.10], ["...", 0]]
    }
  }
}
```
Expected size: about 200–300 KB, which is fine for one load.

### `.github/workflows/refresh.yml`
- **Schedule (UTC cron):** hourly from 13:17 to 21:17 on weekdays (`17 13-21 * * 1-5`), which covers US market hours plus one run after the close. It also runs once a day on weekends (`17 16 * * 0,6`) so crypto stays fresh. It can be started by hand too (`workflow_dispatch`), which is useful for demos.
- Daylight saving time shifts this window by an hour. That's acceptable, and the spec doesn't try to correct for it.
- GitHub may start scheduled runs a few minutes late. That's acceptable too.
- Steps: check out the repo → set up Python → `pip install -r requirements.txt` → run the script → commit `data/market.json` only if it changed → push. GitHub Pages then redeploys on its own.

---

## 6. Front end

### Layout (desktop)
```
┌──────────────────────────────────────────────────────────────┐
│ ◆ Coldwater Terminal                   Updated 12 min ago ●  │  header
├──────────────────────────────────────────────────────────────┤
│ S&P 6,012 +0.4% │ NDQ +0.7% │ 10Y 4.21% +3bp │ BTC −1.2% │ … │  market strip
├──────────────────────────────────────────────────────────────┤
│ Market  Real Estate  Rates  Commodities  Crypto  …  Deal Calc│  tab bar
├──────────────────────────────────────────────────────────────┤
│ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌──────────┐ │
│ │ VNQ         │ │ PLD         │ │ O           │ │ AMT      │ │  card grid
│ │ Vanguard RE │ │ Prologis    │ │ Realty Inc. │ │ Amer Twr │ │  (auto-fill,
│ │ 88.12       │ │ 121.40      │ │ 57.02       │ │ 204.11   │ │   min ~220px)
│ │ +0.59% ▲    │ │ −0.31% ▼    │ │ +0.10% ▲    │ │ +1.20% ▲ │ │
│ │ ~~~~/\~~/   │ │ \_/~~~\_    │ │ ~~~~~~/     │ │ /\/\/~~  │ │
│ └─────────────┘ └─────────────┘ └─────────────┘ └──────────┘ │
├──────────────────────────────────────────────────────────────┤
│ Built by [your name] · LinkedIn · GitHub                     │
│ Data: Yahoo Finance (via yfinance), FRED. Delayed. Not       │
│ investment advice.                                           │
└──────────────────────────────────────────────────────────────┘
```

### Ticker card (one reusable component for every section)
- Plain name as the title (bold, e.g. "S&P 500"), the symbol smaller and muted underneath, then price, daily change with ▲/▼, and a 30-day sparkline.
- The change text is green or red by the **daily** move. The sparkline is green or red by its own **30-day** direction (last price vs the dashed starting line), so its color always matches its shape. The ▲/▼ arrow carries the daily direction too, so the card doesn't rely on color alone.
- Where an ETF stands in for a commodity, its label says so (e.g. "Gold (GLD)" in the market strip, "Gold ETF" on the card).
- On hover, the card lifts slightly and its border brightens. The whole card is clickable and reachable by keyboard (Enter opens it).
- Price formatting by type:
  - **yield / mortgage:** `4.21%`; change shown in basis points (`+3 bp`)
  - **crypto:** sub-$1 coins show 4 decimals; larger coins show 2 decimals with thousands separators
  - **index:** no `$`, 2 decimals
  - **stock / etf / future:** `$` and 2 decimals
- Mortgage cards say "weekly" and show the change vs the prior week.
- **Newer than the stock close:** a card whose last price is dated after the S&P 500's last trading date (futures and the dollar index trade Sunday evening) shows an "As of Sun" tag (the weekday of its price), so it doesn't contradict the header's "prices as of Fri close". Crypto is left out: it trades every day and has its own live/hourly markers.

### Detail panel (opens when a card is clicked)
- **Desktop:** slides in from the right (about 420px wide) with a dimmed backdrop. **Mobile:** full-screen. It closes with ✕, Esc or a click on the backdrop.
- **Header:** symbol, full name, large price, change.
- **Chart:** Chart.js line chart with **1M / 6M / 1Y** toggle buttons. The line is green or red depending on whether the price is up over the selected range, with a soft gradient fill underneath and a hover tooltip showing date and price.
- **Stats grid:** shows only the stats that exist for that ticker. **A stat with no value is hidden, never shown as "N/A".**

| Stat | stock | etf | index | future | crypto | yield/mortgage |
|---|---|---|---|---|---|---|
| Market cap | ✓ | | | | ✓ | |
| Fund assets (AUM) | | ✓ | | | | |
| Beta | ✓ | | | | | |
| P/E (trailing) | ✓ | | | | | |
| Day high / low | ✓ | ✓ | ✓ | ✓ | ✓ | |
| 52-week high / low | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Volume / avg volume | ✓ | ✓ | | ✓ | ✓ | |

- Each stat label has a small ⓘ that shows a one-line plain-English explanation on hover or tap (e.g. *Beta: how much the stock tends to move relative to the S&P 500; 1.0 = same as the market*).
- Big numbers are abbreviated: `$2.95T`, `$64.1B`, `3.1M`.

### Header status
- "Updated X min ago" comes from `updatedAt`. The dot next to it is green if the data is less than 2 hours old during market hours and grey otherwise; hovering it shows the exact time in ET.
- **Step 5:** when markets are closed, the header says so, e.g. "Markets closed · prices as of Fri close", instead of only the update time.

### Visual style (dark)
- **Background** `#0B0E14`, **cards** `#131824` with a 1px `#1F2633` border, rounded corners (12px).
- **Text:** primary `#E6E9EF`, muted `#8A93A6`.
- **Up** `#22C55E`, **down** `#EF4444`, **accent** (active tab, focus rings, buttons) a single cool blue `#4F8CFF`.
- **Inter font** with `font-variant-numeric: tabular-nums` for every number.
- Small animations only: card hover, panel slide-in (200ms), and an underline that slides to the active tab. The one exception is the opening intro (§13).
- The design should read as a finished product, not a template: consistent spacing (an 8px grid), no default browser styles left over, and a custom favicon.

### Responsive behavior
- **≥1024px:** 4–5 cards per row.
- **640–1023px:** 2–3 per row.
- **<640px:** 1–2 per row; the market strip and tab bar scroll sideways; the detail panel goes full-screen; the calculator stacks into one column.

### Tabs
- Tabs switch content in the page without reloading. The selected tab is saved in the URL hash (`#real-estate`), so a specific tab can be linked and survives a refresh. **Overall Market** is the default tab.

### Loading and error states
- While `market.json` loads: grey skeleton cards that shimmer.
- If the file fails to load: a friendly message with a Retry button.
- If a single ticker has no data: its card shows "—" and is greyed out but still appears.

---

## 7. Deal Calculator tab

A simple one-property underwriting tool. Its numbers update as you type, and two of its inputs are filled in from the live data.

**Inputs** (pre-filled with example values so the outputs show immediately):
| Input | Default |
|---|---|
| Purchase price | $1,500,000 |
| Monthly gross rent (total) | $12,000 |
| Vacancy % | 5% |
| Annual operating expenses | $45,000 |
| Down payment % | 25% |
| Loan rate | **Editable input.** Pre-filled with the live 30-yr mortgage rate |
| Loan term | 30 years |

**Loan rate field:**
- The field is labeled **"Loan rate"**, with a small tag reading **"Default: live 30-yr mortgage (6.12%)"** below it.
- Helper text: *"Commercial loans are priced differently. Enter your quoted rate."*
- Once the user types their own rate, the tag changes to "Custom rate", and a small **"Reset to live rate"** link appears.
- All calculations use whatever value is in the field.

**Outputs** (shown as large stat tiles):
| Output | Formula |
|---|---|
| NOI | `rent × 12 × (1 − vacancy) − opex` |
| Cap rate | `NOI ÷ price` |
| Monthly mortgage payment | standard amortization: `P × r ÷ (1 − (1 + r)^−n)`, where `r` = rate ÷ 12 and `n` = years × 12 |
| Loan constant | `12 × payment ÷ loan amount` (yearly debt cost, interest + principal, per dollar borrowed) |
| Annual cash flow | `NOI − 12 × payment` |
| Cash-on-cash return | `annual cash flow ÷ down payment` |
| **Cap rate spread vs 10-yr Treasury** | `cap rate − live ^TNX yield`, shown in bp |

- **Negative leverage:** when the loan constant is above the cap rate, a warning explains that borrowing lowers the cash return (cash-on-cash vs the all-cash cap rate). It compares against the loan constant, not the interest rate, because payments include principal.
- **Spread tile color:** green if the spread is above +200 bp, amber from 0 to 200 bp, red if negative. A one-line note explains the meaning: *"The extra return this property earns over a risk-free Treasury."*
- A line under the inputs shows which rates were used: *"Loan rate 6.12% (default: 30-yr mortgage, FRED week of Dec 11) · 10-yr Treasury 4.21%."* When the user enters their own rate, the first part reads "Loan rate 7.25% (custom)".
- Inputs are checked: no negative numbers, and percentages must be 0–100. Bad input shows a gentle inline message, never `NaN`.

---

## 8. Out of scope (stays out for the 6-hour budget)

User accounts or watchlists · real-time prices for stocks, funds and rates (crypto was added later, §13) · news feeds · search for arbitrary tickers · light theme · historical deal comparisons · a backend server or database · tests beyond manual checks · custom domain.

---

## 9. Build plan (about 6 hours, with a git commit after each step)

| Step | Time | Work | Done when |
|---|---|---|---|
| 0 | 30m | **Setup:** check for Python 3 (`python3 --version`), create a GitHub account, `git init`, add `.gitignore`, create a Python virtual environment (`venv`), `pip install yfinance` | `python3 -c "import yfinance"` runs without error |
| 1 | 50m | Write `config/sections.json` + `fetch_data.py`; run it locally; fix any symbols that return no data (lumber, QNT, XMR) and normalize the yield symbols | `data/market.json` exists with all tickers and believable numbers |
| **1b** | 25m | **Test the pipeline on GitHub before any front-end work.** Push the repo, add `refresh.yml` (manual trigger + schedule), run it once by hand from the Actions tab, then read the log and the committed `market.json` | The Actions run passes **and** its `market.json` has data for nearly all tickers (not just a passing run with mostly `null`s) |
| 2 | 70m | `index.html` + `styles.css` + `js/` modules: view registry, header, market strip, tabs, card grid, sparklines, number formatting | All 14 tabs render real data locally |
| 3 | 55m | Detail panel: stats grid by type, ⓘ explanations, `lineChart()` with 1M/6M/1Y | Clicking any card shows the correct stats and chart |
| 4 | 45m | Deal Calculator tab, including the editable loan rate | Outputs match a hand-checked example (§10) |
| 5 | 25m | Responsive pass, loading/error states, favicon, footer, "Markets closed" header status (§6) | Looks right at phone width in the browser's dev tools |
| 6 | 20m | Turn on GitHub Pages and confirm that scheduled runs update the live site | The live URL loads and shows a recent "Updated" time |
| 7 | 30m | README with screenshot, live link and "how it works"; final polish | README renders on GitHub |

**If step 1b shows Yahoo blocking GitHub's servers** (errors such as 429 "Too Many Requests", or most tickers coming back empty), stop and pick a fallback together before building the front end:
- **a.** Add retries with short waits and fewer threads, then test again.
- **b.** Keep the Action for FRED only, and refresh the Yahoo data by running the script on your Mac and committing the result. The README then says the market data is refreshed manually.
- **c.** Switch the affected tickers to a different free source.

**Note on step 1b:** the repo has to be **public** for free GitHub Pages, so the code is visible from the first push. That's fine, because no secrets are in it (§5.1).

**Setup notes for a beginner:**
- macOS may already have `python3`. If it prompts to install the "Command Line Tools", accept; that is a normal Apple install.
- **If any step asks for an administrator password or `sudo`, stop and decide together** before continuing.
- Everything else is installed inside the project folder (the virtual environment).

**Local preview:** run `python3 -m http.server 8000` in the project folder, then open `http://localhost:8000`. Opening `index.html` directly doesn't work, because the browser blocks it from loading the JSON file.

---

## 10. Definition of done (checked before calling it finished)

- [ ] The live GitHub Pages URL loads in under 2 seconds and shows all 15 sections plus the Heatmap and Deal Calc tabs.
- [ ] Every ticker shows a price, a % change and a sparkline (or a clear "—" if its source failed).
- [ ] Yields and mortgage rates show as % with bp changes. Crypto and indices are formatted correctly.
- [ ] Clicking a card opens the detail panel; the 1M/6M/1Y toggles work; stats with no value are hidden.
- [ ] The Deal Calc loan rate defaults to the live 30-yr rate and is labeled as a default. Editing it changes every output, and "Reset to live rate" restores it.
- [ ] `git log` and the GitHub repo contain no `.env.local` and no API keys.
- [ ] Deal Calc check: with the defaults and the loan rate set to 6.00%, NOI = $91,800, cap rate = 6.12%, and loan = $1,125,000. The calculator's monthly payment matches an online mortgage calculator's to the dollar.
- [ ] A manual run of the GitHub Action updates `market.json`, and the site shows the new "Updated" time.
- [ ] Looks polished at about 375px (phone) and about 1440px (laptop) widths, with no layout breaks.
- [ ] There are no errors in the browser's developer console.
- [ ] The opening intro (§13) plays on a new tab, a typed address, a bookmark, a clicked link or a refresh, and from "Replay intro" in the footer. In 3D, the Sound button turns sound on and off without skipping, and nothing sounds when it is off or after the intro ends. It does not play on the back/forward buttons or when the dashboard updates its own data. "Skip ›" is visible from the start. With "reduce motion" on it never plays. A click, tap or key skips it, and nothing of it is left on the page afterwards.
- [ ] Phase 2 (§13): heatmap tiles are sized and colored correctly and open the detail panel; the Rates & Credit yield curve shows today's and 1-month-ago curves; the Overall Market top movers show 3 gainers and 3 losers, and each opens its detail panel.
- [ ] The README has a screenshot, the live link, an architecture summary and run instructions.

---

## 11. How to explain it in an interview (30 seconds)

> "I built a cross-asset market dashboard with real estate as a focus, plus REITs, rates, homebuilders and a deal calculator. A Python script pulls free market data from Yahoo Finance and FRED, GitHub runs it every hour during market hours, and it saves a JSON file that a static website reads, so there's no server to maintain. I scoped it to ship in one day, kept one reusable card design across 15 sections, and made it fail safely: if a data source goes down, the site keeps showing the last good data. The deal calculator ties it together by underwriting a property's cap rate against the live 10-year Treasury and today's mortgage rate."

Likely follow-up questions to be ready for: why a static site and not a server (cost, simplicity, reliability), where the data comes from and how delayed it is, what cap rate spread means, and what you'd add next (watchlists, alerts, a market-level housing data tab).

---

## 12. Risks and open items

- **yfinance is unofficial:** it scrapes Yahoo's public endpoints and is meant for personal and educational use. It can break or get rate-limited. Mitigations: low thread count, hourly runs, the keep-last-good-file rule, and the README credits Yahoo and FRED.
- **Yahoo may block GitHub's servers:** step 1b checks this before any front-end work, and the fallbacks are listed in §9.
- **Lumber, QNT and XMR symbols** may need replacing (checked in build step 1).
- **Resolved:** footer credit is "Maxwell Smith" with a LinkedIn link and a link to the GitHub repo.

---

## 13. Phase 2

These were documented so the first build left room for them. The heatmap, yield curve, top movers and live crypto prices are **built**; the compare view is not yet.

### Market heatmap tab (built)
- A **Heatmap** tab, second in the tab bar. Each section gets its own panel (ordered by total size, total shown in the panel header) holding a treemap. Each tile's **size** is its market cap (fund assets, `totalAssets`, for ETFs) and its **color** is its daily % change (deep red, through neutral grey, to deep green, capped at ±3%). Clicking a tile opens the same detail panel.
- Left out because they have no size: indices, futures, yields, spreads and every FRED series. NVDA appears in both Mega Caps and Semiconductors, as on the card tabs.
- **Why one panel per section, not one big treemap:** sizes range from about $0.4B to $4.9T, and Mega Caps alone is about half the total. In a single treemap, small sections (Rates & Credit, Commodities) would shrink to slivers. Within a panel, tile areas are exactly proportional; very small tiles drop their text but still show it on hover and stay clickable.
- Built as planned: one file, `js/views/heatmapView.js`, with a ~30-line squarified treemap (no library), one line in the view registry, and reuse of `getTicker()`, `format.js` and `openDetail()`. Tiles are laid out again whenever their panel changes size.

### Treasury yield curve (built)
- Under the Rates & Credit cards: a line through every Treasury maturity in the data (13-week bill, 2Y, 5Y, 10Y, 30Y), with the curve from one calendar month earlier as a dashed grey line. The fed funds rate is an overnight bank rate, not a Treasury, so it isn't on the curve.
- A one-line summary gives the slope (30Y minus 3M, in bp) and how much the long end moved over the month. File: `js/views/yieldCurve.js`. It uses `lineChart()`, which now also accepts non-date x labels and a dashed series.

### Top movers (built)
- Under the Overall Market cards: the 3 biggest daily % gainers and losers across every ticker (each counted once). Stale tickers (their data stopped updating), rates (they move in bp), weekly and monthly data, and the VIX (it swings ±10% on ordinary days) are left out. Clicking a row opens the detail panel. File: `js/views/topMovers.js`.

### Live crypto prices (built)
- The browser connects to Coinbase's public WebSocket feed (`wss://ws-feed.exchange.coinbase.com`, `ticker` channel, no API key) and subscribes to every `crypto` ticker. Coinbase product ids match the Yahoo symbols (`BTC-USD`), so no mapping is needed. A coin Coinbase doesn't list (Monero, `XMR-USD`) gets a harmless "not a valid product" error, the rest still stream, and it keeps its hourly data.
- Each message updates the ticker's price and its change vs `open_24h` (the price 24 hours earlier, the usual crypto "24h change"). The detail panel's source line says so. Updates are batched into at most one repaint a second, done in place: crypto cards, the Crypto tab's breadth summary, the market strip's Bitcoin and the open detail panel. The chart, sparkline and stats keep the hourly data. The heatmap and top movers pick up the new prices the next time they are drawn.
- **Live markers**, shown only while prices are arriving: a small green dot on the Crypto tab label and next to Bitcoin in the market strip, and a green "Live" pill next to the Crypto section title. A coin not on the feed (Monero) gets an "Hourly" tag on its card meanwhile. There is no badge in the global header, because only crypto is live. `main.js` sets a `live-on` class on `<html>` and CSS shows or hides all of these.
- **Reconnect:** a dropped link retries after 1s, 2s, 4s… up to 60s. A link silent for 90s is treated as dropped. **Fallback:** after 3 failed tries in a row, the hourly prices are put back until the stream returns. **Paused** while the browser tab is hidden (Page Visibility API); it reconnects when the tab is shown again.
- File: `js/live.js`, plus `updateCard()` in `components.js`, `updateSectionHead()` in `sectionView.js` and `refreshDetail()` in `detail.js`.

### Opening intro (built)
- About 6.5 seconds of Canvas 2D (no library) over the dashboard, which loads underneath. Fine streams of "water" (0–1.1s) settle into the S&P 500 line (1.1s), which becomes candles (2.1s) with a depth chart under them (2.5s). Both dissolve into the name COLDWATER TERMINAL (3.5s), which comes into focus and stays sharp from 4.3s to 5.85s. Then the name clears and the dashboard fades in (5.85–6.6s).
- **Look:** modern and quiet, not a video game. Hairlines instead of dots, a soft glow only on the brightest parts (drawn behind the picture, so green and red match the site exactly), eased motion everywhere, muted icy colors, and small low-contrast labels. No monospace, typewriter effect, cursor or scan line.
- **Font:** Inter, like the site, requested with `document.fonts.load`. No text is drawn until it is ready. If it hasn't arrived 0.3s before the name forms, the system sans-serif is used for the whole intro, so the font never swaps.
- **Blur:** the name's blur is prepared once as a few ready-made images, which is cheap on phones. The dashboard only comes out of a blur on wide screens; tablets and phones use opacity and scale.
- **When it plays:** every time the page is opened (new tab, typed address, bookmark, clicked link) or refreshed, but not on the back/forward buttons or when the dashboard updates its own data (leaving the page mid-intro removes it, so Back can't resume it). A short script in `index.html` checks the Navigation Timing API (`performance.getEntriesByType("navigation")[0].type`) and skips on `back_forward`. It runs before the first paint, so the dashboard doesn't flash first. `?intro` in the address always plays it, for testing. "Replay intro" in the footer plays it again on the same tab, without a refresh (browsers only allow sound that starts from a click, and a refresh forgets the click); it's hidden with "reduce motion" on. "Reduce motion" always skips it, even with `?intro`.
- **Skipping:** the "Skip ›" button (visible from the start, 88 × 48 px, in both versions), or any click, tap or key (except the 3D film's Sound button, Tab, Shift and the volume keys). Rotating the phone or changing the window width also ends it.
- **Real data:** the line is the S&P 500's daily closes from `market.json`. `market.json` has no daily highs or lows, so each candle is a week (5 trading days): it opens at the previous week's last close, and its high and low are the highest and lowest closes. Wide screens show 1 year, phones about 6 months. If the data isn't there by 1.1s, a fixed sample shape is drawn without the S&P 500 label or price levels. The ticker labels and the 86 / 15 counts come from `config/sections.json`.
- **The depth chart is not a real order book** (there is no bid/ask data). It stacks the sizes of the S&P 500's real daily moves outward from the center, newest first: up days on the left in green, down days on the right in red.
- **Speed:** fewer particles on tablets and phones, sharpness capped at 2x, and if frames run slow it drops the glow and the exit blur, then half the particles. `loadMarket()` shares one request, so the intro and `main.js` don't download the data twice.
- **Safety:** any error in the intro removes it. If `intro.js` hasn't started within 3 seconds, the cover lifts by itself.
- Files: `js/intro.js`, the script in `index.html`'s `<head>`, and the "Opening intro" block in `styles.css`.

### 3D opening intro
A 12-second real-time Three.js film. It replaces the 2D intro above on devices that can run it; the 2D one is the automatic fallback. When it plays, skipping, and "reduce motion" work exactly as described above.
- **Story (one camera move, no cuts):** storm and droplet (0–2s), Lower Manhattan and Wall Street (2–5s), slow-motion splash (5–6s), underwater with the data whale (6–8.1s), the whale's lines and particles become the name on the seafloor (8.1–9.3s), the name fully sharp (9.3–11.35s), fade into the dashboard (ends at 12.4s). The timings of the ending are `TIMES` in `js/intro3d/shared.js`.
- **3D or 2D:** `index.html` tries 3D unless the device lacks WebGL2, is saving data, is on 2G/3G, or reports under 4 GB of memory or 4 processor cores. `js/intro.js` then gives the 3D files 0.8 seconds to arrive, and a quick speed test must pass. The test draws five frames and judges by the second fastest, because the first few can be slow just from the graphics chip waking up. Otherwise the 2D intro plays, and it never switches midway.
- **Safety net:** if the typical frame of the last second takes over 42 ms (under 24 a second), the film holds its picture and fades to the dashboard. Single hiccups and the steady 30 a second of an iPhone in Low Power Mode don't trigger it.
- **Lightning:** one clear bolt at 0.6–1.4s on every screen size, plus soft glows in the clouds. Keep it safe for people sensitive to flashing: no more than two flashes in any second, and never a full-screen white one (`FLASHES` in `storm.js`).
- **Dark streets:** the ground is the same dark, wet navy/teal from every height. Never light the roads up when seen from above.
- **Sound:** off by default. The "Sound" button (left of Skip) turns it on or off mid-film without skipping, and the choice is kept in `localStorage` (`intro-sound`). Everything is made by code with the Web Audio API in `js/intro3d/sound.js`: no audio files, nothing to license. That file is only downloaded, and audio only created, when sound is on.
  - Cues: wind (0s), glass "ting" on the droplet (0.34s), thunder on the bolt (0.62s), rain building (1.5–5s), whoosh (2.7–5s), splash (5s), everything muffled (6.04s), bubbles and drone, whale call (6.55–8.7s), shimmer (8.1–9.3s), low note (9.3s), silent by 12.3s. They use the same time constants as the pictures, so a retimed scene takes its sound along. The whale's call is the one exception (`WHALE` in `sound.js`).
  - The film is mixed into two soundtracks (above and below the water) in about 0.3 seconds. Each frame the player compares them with the film's clock and moves them if they are over 0.08 seconds apart.
  - Browsers may block sound until a tap. The button then shows "off", and one tap turns it on. The 2D intro, reduced motion and Skip are silent, and the audio is closed when the intro ends.
  - It follows the iPhone's silent switch on purpose, and doesn't stop music that is already playing.
- **Crash:** if the graphics crash, the dashboard appears.
- **A smooth start:** the film's clock waits at zero, behind the dark cover, until every scene is prepared (0.6 seconds at most). That way no heavy work lands in the middle of the film.
- **Smooth camera:** all camera paths use `fluid()` in `shared.js`, which rounds off every key so speeding up and braking are gradual. Use it for any new path.
- **Real data:** rooftop labels and building colors use the day's change. The whale has 86 contour lines, one per ticker, bent by its 1-year price history. The S&P 500's weekly candles grow as coral, and the seafloor's slopes are the 2D intro's depth chart. Green and red are only ever used for data. If the data is late, there are no labels and the candles use a sample shape.
- **Floating tickers show the 30-day change, not the day's,** so the number always matches the line's color. Both use `recentValues()`, the same 30 calendar days as the site's cards. Rates show it in basis points.
- **Three.js is pinned to 0.185.1,** the last version with official minified files (newer ones would download about 350 KB instead of 155 KB). To change it, update both addresses and both checksums in `index.html`.
- **Size:** about 206 KB compressed (155 KB Three.js, 52 KB scenes), downloaded only when the 3D intro may play. Sound adds 5 KB, only when it is on. Everything is drawn by code: no models, pictures or video.
- **Testing:** `?intro=3d` or `?intro=2d` picks a version, and `?intro=3d&at=7.5` holds the film still at 7.5 seconds.
- **Files:** `js/intro3d/`: `stage.js` (camera, droplet, speed test, final image), `shared.js`, `storm.js`, `city.js`, `splash.js`, `ocean.js`, `whale.js`, `name.js`, `sound.js` (only loaded with sound on). A new file must also be added to the download list in `index.html`.
- **Tested on a real iPhone** (Dec 2026): smooth.

### Compare view
- Pick two tickers and overlay them on one chart, both rebased to 100 at the start of the range so different price levels compare fairly. It uses the same 1M/6M/1Y toggle.
- **Why it's easy to add later:** the 1-year history is already in `market.json`, and `lineChart(el, series[])` already accepts more than one series. The feature is one new file, `js/views/compareView.js`, plus a pair of ticker dropdowns and one line in the view registry. A "Compare with…" button could also be added to the detail panel.

### Rules the Phase 1 build follows to keep this true
1. Every tab is registered through the view registry (§3), never hard-coded into the HTML.
2. Formatting, ticker cards, the chart and the detail panel are standalone functions that any view can call.
3. `lineChart()` takes an array of series from day one, even though Phase 1 only passes one.
4. `market.json` always includes `marketCap` (or `null`) and the full 1-year history for every ticker.
