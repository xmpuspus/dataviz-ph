// Render PNG social previews from the published story data.
// Run in the Python environment set up from requirements.lock.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const read = (name) => JSON.parse(fs.readFileSync(path.join(PUBLIC, "data", name), "utf8"));
const STORIES = read("stories.json");
const INDICATORS = new Map(read("indicators.json").map((row) => [row.id, row]));
const EVIDENCE = read("view_evidence.json");

const ISLANDS = {
  luzon: { name: "Luzon", color: "#286cab" },
  visayas: { name: "Visayas", color: "#2f825b" },
  mindanao: { name: "Mindanao", color: "#b35e14" },
  ncr: { name: "NCR", color: "#6643a4" },
  barmm: { name: "BARMM", color: "#b33d46" },
};
const SOURCES = {
  "philgeps:reviewed-snapshot": "PhilGEPS awards",
  "psa:population": "PSA 2020 Census",
  "psa:poverty": "PSA Official Poverty Statistics",
  "psa:gdp_total": "PSA Provincial Product Accounts",
  "psa:gdp_per_capita": "PSA Provincial Product Accounts",
  "psa:cpi": "PSA Consumer Price Index",
};
const escapeHtml = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function axisLabel(id) {
  return INDICATORS.get(id).name;
}

function axis(id, log = false) {
  const indicator = INDICATORS.get(id);
  const real = indicator.can_deflate === true;
  let unit = indicator.unit;
  if (real || id === "gdp_per_capita") unit = "2018 PHP/person";
  if (id === "dpwh_spend_per_capita_cum") unit = "nominal PHP/person";
  const suffix = log ? `${unit}, log scale` : unit;
  return {
    label: `${axisLabel(id)} · ${suffix}`,
    field: real ? "value_real" : "value",
    currency: unit.includes("PHP"),
    log,
  };
}

function seriesInYear(id, year, field) {
  const name = EVIDENCE.indicators[id].source_id;
  return new Map(
    read(name)
      .filter((row) => row.year === year && (row.measure ?? id) === id)
      .map((row) => [row.psgc, row[field]])
  );
}

function cardModel(story) {
  const year = story.default_year;
  const unitSet = story.unit_set ?? "provinces";
  const units = read(`${unitSet}.json`);
  const x = axis(story.x, story.default_log_x);
  const y = axis(story.y);
  const xs = seriesInYear(story.x, year, x.field);
  const ys = seriesInYear(story.y, year, y.field);
  const points = [];
  for (const [id, area] of Object.entries(units)) {
    const xValue = xs.get(id);
    const yValue = ys.get(id);
    if (!Number.isFinite(xValue) || !Number.isFinite(yValue) || (x.log && xValue <= 0)) continue;
    points.push({ id, x: xValue, y: yValue, island: area.island_group });
  }
  if (points.length !== story.finding?.n || year !== story.finding?.year) {
    throw new Error(`${story.id} chart points or year differ from the published finding`);
  }
  const sourceIds = [story.x, story.y].flatMap((id) => EVIDENCE.indicators[id].source_ids);
  const sources = [...new Set(sourceIds.map((id) => SOURCES[id] || EVIDENCE.sources[id].title))];
  return { year, x, y, points, unitSet, unitCount: Object.keys(units).length, sources };
}

function scale(values, log) {
  if (log) {
    const start = Math.floor(Math.log10(Math.min(...values)));
    const end = Math.max(start + 1, Math.ceil(Math.log10(Math.max(...values))));
    const ticks = Array.from({ length: end - start + 1 }, (_, i) => 10 ** (i + start));
    return { ticks, percent: (v) => 100 * (Math.log10(v) - start) / (end - start) };
  }
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const rawStep = (hi - lo || 1) / 4;
  const factor = 10 ** Math.floor(Math.log10(rawStep));
  const step = factor * [1, 2, 2.5, 5, 10].find((n) => n * factor >= rawStep);
  const start = Math.floor(lo / step);
  const end = Math.ceil(hi / step) || 1;
  const ticks = Array.from({ length: end - start + 1 }, (_, i) => (i + start) * step);
  return { ticks, percent: (v) => 100 * (v / step - start) / (end - start) };
}

function tick(value, currency) {
  if (currency && Math.abs(value) >= 1000) {
    const divisor = Math.abs(value) >= 1e6 ? 1e6 : 1e3;
    return `${value / divisor}${divisor === 1e6 ? "M" : "k"}`;
  }
  return new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 }).format(value);
}

function cardHtml(story) {
  const model = cardModel(story);
  const { points, year, unitSet, unitCount, sources, x, y } = model;
  const xScale = scale(points.map((point) => point.x), x.log);
  const yScale = scale(points.map((point) => point.y), false);
  const xTicks = xScale.ticks.map((v) =>
    `<div class="x tick" style="left:${xScale.percent(v)}%"><span>${tick(v, x.currency)}</span></div>`
  ).join("");
  const yTicks = yScale.ticks.map((v) =>
    `<div class="y tick${v === 0 ? " zero" : ""}" style="bottom:${yScale.percent(v)}%"><span>${tick(v, y.currency)}</span></div>`
  ).join("");
  const dots = points.map((point) =>
    `<i class="dot" style="left:${xScale.percent(point.x)}%;bottom:${yScale.percent(point.y)}%;background:${ISLANDS[point.island].color}"></i>`
  ).join("");
  const present = new Set(points.map((point) => point.island));
  const legend = Object.entries(ISLANDS)
    .filter(([id]) => present.has(id))
    .map(([_, island]) => `<span><i style="background:${island.color}"></i>${island.name}</span>`)
    .join("");
  const rho = story.finding?.spearman;
  const association = Number.isFinite(rho)
    ? `Rank correlation ${rho < 0 ? "−" : "+"}${Math.abs(rho).toFixed(3)}`
    : "Rank correlation unavailable";
  const unit = unitSet === "regions" ? "regions" : "analysis areas";
  const chartNote = story.x === "dpwh_spend_per_capita_cum"
    ? "Some award totals use fewer years and are lower bounds."
    : "Correlation does not establish cause.";
  const awards = story.awards_caveat
    ? "<div>PhilGEPS records award values. No disbursements are shown.</div>"
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  *{box-sizing:border-box}
  html,body{margin:0;width:1200px;height:630px;background:#f7f8f5;color:#183037;
    font-family:system-ui,-apple-system,sans-serif}
  .card{width:1200px;height:630px;display:grid;grid-template-columns:435px 1fr;
    gap:30px;padding:44px 48px;background:#f7f8f5}
  .left{display:flex;flex-direction:column;min-width:0;padding:5px 0}
  .brand{font-size:24px;font-weight:750;letter-spacing:-.04em}
  .brand span{color:#0e7c86}
  h1{font:600 48px/1.08 Georgia,serif;letter-spacing:-.032em;margin:44px 0 28px}
  .association{font-size:25px;font-weight:720;color:#125f67;border-top:1px solid #cbd7d5;
    padding-top:20px}
  .note,.foot{font-size:17px;line-height:1.45;color:#375359}
  .note{margin-top:10px}
  .foot{margin-top:auto}
  .foot b{color:#183037}
  .right{background:#fff;border:1px solid #d6dfdc;border-radius:14px;padding:22px 26px;
    display:flex;flex-direction:column;min-width:0}
  .chart-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;
    margin-bottom:18px;color:#254047}
  .chart-head strong{font-size:25px}
  .chart-head span{font-size:17px}
  .axis-label{font-size:16px;font-weight:650;line-height:1.3}
  .plot{position:relative;flex:1;margin:19px 18px 32px 38px;border-left:1px solid #697d7f;
    border-bottom:1px solid #697d7f}
  .tick{position:absolute;font-size:13px;color:#38535a}
  .tick span{position:absolute;white-space:nowrap}
  .tick.y{left:0;width:100%;border-top:1px solid #e2e9e7}
  .tick.y.zero{border-color:#91a4a4}
  .tick.y span{right:calc(100% + 8px);transform:translateY(-50%)}
  .tick.x{height:100%;bottom:0;border-left:1px solid #edf0ee}
  .tick.x span{bottom:-22px;transform:translateX(-50%)}
  .dot{position:absolute;display:block;width:9px;height:9px;border:1px solid #fff;
    border-radius:50%;transform:translate(-50%,50%);opacity:.83}
  .x-label{text-align:center}
  .legend{display:flex;justify-content:center;gap:14px;margin-top:18px;font-size:13px}
  .legend span{display:inline-flex;align-items:center;gap:5px}
  .legend i{width:9px;height:9px;border-radius:50%}
  </style></head><body>
  <main class="card">
    <section class="left">
      <div class="brand">dataviz<span>.ph</span></div>
      <h1>${escapeHtml(story.headline)}</h1>
      <div class="association">${association}</div>
      <div class="note">${chartNote}</div>
      <div class="foot"><b>Sources</b> ${escapeHtml(sources.join(" · "))}${awards}</div>
    </section>
    <section class="right">
      <header class="chart-head"><strong>${year}</strong>
        <span>${points.length} of ${unitCount} ${unit} with data</span>
      </header>
      <div class="axis-label">${escapeHtml(y.label)}</div>
      <div class="plot">${yTicks}${xTicks}${dots}</div>
      <div class="axis-label x-label">${escapeHtml(x.label)}</div>
      <div class="legend">${legend}</div>
    </section>
  </main></body></html>`;
}

function main() {
  const output = path.join(PUBLIC, "og");
  fs.mkdirSync(output, { recursive: true });
  const cards = STORIES.map((story) => ({
    path: path.join(output, `${story.id}.png`),
    html: cardHtml(story),
  }));
  const render = `
import json
import sys

from playwright.sync_api import sync_playwright

with sync_playwright() as session:
    browser = session.chromium.launch()
    page = browser.new_page(viewport={"width": 1200, "height": 630}, device_scale_factor=1)
    for card in json.load(sys.stdin):
        page.set_content(card["html"], wait_until="load")
        page.evaluate("() => document.fonts.ready")
        page.screenshot(path=card["path"])
        print(card["path"])
    browser.close()
`;
  const receipt = spawnSync("python3", ["-c", render], { input: JSON.stringify(cards), encoding: "utf8" });
  if (receipt.error) throw receipt.error;
  if (receipt.status !== 0) throw new Error(receipt.stderr || "HTML rendering failed.");
  process.stdout.write(receipt.stdout);
  fs.copyFileSync(cards[0].path, path.join(PUBLIC, "og.png"));
}

module.exports = { axisLabel, cardHtml, cardModel };
if (require.main === module) main();
