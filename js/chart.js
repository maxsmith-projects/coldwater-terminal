// lineChart(el, series[]): the one wrapper around Chart.js (loaded from a CDN
// <script> tag as the global `Chart`). It takes an array of series so a future
// compare view can overlay two tickers on the same chart.
//   series: [{ label, points: [["2026-12-11", 127.53], ...], color: "#22C55E", dash?, pointRadius? }]
// The x labels are dates by default; pass xLabel / xTitle for other labels
// (the yield curve uses maturities like "2Y").

const GRID = "#1F2633";
const MUTED = "#8A93A6";
const FONT = { family: "Inter, system-ui, sans-serif", size: 11 };

const parseDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const shortDate = (iso) => parseDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const longDate = (iso) =>
  parseDate(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

// Draws a thin vertical line under the hovered point.
const crosshair = {
  id: "crosshair",
  afterDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements();
    if (!active?.length) return;
    const { ctx, chartArea } = chart;
    const x = active[0].element.x;
    ctx.save();
    ctx.strokeStyle = "rgba(138, 147, 166, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, chartArea.top);
    ctx.lineTo(x, chartArea.bottom);
    ctx.stroke();
    ctx.restore();
  },
};

function fillGradient({ chart }, color) {
  const { ctx, chartArea } = chart;
  if (!chartArea) return "transparent"; // first render, before the chart has a size
  const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
  gradient.addColorStop(0, `${color}40`); // hex + alpha: 25%
  gradient.addColorStop(1, `${color}00`);
  return gradient;
}

export function lineChart(el, series, { format = String, tickFormat = format, xLabel = shortDate, xTitle = longDate } = {}) {
  el._chart?.destroy();
  // If the Chart.js CDN didn't load, say so instead of breaking the panel.
  if (typeof Chart === "undefined") {
    el.innerHTML = `<p class="chart-missing">The chart couldn't load. Check your connection and reopen this panel.</p>`;
    return null;
  }
  const canvas = el.querySelector("canvas") ?? el.appendChild(document.createElement("canvas"));
  const multi = series.length > 1;

  el._chart = new Chart(canvas, {
    type: "line",
    data: {
      labels: series[0]?.points.map(([date]) => date) ?? [],
      datasets: series.map((s) => ({
        label: s.label,
        data: s.points.map(([, value]) => value),
        borderColor: s.color,
        borderWidth: 2,
        borderJoinStyle: "round",
        borderDash: s.dash ?? [],
        pointRadius: s.pointRadius ?? 0,
        pointBackgroundColor: s.color,
        pointHoverRadius: 4,
        pointHoverBackgroundColor: s.color,
        pointHoverBorderColor: "#0B0E14",
        pointHoverBorderWidth: 2,
        fill: multi ? false : "start",
        backgroundColor: (ctx) => fillGradient(ctx, s.color),
      })),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: multi, labels: { color: MUTED, font: FONT, boxWidth: 12 } },
        tooltip: {
          backgroundColor: "#0B0E14",
          borderColor: GRID,
          borderWidth: 1,
          padding: 10,
          cornerRadius: 8,
          displayColors: multi,
          titleColor: MUTED,
          titleFont: { ...FONT, size: 12, weight: "500" },
          bodyColor: "#E6E9EF",
          bodyFont: { ...FONT, size: 14, weight: "600" },
          callbacks: {
            title: (items) => xTitle(items[0].label),
            label: (item) => (multi ? `${item.dataset.label}: ` : "") + format(item.parsed.y),
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: GRID },
          ticks: {
            color: MUTED,
            font: FONT,
            maxRotation: 0,
            autoSkipPadding: 24,
            callback(value) { return xLabel(this.getLabelForValue(value)); },
          },
        },
        y: {
          position: "right",
          grid: { color: GRID },
          border: { display: false },
          ticks: { color: MUTED, font: FONT, maxTicksLimit: 5, callback: (v) => tickFormat(v) },
        },
      },
    },
    plugins: [crosshair],
  });
  return el._chart;
}
