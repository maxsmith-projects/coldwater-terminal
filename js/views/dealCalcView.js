// Deal Calculator: a one-property underwriting tool. Outputs update as you
// type; the loan rate defaults to the live 30-yr mortgage rate and the spread
// compares the cap rate with the live 10-yr Treasury yield.

import { getTicker } from "../data.js";
import { roundHalfAway } from "../format.js";

const FIELDS = [
  { key: "price", label: "Purchase price", prefix: "$", def: "1,500,000", money: true, above0: true },
  { key: "rent", label: "Monthly gross rent (total)", prefix: "$", def: "12,000", money: true },
  { key: "vacancy", label: "Vacancy", suffix: "%", def: "5", pct: true },
  { key: "opex", label: "Annual operating expenses", prefix: "$", def: "45,000", money: true },
  { key: "down", label: "Down payment", suffix: "%", def: "25", pct: true },
  { key: "term", label: "Loan term", suffix: "years", def: "30", above0: true, max: 50 },
];
const RATE = { key: "rate", label: "Loan rate", suffix: "%", pct: true };

// What the user has typed, kept while they switch tabs.
const typed = Object.fromEntries(FIELDS.map((f) => [f.key, f.def]));
let typedRate = null; // null = use the live rate

// ---------- Math (SPEC §7) ----------

// Returns null for any output whose inputs are missing or invalid.
export function underwrite({ price, rent, vacancy, opex, down, rate, term }, treasury) {
  const ok = (...xs) => xs.every((x) => x != null && Number.isFinite(x));
  const noi = ok(rent, vacancy, opex) ? rent * 12 * (1 - vacancy / 100) - opex : null;
  const capRate = ok(noi, price) ? (noi / price) * 100 : null;
  const downAmount = ok(price, down) ? price * (down / 100) : null;
  const loan = ok(price, down) ? price - downAmount : null;

  let payment = null;
  if (ok(loan, rate, term)) {
    const r = rate / 100 / 12, n = term * 12;
    payment = r === 0 ? loan / n : (loan * r) / (1 - (1 + r) ** -n);
  }
  // Loan constant: the yearly cost of the debt (interest + principal) per
  // dollar borrowed. Borrowing raises the cash return only if this is below
  // the cap rate.
  const loanConstant = ok(payment, loan) && loan > 0 ? ((12 * payment) / loan) * 100 : null;
  const cashFlow = ok(noi, payment) ? noi - 12 * payment : null;
  const cashOnCash = ok(cashFlow, downAmount) && downAmount > 0 ? (cashFlow / downAmount) * 100 : null;
  const spreadBp = ok(capRate, treasury) ? roundHalfAway((capRate - treasury) * 100) : null;
  return { noi, capRate, downAmount, loan, payment, loanConstant, cashFlow, cashOnCash, spreadBp };
}

// Turns "1,500,000" or "$1.5" into a number, or explains what's wrong.
function parse(text, field) {
  const cleaned = String(text).replace(/[$,%\s]/g, "");
  if (cleaned === "") return { error: "Enter a number." };
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return { error: "Enter a number." };
  if (n < 0) return { error: "Enter a number of 0 or more." };
  if (field.pct && n > 100) return { error: "Enter a percentage from 0 to 100." };
  if (field.above0 && n === 0) return { error: "Enter a number above 0." };
  if (field.max && n > field.max) return { error: `Enter ${field.max} or less.` };
  return { value: n };
}

// ---------- Formatting ----------

const MINUS = "−";
const money = (v, decimals = 0) =>
  v == null ? "—"
  : `${v < 0 ? MINUS : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
const pct = (v) => (v == null ? "—" : `${v < 0 ? MINUS : ""}${Math.abs(v).toFixed(2)}%`);
const bp = (v) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? MINUS : ""}${Math.abs(v)} bp`);
const groupDigits = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const fredWeek = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

// ---------- View ----------

export function dealCalcView(el) {
  const mortgage = getTicker("MORTGAGE30US");
  const treasury = getTicker("^TNX")?.price ?? null;
  const liveRate = mortgage?.price ?? null;
  const liveWeek = mortgage?.history?.length ? fredWeek(mortgage.history[mortgage.history.length - 1][0]) : null;

  el.innerHTML = `
    <header class="section-head calc-head">
      <div class="section-title-row">
        <h1>Deal Calculator</h1>
        <p class="section-summary">Underwrite one property against today's rates.</p>
      </div>
    </header>

    <div class="calc">
      <form class="calc-inputs" novalidate>
        ${FIELDS.map(fieldHtml).join("")}
        <div class="field field-wide">
          <label for="f-rate">Loan rate</label>
          <div class="input-wrap has-suffix"><input id="f-rate" data-key="rate" inputmode="decimal" autocomplete="off" aria-describedby="rate-tag rate-help e-rate"><span class="affix suffix">%</span></div>
          <p class="field-error" id="e-rate" aria-live="polite"></p>
          <p class="rate-tag-row">
            <span class="rate-tag" id="rate-tag"></span>
            <button type="button" class="link-button" id="rate-reset" hidden>Reset to live rate</button>
          </p>
          <p class="field-help" id="rate-help">Commercial loans are priced differently. Enter your quoted rate.</p>
        </div>
        <p class="calc-rates" id="calc-rates"></p>
      </form>

      <div class="calc-outputs">
        <section class="tile tile-spread" aria-labelledby="t-spread">
          <p class="tile-label" id="t-spread">Cap rate spread vs 10-yr Treasury</p>
          <p class="tile-value" data-out="spreadBp"></p>
          <p class="tile-note">The extra return this property earns over a risk-free Treasury.</p>
          <div class="ladder" aria-hidden="true">
            <div class="ladder-track">
              <span class="ladder-gap"></span>
              <span class="ladder-mark mark-treasury"></span>
              <span class="ladder-mark mark-cap"></span>
              <span class="ladder-mark mark-rate"></span>
              <span class="ladder-mark mark-constant"></span>
            </div>
            <div class="ladder-scale"><span>0%</span><span class="ladder-max"></span></div>
          </div>
          <ul class="ladder-legend">
            <li><span class="swatch swatch-treasury"></span>10-yr Treasury <b data-out="treasury"></b></li>
            <li><span class="swatch swatch-cap"></span>Cap rate <b data-out="capRate2"></b></li>
            <li><span class="swatch swatch-rate"></span>Loan rate <b data-out="rate"></b></li>
            <li><span class="swatch swatch-constant"></span>Loan constant <b data-out="loanConstant2"></b></li>
          </ul>
          <p class="tile-warning" id="leverage-note" hidden></p>
        </section>
        ${tile("noi", "Net operating income (NOI)", "Rent × 12, less vacancy, less expenses")}
        ${tile("capRate", "Cap rate", "NOI ÷ purchase price")}
        ${tile("payment", "Monthly mortgage payment", "", "payment-note")}
        ${tile("loanConstant", "Loan constant", "Annual debt service ÷ loan amount")}
        ${tile("cashFlow", "Annual cash flow", "NOI − 12 × monthly payment")}
        ${tile("cashOnCash", "Cash-on-cash return", "", "coc-note")}
      </div>
    </div>`;

  const form = el.querySelector(".calc-inputs");
  const rateInput = el.querySelector("#f-rate");
  for (const f of FIELDS) el.querySelector(`#f-${f.key}`).value = typed[f.key];
  rateInput.value = typedRate ?? (liveRate != null ? liveRate.toFixed(2) : "");

  const update = () => {
    const values = {};
    for (const f of [...FIELDS, RATE]) {
      const input = el.querySelector(`#f-${f.key}`);
      const { value, error } = parse(input.value, f);
      values[f.key] = value ?? null;
      input.setAttribute("aria-invalid", String(Boolean(error)));
      el.querySelector(`#e-${f.key}`).textContent = error ?? "";
    }
    const isCustom = liveRate == null || values.rate == null || Math.abs(values.rate - liveRate) > 1e-9;
    render(el, values, underwrite(values, treasury), { treasury, liveRate, liveWeek, isCustom });
  };

  form.addEventListener("input", (e) => {
    const key = e.target.dataset.key;
    if (key === "rate") typedRate = e.target.value;
    else if (key) typed[key] = e.target.value;
    update();
  });
  // Tidy money fields when leaving them: 1500000 → 1,500,000
  form.addEventListener("focusout", (e) => {
    const field = FIELDS.find((f) => f.key === e.target.dataset.key);
    if (!field?.money) return;
    const { value } = parse(e.target.value, field);
    if (value != null) e.target.value = typed[field.key] = groupDigits(value);
  });
  form.addEventListener("submit", (e) => e.preventDefault());
  el.querySelector("#rate-reset").addEventListener("click", () => {
    typedRate = null;
    rateInput.value = liveRate.toFixed(2);
    update();
    rateInput.focus();
  });
  update();
}

function fieldHtml(f) {
  const affix = f.prefix ? `<span class="affix prefix">${f.prefix}</span>` : `<span class="affix suffix">${f.suffix}</span>`;
  return `<div class="field">
    <label for="f-${f.key}">${f.label}</label>
    <div class="input-wrap ${f.prefix ? "has-prefix" : "has-suffix"}${f.suffix === "years" ? " suffix-word" : ""}">
      ${f.prefix ? affix : ""}<input id="f-${f.key}" data-key="${f.key}" inputmode="decimal" autocomplete="off" aria-describedby="e-${f.key}">${f.suffix ? affix : ""}
    </div>
    <p class="field-error" id="e-${f.key}" aria-live="polite"></p>
  </div>`;
}

function tile(key, label, note, noteId = "") {
  return `<section class="tile" aria-label="${label}">
    <p class="tile-label">${label}</p>
    <p class="tile-value" data-out="${key}"></p>
    <p class="tile-note"${noteId ? ` id="${noteId}"` : ""}>${note}</p>
  </section>`;
}

function render(el, values, out, { treasury, liveRate, liveWeek, isCustom }) {
  const set = (key, text, cls = "") => {
    const node = el.querySelector(`.tile-value[data-out="${key}"]`);
    node.textContent = text;
    node.className = `tile-value ${cls}`.trim();
  };
  const signClass = (v) => (v == null ? "is-empty" : v < 0 ? "is-down" : "");

  set("noi", money(out.noi), signClass(out.noi));
  set("capRate", pct(out.capRate), signClass(out.capRate));
  set("payment", money(out.payment, 2), signClass(out.payment));
  set("loanConstant", pct(out.loanConstant), signClass(out.loanConstant));
  set("cashFlow", money(out.cashFlow), signClass(out.cashFlow));
  set("cashOnCash", pct(out.cashOnCash), signClass(out.cashOnCash));

  const s = out.spreadBp;
  const spreadClass = s == null ? "is-empty" : s > 200 ? "is-up" : s >= 0 ? "is-warn" : "is-down";
  set("spreadBp", bp(s), spreadClass);
  el.querySelector(".tile-spread").dataset.tone = spreadClass;

  el.querySelector("#payment-note").textContent =
    out.loan != null && values.term != null ? `Loan of ${money(out.loan)} over ${values.term} years` : "Loan amount × rate, amortized over the term";
  el.querySelector("#coc-note").textContent =
    out.downAmount ? `Cash flow ÷ ${money(out.downAmount)} down payment` : "Cash flow ÷ down payment";

  // Legend values (the ladder uses the same numbers).
  for (const node of el.querySelectorAll('[data-out="treasury"]')) node.textContent = pct(treasury);
  for (const node of el.querySelectorAll('[data-out="capRate2"]')) node.textContent = pct(out.capRate);
  for (const node of el.querySelectorAll('[data-out="rate"]')) node.textContent = pct(values.rate);
  for (const node of el.querySelectorAll('[data-out="loanConstant2"]')) node.textContent = pct(out.loanConstant);
  drawLadder(el, { treasury, cap: out.capRate, rate: values.rate, constant: out.loanConstant });

  // Negative leverage: when the loan constant is above the cap rate, each
  // borrowed dollar costs more than it earns, so cash-on-cash falls below
  // the all-cash return (the cap rate).
  const note = el.querySelector("#leverage-note");
  const negative = out.capRate != null && out.loanConstant != null && out.loanConstant > out.capRate;
  note.hidden = !negative;
  if (negative) {
    note.textContent = `Negative leverage: the loan constant (${pct(out.loanConstant)}) is above the cap rate (${pct(out.capRate)}), ` +
      `so borrowing lowers your cash return: ${pct(out.cashOnCash)} cash-on-cash vs ${pct(out.capRate)} buying all-cash.`;
  }

  // Loan rate tag, reset link and the "which rates were used" line.
  const tag = el.querySelector("#rate-tag");
  const reset = el.querySelector("#rate-reset");
  if (liveRate == null) {
    tag.textContent = "Live rate unavailable. Enter your quoted rate.";
    reset.hidden = true;
  } else {
    tag.textContent = isCustom ? "Custom rate" : `Default: live 30-yr mortgage (${liveRate.toFixed(2)}%)`;
    tag.classList.toggle("is-custom", isCustom);
    reset.hidden = !isCustom;
  }
  const rateText = values.rate == null ? "Loan rate —"
    : isCustom ? `Loan rate ${values.rate.toFixed(2)}% (custom)`
    : `Loan rate ${values.rate.toFixed(2)}% (default: 30-yr mortgage, FRED week of ${liveWeek})`;
  el.querySelector("#calc-rates").textContent =
    `${rateText} · 10-yr Treasury ${treasury == null ? "unavailable" : `${treasury.toFixed(2)}%`}.`;
}

// Places the rates on one 0–N% scale and shades the spread between
// the Treasury and the cap rate.
function drawLadder(el, { treasury, cap, rate, constant }) {
  const known = [treasury, cap, rate, constant].filter((v) => v != null && Number.isFinite(v));
  const top = Math.max(8, Math.ceil(Math.max(...known, 0) + 1));
  const pos = (v) => `${Math.min(100, Math.max(0, (v / top) * 100))}%`;
  const place = (cls, v) => {
    const mark = el.querySelector(cls);
    mark.hidden = v == null || !Number.isFinite(v);
    if (!mark.hidden) mark.style.left = pos(v);
  };
  place(".mark-treasury", treasury);
  place(".mark-cap", cap);
  place(".mark-rate", rate);
  place(".mark-constant", constant);

  const gap = el.querySelector(".ladder-gap");
  gap.hidden = treasury == null || cap == null;
  if (!gap.hidden) {
    gap.style.left = pos(Math.min(treasury, cap));
    gap.style.width = `${(Math.abs(cap - treasury) / top) * 100}%`;
  }
  el.querySelector(".ladder-max").textContent = `${top}%`;
}
