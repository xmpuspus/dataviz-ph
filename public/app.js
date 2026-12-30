import { seriesSource } from "./series-source.js";

// dataviz.ph: story switcher, inflation toggle, CSV download, a11y mirror table,
// compare-two-years overlay, keyboard scrubber.

// Vercel Web Analytics queue stub: if the insights script has not loaded yet
// (or analytics is disabled on the project) calls queue harmlessly. CSP bans
// inline scripts, so the stub lives here instead of index.html.
window.va =
  window.va ||
  function () {
    (window.vaq = window.vaq || []).push(arguments);
  };

function track(name, data) {
  try {
    window.va("event", data ? { name, data } : { name });
  } catch {
    /* telemetry must never break the app */
  }
}

// A chart-engine crash on a visitor's device is otherwise invisible to the
// maintainer; report message + view state, nothing personal.
window.addEventListener("error", (e) => {
  track("client_error", {
    message: String(e.message || "").slice(0, 200),
    source: `${e.filename || ""}:${e.lineno || 0}`,
    hash: window.location.hash.slice(0, 120),
  });
});
window.addEventListener("unhandledrejection", (e) => {
  track("client_error", {
    message: String((e.reason && e.reason.message) || e.reason || "").slice(0, 200),
    source: "unhandledrejection",
    hash: window.location.hash.slice(0, 120),
  });
});

const PALETTE = {
  luzon: "#2b6cb0",
  visayas: "#38a169",
  mindanao: "#d97706",
  ncr: "#6b46c1",
  barmm: "#c53030",
};

const ISLAND_LABEL = {
  luzon: "Luzon",
  visayas: "Visayas",
  mindanao: "Mindanao",
  ncr: "NCR",
  barmm: "BARMM",
};

// Single-hue sequential blue ramp, shared by the map choropleth and the
// color-by-Y-quantile bubble encoding so "darker = higher" reads the same way
// everywhere.
const RAMP = ["#dce8f5", "#9ec3e3", "#5a93c7", "#2b6cb0", "#08306b"];

// ---------- i18n scaffold (EN + Tagalog) ----------
// Tagalog strings live in locales/tl.json, fetched only when the reader picks
// TL (or picked it on a past visit). English is the canonical text authored in
// index.html / this file; applyStaticLocale() stashes each element's English
// original in a data attribute so toggling back needs no reload. Computed
// sentences (the finding line) translate the TEMPLATE and interpolate the same
// numbers; nothing numeric is ever retyped per language.
const LANG_KEY = "datavizph_lang";
let LANG = "en";
let TL_DICT = null;

function readLang() {
  try {
    return localStorage.getItem(LANG_KEY) === "tl" ? "tl" : "en";
  } catch {
    return "en";
  }
}

function persistLang(lang) {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* storage unavailable: choice lasts for this page view only */
  }
}

// Dotted-path lookup into the TL dictionary; falls back to the English string.
function t(path, fallback) {
  if (LANG !== "tl" || !TL_DICT) return fallback;
  let node = TL_DICT;
  for (const key of path.split(".")) {
    node = node && typeof node === "object" ? node[key] : undefined;
  }
  return typeof node === "string" ? node : fallback;
}

// Fill {name} placeholders in a localized template.
function tFill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (m, k) =>
    Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m,
  );
}

// Swap every data-i18n element's text (and data-i18n-ph placeholder) to the
// active language. The English original is captured once into data-i18n-en on
// first call, so EN -> TL -> EN round-trips losslessly.
function applyStaticLocale() {
  document.documentElement.lang = LANG;
  for (const el of document.querySelectorAll("[data-i18n]")) {
    if (el.dataset.i18nEn === undefined) el.dataset.i18nEn = el.textContent;
    el.textContent = t(el.dataset.i18n, el.dataset.i18nEn);
  }
  for (const el of document.querySelectorAll("[data-i18n-ph]")) {
    if (el.dataset.i18nPhEn === undefined) {
      el.dataset.i18nPhEn = el.getAttribute("placeholder") || "";
    }
    el.setAttribute("placeholder", t(el.dataset.i18nPh, el.dataset.i18nPhEn));
  }
}

const PHP = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  maximumFractionDigits: 0,
});
const PCT = new Intl.NumberFormat("en-PH", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});
const COUNT = new Intl.NumberFormat("en-PH");
const TICK = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 });

const OUTLIER_TOP_N = 3;

// Island-group focus filter. state.grp holds the active set; empty set means
// every group renders at full strength. Marks of non-active groups fade to a
// faint ghost (kept on chart for context, never removed).
const GROUP_FADE_OPACITY = 0.15;
function groupFaded(state, island) {
  return !!(state.grp && state.grp.size && !state.grp.has(island));
}

// True while the play loop is auto-stepping years. Used to silence the sr-only
// live summary so a screen reader is not flooded with one announcement per frame.
let IS_AUTOPLAYING = false;

const REDUCE_MOTION = !!(
  window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
);

// Pick black or white text for a solid color background so labels stay legible.
// The lighter island hues (Visayas green, Mindanao amber) fail 4.5:1 against
// white, so chips on those get dark text instead.
function readableInk(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#fff";
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  // Contrast vs white is (1.05)/(lum+0.05); use dark ink when that drops below 4.5.
  return 1.05 / (lum + 0.05) >= 4.5 ? "#fff" : "#111";
}

function escapeHtml(s) {
  if (s === null || s === undefined) return "";
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

async function fetchJson(path) {
  const r = await fetch(path, { cache: "no-cache" });
  if (!r.ok) throw new Error(`Failed to fetch ${path}: HTTP ${r.status}`);
  return r.json();
}

// The "view" is the active chart configuration. It's derived from the preset
// (state.story) the user picked plus any custom X/Y indicator overrides from
// the dropdowns. Computed each render so panel_years is always the intersection
// of the two indicator series' coverage.
function makeView(state, data) {
  const xId = state.xIndicator || state.story.x;
  const yId = state.yIndicator || state.story.y;
  const xMeta = data.indicators[xId];
  const yMeta = data.indicators[yId];
  if (!xMeta || !yMeta) {
    return { ...state.story, isCustom: false };
  }
  const xYears = new Set(xMeta.panel_years || []);
  const overlap = (yMeta.panel_years || []).filter((y) => xYears.has(y));
  const isCustom = xId !== state.story.x || yId !== state.story.y;
  // Preset stories own their panel: the cumulative-spend story pins a single
  // year ([2023]) even though its static-snapshot indicators carry placeholder
  // rows for every year. Custom picks use the indicators' coverage overlap.
  const panel_years =
    !isCustom && Array.isArray(state.story.panel_years) && state.story.panel_years.length
      ? state.story.panel_years
      : overlap;
  let default_year = state.story.default_year;
  if (!panel_years.includes(default_year)) {
    default_year = panel_years[panel_years.length - 1];
  }
  // For custom (picker-driven) views, look up a written-out headline for this
  // pair before falling back to the generic "Y vs X / Custom view" template.
  const pairMeta = isCustom ? pairHeadlineFor(xId, yId, data) : null;
  const headline = isCustom
    ? (pairMeta ? pairMeta.headline : `${yMeta.name} vs ${xMeta.name}`)
    : state.story.headline;
  const tagline = isCustom
    ? (pairMeta
        ? pairMeta.tagline
        : `Custom view. ${panel_years.length} years of overlap: ${panel_years[0]} to ${panel_years[panel_years.length - 1]}.`)
    : state.story.tagline;
  return {
    ...state.story,
    x: xId,
    y: yId,
    panel_years,
    default_year,
    headline,
    tagline,
    isCustom,
  };
}

const DEPTH_IDS = ["poverty_poor_families", "poverty_income_gap", "poverty_poverty_gap", "poverty_severity"];
const PERCENT_IDS = new Set([
  "poverty", "subsistence_incidence", "region_poverty", "region_cpi_yoy_pct",
  "dpwh_share_pct", "cpi_yoy_pct", ...DEPTH_IDS.slice(1),
]);
const EXTRA_NAMES = {
  poverty_poor_families: "Families in poverty (thousands)",
  poverty_income_gap: "Income gap (%)",
  poverty_poverty_gap: "Poverty gap (%)",
  poverty_severity: "Poverty severity (%)",
  subsistence_incidence: "Families below the food threshold (%)",
  region_poverty: "Family poverty incidence (%)",
  region_cpi_yoy_pct: "Regional inflation (%)",
};

async function loadData() {
  // Optional files degrade to an empty fallback, but the failure is recorded so
  // the page can say so (a silently absent population.json would otherwise just
  // strip the size encoding with no signal to the reader).
  const optionalFailures = [];
  const optJson = (path, fallback, indicatorIds = []) =>
    fetchJson(path).catch(() => {
      optionalFailures.push({ path, indicatorIds: Array.isArray(indicatorIds) ? indicatorIds : [indicatorIds] });
      return fallback;
    });
  const [
    provinces,
    regions,
    poverty,
    subsistence,
    spend,
    allSpend,
    dohSpend,
    infraSpend,
    gdp,
    dpwhShare,
    cpiYoy,
    povertyChange,
    spendCum,
    population,
    regionPoverty,
    regionCpiYoy,
    indicators,
    stories,
    pairHeadlines,
    manifest,
    viewEvidence,
    depth,
  ] = await Promise.all([
    fetchJson("data/provinces.json"),
    optJson("data/regions.json", {}, ["region_poverty", "region_cpi_yoy_pct"]),
    fetchJson("data/poverty.json"),
    optJson("data/subsistence.json", [], "subsistence_incidence"),
    fetchJson("data/dpwh_spend_per_capita.json"),
    fetchJson("data/all_spend_per_capita.json"),
    optJson("data/doh_spend_per_capita.json", [], "doh_spend_per_capita"),
    optJson("data/infra_spend_per_capita.json", [], "infra_spend_per_capita"),
    fetchJson("data/gdp_per_capita.json"),
    optJson("data/dpwh_share_pct.json", [], "dpwh_share_pct"),
    optJson("data/cpi_yoy_pct.json", [], "cpi_yoy_pct"),
    optJson("data/poverty_change_pp.json", [], "poverty_change_pp"),
    optJson("data/dpwh_spend_per_capita_cum.json", [], "dpwh_spend_per_capita_cum"),
    optJson("data/population.json", [], "population"),
    optJson("data/region_poverty.json", [], "region_poverty"),
    optJson("data/region_cpi_yoy_pct.json", [], "region_cpi_yoy_pct"),
    fetchJson("data/indicators.json"),
    fetchJson("data/stories.json"),
    optJson("data/pair_headlines.json", {}),
    fetchJson("data/manifest.json"),
    fetchJson("data/view_evidence.json"),
    optJson("data/poverty_depth.json", [], DEPTH_IDS),
  ]);
  return {
    optionalFailures,
    provinces,
    regions,
    indicatorRows: {
      ...Object.fromEntries(DEPTH_IDS.map(id => [id, indexRows(depth.filter(row => row.measure === id))])),
      poverty: indexRows(poverty),
      subsistence_incidence: indexRows(subsistence),
      dpwh_spend_per_capita: indexRows(spend),
      all_spend_per_capita: indexRows(allSpend),
      doh_spend_per_capita: indexRows(dohSpend),
      infra_spend_per_capita: indexRows(infraSpend),
      gdp_per_capita: indexRows(gdp),
      dpwh_share_pct: indexRows(dpwhShare),
      cpi_yoy_pct: indexRows(cpiYoy),
      poverty_change_pp: indexRows(povertyChange),
      dpwh_spend_per_capita_cum: indexRows(spendCum),
      population: indexRows(population),
      region_poverty: indexRows(regionPoverty),
      region_cpi_yoy_pct: indexRows(regionCpiYoy),
    },
    indicators: Object.fromEntries(indicators.map((i) => [i.id, i])),
    stories,
    pairHeadlines,
    manifest,
    viewEvidence,
  };
}

function failedIndicator(data, indicatorId) {
  return data.optionalFailures.some((failure) => failure.indicatorIds.includes(indicatorId));
}

function runtimeEvidence(data, indicatorId) {
  const item = data.viewEvidence.indicators[indicatorId];
  const failure = data.optionalFailures.find((item) => item.indicatorIds.includes(indicatorId));
  if (!item || !failure) return item;
  return {
    ...item,
    warnings: [...item.warnings, tFill(t("trust.file_unavailable", "Unavailable because {path} did not load."), { path: failure.path })],
    coverage: item.coverage.map((row) => ({ ...row, status: "unavailable" })),
    runtime_status: "unavailable",
  };
}

function anomalyScopeLabel(scope) {
  return String(scope || "unknown").replace(/_/g, " ");
}

function coverageLabel(row, failed = false) {
  if (failed) return t("trust.unavailable_load", "unavailable, data did not load");
  if (!row) return t("trust.unavailable", "unavailable");
  const basis = Object.entries(row.basis_counts || {})
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => `${t(`trust.basis_${kind}`, kind)} ${count}`)
    .join(", ");
  return tFill(t("trust.coverage_value", "{status}: {available} of {target} available; basis: {basis}"), {
    status: t(`trust.status_${row.status}`, row.status),
    available: row.available_units ?? row.source_units,
    target: row.target_units,
    basis: basis || t("trust.basis_unknown", "unknown"),
  });
}

function canonicalParams(state, view) {
  const params = new URLSearchParams();
  params.set("story", state.story.id);
  if (view && view.isCustom) {
    params.set("x", view.x);
    params.set("y", view.y);
  }
  if (state.chartType !== "bubbles") params.set("ct", state.chartType);
  if (state.extrapolate) params.set("extrap", "on");
  params.set("year", state.year);
  params.set("log", state.logX ? "x" : "none");
  params.set("deflate", state.deflate ? "real" : "nominal");
  if (state.compareYear) params.set("cmp", state.compareYear);
  if (state.sel.size) params.set("sel", [...state.sel].sort().join(","));
  if (state.grp.size) params.set("grp", [...state.grp].sort().join(","));
  if (state.speed !== 1) params.set("spd", String(state.speed));
  if (state.colorBy === "yq") params.set("col", "yq");
  if (state.sizeBy === "eq") params.set("size", "eq");
  if (state.embed) params.set("embed", "1");
  return params;
}

// Look up a per-pair headline + tagline by sorted indicator IDs.
function pairHeadlineFor(xId, yId, data) {
  const ph = data && data.pairHeadlines;
  if (!ph) return null;
  const key = [xId, yId].sort().join("|");
  return ph[key] || null;
}

function renderFreshness(manifest) {
  const target = document.getElementById("data-freshness");
  if (!target) return;
  if (!manifest || !manifest.built_at) {
    target.textContent = "";
    return;
  }
  let dateText = manifest.built_at;
  try {
    const d = new Date(manifest.built_at);
    dateText = d.toLocaleDateString("en-PH", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch (_e) {
    // keep raw ISO if parsing fails
  }
  const vintages = manifest.source_vintages || {};
  const povertyV = vintages.poverty || "PSA 2018/2021/2023 anchors";
  target.textContent = `Built ${dateText}. Poverty anchors: ${povertyV}.`;
}

function indexRows(rows) {
  const out = {};
  for (const r of rows) out[`${r.psgc}-${r.year}`] = r;
  return out;
}

// Color-by-Y-quantile bubble encoding: bin the value into the shared RAMP by
// the indicator's cross-year quintile breaks (same bins the choropleth uses),
// so a bubble's shade reflects real change across years, not a per-frame rank.
function quantileColor(value, indicatorId, data, state) {
  const breaks = globalQuantiles(indicatorId, data, state, RAMP.length);
  let i = 0;
  while (i < breaks.length && value > breaks[i]) i += 1;
  return RAMP[i];
}

// Equal-size bubble diameter for the size-by:none encoding. Near the middle of
// the population scale so neither extreme reads as a data statement.
const EQUAL_SIZE_PX = 11;

// Bubble size: log10(pop) mapped to 6..36 px so NCR doesn't dominate.
function sizeFor(pop) {
  if (!pop) return 6;
  const l = Math.log10(pop);
  const px = 6 + (l - 5) * 14.3;
  return Math.max(6, Math.min(36, px));
}

// Reference circles for the size key. Each px is the exact diameter sizeFor()
// gives a province of that population, so the legend can never drift from the
// encoding. Spans the real PH range: small province ~100k to Metro Manila ~13M.
const SIZE_LEGEND_REFS = [
  { pop: 100000, label: "100k" },
  { pop: 1000000, label: "1M" },
  { pop: 10000000, label: "10M" },
];

let _sizeLegendDrawn = false;
function renderSizeLegend() {
  if (_sizeLegendDrawn) return;
  const row = document.getElementById("size-legend-row");
  if (!row) return;
  row.replaceChildren();
  for (const ref of SIZE_LEGEND_REFS) {
    const d = Math.round(sizeFor(ref.pop));
    const item = document.createElement("div");
    item.className = "size-legend-item";
    const circle = document.createElement("span");
    circle.className = "size-legend-circle";
    circle.style.width = `${d}px`;
    circle.style.height = `${d}px`;
    const label = document.createElement("span");
    label.className = "size-legend-label";
    label.textContent = ref.label;
    item.append(circle, label);
    row.appendChild(item);
  }
  _sizeLegendDrawn = true;
}

// First-read scaffold dismissal persists so a returning reader is not nagged.
// localStorage can throw (private mode / disabled storage); fail open to shown.
const HOWTO_KEY = "datavizph_howto_dismissed";
function readHowtoDismissed() {
  try {
    return localStorage.getItem(HOWTO_KEY) === "1";
  } catch {
    return false;
  }
}
function persistHowtoDismissed() {
  try {
    localStorage.setItem(HOWTO_KEY, "1");
  } catch {
    /* storage unavailable: dismissal lasts for this session only */
  }
}

// Transient chart status strip (e.g. "Map could not load"). The element carries
// role="status", so unhiding it with fresh text is announced by screen readers.
// Auto-hides after a few seconds; a dismiss button closes it sooner.
let _chartNoticeTimer = null;
function hideChartNotice() {
  const box = document.getElementById("chart-notice");
  if (box) box.hidden = true;
  if (_chartNoticeTimer) {
    clearTimeout(_chartNoticeTimer);
    _chartNoticeTimer = null;
  }
}
function showChartNotice(text, ms = 6000) {
  const box = document.getElementById("chart-notice");
  const txt = document.getElementById("chart-notice-text");
  if (!box || !txt) return;
  txt.textContent = text;
  box.hidden = false;
  if (_chartNoticeTimer) clearTimeout(_chartNoticeTimer);
  _chartNoticeTimer = setTimeout(hideChartNotice, ms);
}

const DEFLATABLE_INDICATORS = new Set([
  "dpwh_spend_per_capita",
  "all_spend_per_capita",
  "doh_spend_per_capita",
  "infra_spend_per_capita",
]);

// PSA CPI 2018=100 series starts at 2018. Years before that cannot be deflated
// honestly without backcasting against the older 2006 base. We drop the bubble
// rather than silently fall back to nominal.
const CPI_BASE_YEAR = 2018;

function indicatorValue(row, indicatorId, state) {
  if (!row) return null;
  if (DEFLATABLE_INDICATORS.has(indicatorId) && state.deflate) {
    if (row.value_real === null || row.value_real === undefined) return null;
    return row.value_real;
  }
  return row.value;
}

// PSA convention: poverty/subsistence estimates with a coefficient of variation
// above 30% are too imprecise to rank. We flag and dim those bubbles.
const CV_UNRELIABLE = 30;

// Pull PSA's published 95% CI + CV off a row, or null if the row carries none
// (only the survey anchor years do; interpolated years are model estimates).
function precisionOf(row) {
  if (!row || row.ci_lo === undefined || row.ci_lo === null) return null;
  return { cv: row.cv, se: row.se, ci_lo: row.ci_lo, ci_hi: row.ci_hi };
}

// Global value extent for an indicator across ALL its panel years, deflate-aware.
// Used by the map so a province's colour reflects real change between years, not
// a min/max that silently rescales each frame. Cached per (indicator, currency).
const _extentCache = new Map();
function globalExtent(indicatorId, data, state) {
  const key = `${indicatorId}|${state.deflate ? "real" : "nom"}`;
  if (_extentCache.has(key)) return _extentCache.get(key);
  const meta = data.indicators[indicatorId] || {};
  const years = meta.panel_years || [];
  let min = Infinity;
  let max = -Infinity;
  for (const psgc of Object.keys(unitsForIndicator(indicatorId, data))) {
    for (const y of years) {
      const row = lookupRow(indicatorId, psgc, y, data);
      const v = row ? indicatorValue(row, indicatorId, state) : null;
      if (v === null || v === undefined) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (!isFinite(min)) {
    min = 0;
    max = 1;
  }
  if (min === max) max = min + 1;
  const ext = { min, max };
  _extentCache.set(key, ext);
  return ext;
}

const _quantileCache = new Map();
// Interior quantile breakpoints (nBins-1 of them) across ALL panel years. A
// linear colour ramp washes a log-skewed spend/GDP distribution almost uniformly
// pale (most provinces low, a few huge); quantile bins put ~an equal share of
// province-years in each colour so the choropleth actually separates. Cross-year
// like globalExtent, so a province's bin reflects real change, not a per-frame
// rescale.
function globalQuantiles(indicatorId, data, state, nBins) {
  const key = `${indicatorId}|${state.deflate ? "real" : "nom"}|${nBins}`;
  if (_quantileCache.has(key)) return _quantileCache.get(key);
  const meta = data.indicators[indicatorId] || {};
  const years = meta.panel_years || [];
  const vals = [];
  for (const psgc of Object.keys(unitsForIndicator(indicatorId, data))) {
    for (const y of years) {
      const row = lookupRow(indicatorId, psgc, y, data);
      const v = row ? indicatorValue(row, indicatorId, state) : null;
      if (v === null || v === undefined) continue;
      vals.push(v);
    }
  }
  vals.sort((a, b) => a - b);
  const breaks = [];
  if (vals.length) {
    for (let i = 1; i < nBins; i++) {
      breaks.push(vals[Math.floor((i / nBins) * (vals.length - 1))]);
    }
  }
  _quantileCache.set(key, breaks);
  return breaks;
}

// ---------- unit sets ----------
// Most of the site runs on the 82 provincial units (81 provinces + Metro
// Manila). Indicators PSA only publishes by region (CPI) carry
// unit_set:"regions" and run on the 18 official regions instead. X and Y of a
// view always share a unit set (the pickers filter cross-set pairs out), so
// the view's unit set is its Y indicator's. Region units carry no
// population_2020, so bubbles there render equal-size and the size key hides.
function unitsForIndicator(indicatorId, data) {
  const meta = (data.indicators || {})[indicatorId] || {};
  return meta.unit_set === "regions" ? data.regions || {} : data.provinces;
}

function unitsOf(viewOrStory, data) {
  return unitsForIndicator(viewOrStory.y, data);
}

function isRegionView(viewOrStory, data) {
  const meta = (data.indicators || {})[viewOrStory.y] || {};
  return meta.unit_set === "regions";
}

// Indicator row lookup with national-only fallback: if the per-province row
// is missing AND the indicator is flagged national_only, return the national
// row (psgc='000000000') so every bubble gets the national value at that year.
function lookupRow(indicatorId, psgc, year, data) {
  const rows = data.indicatorRows[indicatorId];
  if (!rows) return null;
  const exact = rows[`${psgc}-${year}`];
  if (exact) return exact;
  const meta = data.indicators[indicatorId];
  if (meta && meta.national_only) {
    return rows[`000000000-${year}`] || null;
  }
  return null;
}

// Anchor-year cache for the projection helper. Per (indicatorId, psgc), list
// of {year, value} for rows where interp=false && extrap=false.
const _anchorsCache = new Map();
function getAnchors(indicatorId, psgc, data) {
  const key = `${indicatorId}|${psgc}`;
  if (_anchorsCache.has(key)) return _anchorsCache.get(key);
  const rows = data.indicatorRows[indicatorId];
  const out = [];
  if (rows) {
    for (const k of Object.keys(rows)) {
      if (!k.startsWith(`${psgc}-`)) continue;
      const r = rows[k];
      if (r && !r.interp && !r.extrap && r.value !== null && r.value !== undefined) {
        out.push({ year: parseInt(k.split("-")[1], 10), value: r.value });
      }
    }
    out.sort((a, b) => a.year - b.year);
  }
  _anchorsCache.set(key, out);
  return out;
}

// Survey anchor years for an indicator, read off the data rows (neither interp
// nor extrap markers), never hardcoded. Cached once per indicator.
const _anchorYearsCache = new Map();
function anchorYearsOf(indicatorId, data) {
  if (_anchorYearsCache.has(indicatorId)) return _anchorYearsCache.get(indicatorId);
  const rows = data.indicatorRows[indicatorId] || {};
  const years = new Set();
  for (const k of Object.keys(rows)) {
    const r = rows[k];
    if (r && !r.interp && !r.extrap && r.year !== undefined) years.add(r.year);
  }
  const out = [...years].sort((a, b) => a - b);
  _anchorYearsCache.set(indicatorId, out);
  return out;
}

// Linear projection from the two nearest anchors. Returns the projected value
// or null if fewer than 2 anchors are available.
function projectValue(indicatorId, psgc, year, data) {
  const anchors = getAnchors(indicatorId, psgc, data);
  if (anchors.length < 2) {
    return anchors.length === 1 ? anchors[0].value : null;
  }
  const first = anchors[0];
  const last = anchors[anchors.length - 1];
  let a, b;
  if (year < first.year) {
    a = first;
    b = anchors[1];
  } else if (year > last.year) {
    a = anchors[anchors.length - 2];
    b = last;
  } else {
    // Inside the anchor range; the existing linear_fill in the ETL already
    // handles this. Return the value of the nearest anchor as a fallback.
    return anchors.reduce((acc, x) =>
      Math.abs(x.year - year) < Math.abs(acc.year - year) ? x : acc,
    ).value;
  }
  if (b.year === a.year) return a.value;
  const slope = (b.value - a.value) / (b.year - a.year);
  let projected = a.value + slope * (year - a.year);
  // Reasonable clipping for known indicators.
  if (indicatorId === "poverty" || indicatorId === "dpwh_share_pct") {
    projected = Math.max(0, Math.min(100, projected));
  }
  if (indicatorId.endsWith("_per_capita") || indicatorId === "population") {
    projected = Math.max(0, projected);
  }
  return projected;
}

// Apply projections in one place for marks, tooltips, tables and downloads.
function plottedValue(id, row, data, state) {
  if (row?.extrap && state.extrapolate) {
    return projectValue(id, row.psgc, row.year, data) ?? indicatorValue(row, id, state);
  }
  return indicatorValue(row, id, state);
}

// Single-indicator views retain every displayed Y, even if X is missing.
// Correlations always require paired observations, regardless of chart type.
function pointFor(psgc, year, story, data, state, allowMissingX = false) {
  const info = unitsOf(story, data)[psgc];
  if (!info) return null;
  const xRow = lookupRow(story.x, psgc, year, data) || {};
  const yRow = lookupRow(story.y, psgc, year, data);
  const xVal = plottedValue(story.x, xRow, data, state) ?? null;
  const yVal = plottedValue(story.y, yRow, data, state);
  const projected = state.extrapolate && !!(xRow.extrap || yRow?.extrap);
  if ((!allowMissingX && xVal === null) || yVal == null) return null;
  // Precision (95% CI + CV) attaches to whichever axis carries an indicator that
  // PSA publishes with measures of precision (poverty / subsistence). Suppressed
  // when the spend deflator is active (spend has no CI) or on non-anchor years.
  const xPrec = state.deflate && DEFLATABLE_INDICATORS.has(story.x) ? null : precisionOf(xRow);
  const yPrec = state.deflate && DEFLATABLE_INDICATORS.has(story.y) ? null : precisionOf(yRow);
  return {
    psgc,
    name: info.name,
    island: info.island_group,
    pop: info.population_2020,
    year,
    x: xVal,
    y: yVal,
    interp: !!(xRow.interp || yRow.interp || xRow.estimate || yRow.estimate),
    extrap: !!(xRow.extrap || yRow.extrap),
    notes: [rowNote(story.x, xRow, state), rowNote(story.y, yRow, state)].filter(Boolean),
    projected,
    xPrec,
    yPrec,
  };
}

function buildSeriesData(year, story, data, state) {
  const points = [];
  for (const psgc of Object.keys(unitsOf(story, data))) {
    const p = pointFor(psgc, year, story, data, state);
    if (p) points.push(p);
  }
  if (!points.length) return [];

  const narrow = window.innerWidth < 600;
  const outlier = new Set();
  if (!narrow) {
    const byX = [...points].sort((a, b) => b.x - a.x).slice(0, OUTLIER_TOP_N);
    const byY = [...points].sort((a, b) => b.y - a.y).slice(0, OUTLIER_TOP_N);
    if (!AWARDS_INDICATORS.has(story.x)) for (const p of byX) outlier.add(p.psgc);
    if (!AWARDS_INDICATORS.has(story.y)) for (const p of byY) outlier.add(p.psgc);
  }

  return points.map((p) => {
    const isSel = state.sel.has(p.psgc);
    const faded = groupFaded(state, p.island);
    const showLabel = !faded && (isSel || outlier.has(p.psgc));
    // Color: island group by default (editorial choice: geography stays
    // readable); optional five-shade quantile of the current Y indicator.
    const color =
      state.colorBy === "yq"
        ? quantileColor(p.y, story.y, data, state)
        : PALETTE[p.island] || "#999";
    const isAnchor = !p.interp && !p.extrap;
    const isProjected = !!p.projected;
    // Imprecise = PSA reports a CV above the reliability threshold on either axis.
    // Such bubbles get an amber dashed ring + reduced opacity so a too-uncertain
    // estimate never reads as a confident data point.
    const cvY = p.yPrec && p.yPrec.cv;
    const cvX = p.xPrec && p.xPrec.cv;
    const imprecise =
      (cvY != null && cvY > CV_UNRELIABLE) || (cvX != null && cvX > CV_UNRELIABLE);
    // Arc hook beat dims every bubble so the opening question reads first, before
    // the cloud starts moving.
    const dimFactor = state.arc && state.arc.dim ? 0.35 : 1;
    const baseOpacity = imprecise ? 0.3 : isProjected ? 0.45 : isAnchor ? 0.88 : 0.55;
    const itemStyle = {
      color,
      opacity: (faded ? Math.min(baseOpacity, GROUP_FADE_OPACITY) : baseOpacity) * dimFactor,
      borderColor: imprecise ? "#c05621" : isProjected ? color : isAnchor ? "#fff" : color,
      borderWidth: imprecise ? 1.6 : isProjected ? 2 : isAnchor ? 0.6 : 1.5,
      borderType: imprecise || isProjected ? "dashed" : "solid",
    };
    return {
      id: p.psgc,
      name: p.name,
      value: [p.x, p.y, p.pop, p.name, p.year, p.interp, p.island, p.extrap],
      xPrec: p.xPrec,
      yPrec: p.yPrec,
      notes: p.notes,
      // Size: 2020 Census population by default (the Gapminder 4th variable);
      // optional equal size for readers who find the area encoding noisy.
      // Region units carry no population, so they always render equal-size.
      symbolSize: state.sizeBy === "eq" || !p.pop ? EQUAL_SIZE_PX : sizeFor(p.pop),
      itemStyle,
      label: {
        show: showLabel,
        position: "right",
        formatter: p.name,
        color: isSel ? "#111" : "#555",
        fontWeight: isSel ? 600 : 400,
        fontSize: isSel ? 12 : 11,
        backgroundColor: isSel ? "rgba(255,255,255,0.85)" : "transparent",
        padding: isSel ? [2, 4] : 0,
        borderRadius: 3,
        distance: 6,
      },
    };
  });
}

// Pick the 3 most-moved provinces (largest absolute Y change between the first
// and last year that has data for them). Used to seed auto-trails on first
// visit so the trace effect is visible without requiring a click.
function autoTrailProvinces(story, data, n = 3) {
  if (AWARDS_INDICATORS.has(story.y)) return [];
  const movements = [];
  for (const psgc of Object.keys(unitsOf(story, data))) {
    let first = null;
    let last = null;
    for (const y of story.panel_years) {
      const yRow = data.indicatorRows[story.y][`${psgc}-${y}`];
      if (!yRow || yRow.value === null || yRow.value === undefined) continue;
      if (first === null) first = yRow.value;
      last = yRow.value;
    }
    if (first === null || last === null) continue;
    movements.push({ psgc, delta: Math.abs(last - first) });
  }
  movements.sort((a, b) => b.delta - a.delta);
  return movements.slice(0, n).map((m) => m.psgc);
}

function buildTrails(year, story, data, state) {
  // Selected provinces: bold trail. Auto-trail (only when nothing is selected):
  // faint trail for the 3 most-moved provinces, so the Gapminder trace effect
  // is visible without requiring a click.
  const trails = [];
  const autoTrails =
    state.sel.size === 0 ? autoTrailProvinces(story, data) : [];
  const psgcList = [...state.sel, ...autoTrails];

  for (const psgc of psgcList) {
    const isSel = state.sel.has(psgc);
    const pts = [];
    for (const y of story.panel_years) {
      if (y > year) break;
      const p = pointFor(psgc, y, story, data, state);
      if (p) pts.push([p.x, p.y]);
    }
    if (pts.length < 2) continue;
    const info = unitsOf(story, data)[psgc];
    if (!info) continue;
    const color = PALETTE[info.island_group] || "#999";
    // Trails of filtered-out island groups fade with their bubbles.
    const fadeMul = groupFaded(state, info.island_group) ? 0.2 : 1;
    const lineOpacity = (isSel ? 0.7 : 0.32) * fadeMul;
    const dotOpacity = (isSel ? 0.9 : 0.5) * fadeMul;
    trails.push({
      type: "line",
      name: `trail_${psgc}`,
      data: pts,
      // Small dot at each year the bubble has data for. Gapminder signature.
      symbol: "circle",
      symbolSize: isSel ? 4 : 3,
      showSymbol: true,
      // Straight segments between true measured points. Smoothing overshoots
      // when X swings year-to-year (e.g. spend volatility) and creates loops
      // that misrepresent the path.
      smooth: false,
      lineStyle: { color, width: isSel ? 2 : 1.2, opacity: lineOpacity },
      itemStyle: { color, opacity: dotOpacity, borderWidth: 0 },
      tooltip: { show: false },
      animationDurationUpdate: 600,
      z: isSel ? 2 : 1,
    });
  }
  return trails;
}

// 95% CI whiskers for selected provinces at the current year (bubble chart only).
// A vertical bar when the Y axis carries precision, horizontal when X does. Only
// the survey anchor years have precision, so most years draw nothing -- which is
// itself honest: PSA only measured those years.
function ciWhisker(id, pts, color) {
  return {
    id,
    type: "line",
    name: id,
    data: pts,
    symbol: "none",
    lineStyle: { color, width: 1.5, opacity: 0.7 },
    tooltip: { show: false },
    silent: true,
    z: 3,
    animationDurationUpdate: 300,
  };
}

function buildErrorBars(year, story, data, state) {
  const out = new Map();
  for (const psgc of state.sel) {
    const p = pointFor(psgc, year, story, data, state);
    if (!p) continue;
    const color = PALETTE[p.island] || "#999";
    if (p.yPrec && p.yPrec.ci_lo != null) {
      out.set(
        `err_y_${psgc}`,
        ciWhisker(`err_y_${psgc}`, [[p.x, p.yPrec.ci_lo], [p.x, p.yPrec.ci_hi]], color),
      );
    }
    if (p.xPrec && p.xPrec.ci_lo != null) {
      out.set(
        `err_x_${psgc}`,
        ciWhisker(`err_x_${psgc}`, [[p.xPrec.ci_lo, p.y], [p.xPrec.ci_hi, p.y]], color),
      );
    }
  }
  return out;
}

function rowBasis(id, row, state) {
  if (row.extrap) return state.extrapolate ? "projected" : "held";
  if (row.interp || row.estimate) return "interpolated";
  if (id === "population" && row.official === false) return "held";
  if (AWARDS_INDICATORS.has(id) || ["gdp_per_capita", "poverty_change_pp", "region_cpi_yoy_pct", "cpi_yoy_pct"].includes(id)) return "derived";
  return "published";
}

function rowNote(id, row, state) {
  const notes = [];
  const basis = rowBasis(id, row, state);
  if (["interpolated", "held", "projected"].includes(basis)) notes.push(basis + " estimate");
  if (row.source_small_sample_warning) notes.push("small sample");
  if (row.source_revision_markers?.length) notes.push("revised " + row.source_revision_markers.join(", "));
  if (row.cv > CV_UNRELIABLE) notes.push("high uncertainty");
  if (row.observed_years < row.window_years) notes.push("only " + row.observed_years + " of " + row.window_years + " years observed");
  return notes.length ? shortAxisName(id, state) + " · " + notes.join(", ") : "";
}

function unitFor(indicatorId, state) {
  if (DEFLATABLE_INDICATORS.has(indicatorId)) {
    return state.deflate ? "PHP per person (2018-real)" : "PHP per person (nominal)";
  }
  if (indicatorId === "gdp_per_capita") return "PHP per person (constant 2018)";
  if (PERCENT_IDS.has(indicatorId)) return "%";
  if (indicatorId === "population") return "people";
  if (indicatorId === "poverty_poor_families") return "thousand families";
  if (indicatorId === "dpwh_spend_per_capita_cum") {
    return "PHP per person, cumulative 2014-2023, nominal";
  }
  if (indicatorId === "poverty_change_pp") {
    return "Poverty change 2018 to 2023, percentage points; negative means poverty fell";
  }
  return "";
}

function formatValue(v, indicatorId) {
  if (v == null) return "Unavailable";
  if (indicatorId === "poverty_poor_families") return v.toFixed(2) + " thousand";
  if (PERCENT_IDS.has(indicatorId)) {
    return `${PCT.format(v)}%`;
  }
  if (indicatorId === "poverty_change_pp") {
    const sign = v >= 0 ? "+" : "";
    return `${sign}${PCT.format(v)} pp`;
  }
  if (indicatorId === "population") return COUNT.format(v);
  return PHP.format(v);
}

// ---------- live correlation for custom picker pairs ----------
// Port of etl/build.py's _rank/_pearson/_spearman/_permutation_p/_strength_word
// so the ~40 picker pairs get the same computed finding the presets ship with.
// The permutation p uses 1,000 shuffles client-side (the ETL uses 10,000) with a
// deterministic PRNG seeded from (x, y, year) so repeated renders agree.

// Fractional (average-of-ties) ranks, 1-based. Mirrors build.py _rank.
function rankValues(vals) {
  const order = [...vals.keys()].sort((a, b) => vals[a] - vals[b]);
  const ranks = new Array(vals.length).fill(0);
  let i = 0;
  while (i < vals.length) {
    let j = i;
    while (j + 1 < vals.length && vals[order[j + 1]] === vals[order[i]]) j += 1;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[order[k]] = avg;
    i = j + 1;
  }
  return ranks;
}

// Pearson correlation; null below 3 points or on a degenerate axis.
function pearsonOf(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx <= 0 || syy <= 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

function spearmanOf(xs, ys) {
  if (xs.length < 3) return null;
  return pearsonOf(rankValues(xs), rankValues(ys));
}

// Small deterministic PRNG so the permutation p is stable across renders.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFromString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Two-tailed permutation p-value: shuffle ys, recompute rho, count |rho| >= |obs|.
function permutationP(xs, ys, observedRho, rng, nPerm = 1000) {
  const ysCopy = [...ys];
  const absObs = Math.abs(observedRho);
  let count = 0;
  for (let p = 0; p < nPerm; p++) {
    // Fisher-Yates shuffle driven by the seeded PRNG.
    for (let i = ysCopy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = ysCopy[i];
      ysCopy[i] = ysCopy[j];
      ysCopy[j] = tmp;
    }
    const permRho = spearmanOf(xs, ysCopy);
    if (permRho !== null && Math.abs(permRho) >= absObs) count += 1;
  }
  return count / nPerm;
}

// Same thresholds as build.py _strength_word.
function strengthWord(rho) {
  const a = Math.abs(rho);
  if (a < 0.2) return "no clear";
  if (a < 0.4) return "a weak";
  if (a < 0.6) return "a moderate";
  if (a < 0.8) return "a strong";
  return "a very strong";
}

// Locale key for the strength bucket (locales/tl.json spells out each
// strength+direction pair in full to dodge interpolation grammar bugs).
function strengthKey(rho) {
  const a = Math.abs(rho);
  if (a < 0.2) return "none";
  if (a < 0.4) return "weak";
  if (a < 0.6) return "moderate";
  if (a < 0.8) return "strong";
  return "very_strong";
}

function formatPValue(p) {
  if (p < 0.001) return "p < 0.001";
  return `p = ${p.toFixed(3)}`;
}

// Localized indicator display name (TL dict carries indicators.<id>; English
// falls through to the indicators.json name).
function indicatorName(indicatorId, data) {
  const meta = (data.indicators || {})[indicatorId] || {};
  return t(`indicators.${indicatorId}`, meta.name || indicatorId);
}

// One finding sentence from its computed components. The numbers (rho, p, n,
// year) are interpolated identically in both languages; only the surrounding
// template is translated. Mirrors the ETL's English sentence shape.
function findingSentence({ year, n, xName, yName, rho, pValue }) {
  const rhoTxt = `${rho >= 0 ? "+" : ""}${rho.toFixed(2)}`;
  const pTxt = formatPValue(pValue);
  const direction = rho < 0 ? "negative" : "positive";
  const tpl = t("finding.template", null);
  const strength = t(`finding.strength.${strengthKey(rho)}_${direction}`, null);
  if (tpl && strength) {
    return tFill(tpl, { year, n, x: xName, y: yName, rho: rhoTxt, p: pTxt, strength });
  }
  return (
    `In ${year}, across ${n} areas, the rank correlation between ` +
    `${xName} and ${yName} is rho = ${rhoTxt} ` +
    `(${pTxt}), showing ${strengthWord(rho)} ${direction} link.`
  );
}

// The standard finding caveat: correlation-not-causation, plus the awards
// disclaimer whenever an award-based spend indicator sits on either axis.
function findingCaveat(xId, yId) {
  let caveat = t("finding.caveat_corr", "Correlation, not causation.");
  if (AWARDS_INDICATORS.has(xId) || AWARDS_INDICATORS.has(yId)) {
    caveat +=
      " " +
      t(
        "finding.caveat_awards",
        "Spend here is PhilGEPS contract awards (money committed), not " +
          "verified disbursement or built outcomes.",
      );
  }
  return caveat;
}

// Live finding for a custom (non-preset) pair at the displayed year. Cached per
// (x, y, year, currency, projection) so autoplay never recomputes a frame.
const _liveFindingCache = new Map();
function computeLiveFinding(view, data, state) {
  const key = `${view.x}|${view.y}|${state.year}|${state.deflate ? "r" : "n"}|${
    state.extrapolate ? "e" : ""
  }|${LANG}`;
  if (_liveFindingCache.has(key)) return _liveFindingCache.get(key);
  const xs = [];
  const ys = [];
  for (const psgc of Object.keys(unitsOf(view, data))) {
    const p = pointFor(psgc, state.year, view, data, state);
    if (p && p.x !== null && p.y !== null) {
      xs.push(p.x);
      ys.push(p.y);
    }
  }
  let out = null;
  const rho = spearmanOf(xs, ys);
  if (rho !== null) {
    const rng = mulberry32(seedFromString(`${view.x}|${view.y}|${state.year}`));
    const pVal = permutationP(xs, ys, rho, rng);
    const sentence = findingSentence({
      year: state.year,
      n: xs.length,
      xName: indicatorName(view.x, data),
      yName: indicatorName(view.y, data),
      rho,
      pValue: pVal,
    });
    out = { rho, pValue: pVal, n: xs.length, sentence, caveat: findingCaveat(view.x, view.y) };
  }
  _liveFindingCache.set(key, out);
  return out;
}

function shortAxisName(indicatorId, state) {
  if (Object.hasOwn(EXTRA_NAMES, indicatorId)) return EXTRA_NAMES[indicatorId];
  if (indicatorId === "dpwh_spend_per_capita") {
    return state.deflate
      ? "DPWH awards per person, PHP 2018-real"
      : "DPWH awards per person, PHP nominal";
  }
  if (indicatorId === "all_spend_per_capita") {
    return state.deflate
      ? "All gov awards per person, PHP 2018-real"
      : "All gov awards per person, PHP nominal";
  }
  if (indicatorId === "doh_spend_per_capita") {
    return state.deflate
      ? "DOH awards per person, PHP 2018-real"
      : "DOH awards per person, PHP nominal";
  }
  if (indicatorId === "infra_spend_per_capita") {
    return state.deflate
      ? "Infra awards per person, PHP 2018-real"
      : "Infra awards per person, PHP nominal";
  }
  if (indicatorId === "gdp_per_capita") return "Per capita GDP, PHP (constant 2018)";
  if (indicatorId === "poverty") return "Poverty incidence among families (%)";
  if (indicatorId === "dpwh_share_pct") return "DPWH share of attributable awards (%)";
  if (indicatorId === "population") return "Population (people)";
  if (indicatorId === "poverty_change_pp") return "Poverty change 2018 to 2023 (pp)";
  if (indicatorId === "cpi_yoy_pct") return "National CPI year-on-year (%)";
  if (indicatorId === "dpwh_spend_per_capita_cum") {
    return "Cumulative DPWH awards per person 2014-2023, PHP nominal";
  }
  return indicatorId;
}

// Subtitle for the canvas axis (unit + caveat). The indicator name itself is
// rendered as an HTML pill overlaid on the chart by attachAxisInfoButtons.
function shortAxisCaption(indicatorId, state) {
  if (indicatorId === "dpwh_spend_per_capita" || indicatorId === "all_spend_per_capita" ||
      indicatorId === "doh_spend_per_capita" || indicatorId === "infra_spend_per_capita") {
    return state.deflate ? "PHP per person, 2018-real" : "PHP per person, nominal";
  }
  if (indicatorId === "gdp_per_capita") return "PHP per person, constant 2018 prices";
  if (indicatorId === "poverty") return "percent of families below poverty line";
  if (indicatorId === "dpwh_share_pct") return "percent of attributable contract awards";
  if (indicatorId === "population") return "people, 2020 and 2024 census anchors";
  if (Object.hasOwn(EXTRA_NAMES, indicatorId)) return EXTRA_NAMES[indicatorId];
  if (indicatorId === "poverty_change_pp") {
    return "percentage points, 2023 minus 2018; negative means poverty fell";
  }
  if (indicatorId === "cpi_yoy_pct") return "percent, national series only";
  if (indicatorId === "dpwh_spend_per_capita_cum") {
    return "PHP per person, cumulative 2014-2023, nominal";
  }
  return "";
}

// One tooltip line for a 95% CI + CV on a given axis, or "" if no precision.
// Uses "to" (not an en/em dash) for the range per the project copy rules.
function ciTooltipLine(label, prec, indicatorId) {
  if (!prec || prec.ci_lo === undefined || prec.ci_lo === null) return "";
  const lo = formatValue(prec.ci_lo, indicatorId);
  const hi = formatValue(prec.ci_hi, indicatorId);
  const cvTxt = prec.cv != null ? ` (CV ${PCT.format(prec.cv)}%)` : "";
  const warn =
    prec.cv != null && prec.cv > CV_UNRELIABLE
      ? ' <span style="color:#a13b2d;font-weight:600">imprecise</span>'
      : "";
  return (
    `<div style="color:#595959;font-size:11px">${escapeHtml(label)} 95% CI: ` +
    `${escapeHtml(lo)} to ${escapeHtml(hi)}${escapeHtml(cvTxt)}${warn}</div>`
  );
}

const IS_TOUCH =
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(hover: none)").matches;

// Round a bound outward to 2 significant figures so the boundary tick a locked
// axis draws reads as a clean number ("110", "71k"), not a float dump.
function floorSig(v) {
  if (v === 0) return 0;
  if (v < 0) return -ceilSig(-v);
  const p = Math.pow(10, Math.floor(Math.log10(v)) - 1);
  return Math.floor(v / p) * p;
}
function ceilSig(v) {
  if (v === 0) return 0;
  if (v < 0) return -floorSig(-v);
  const p = Math.pow(10, Math.floor(Math.log10(v)) - 1);
  return Math.ceil(v / p) * p;
}

// Locked axis bounds for a value axis: the indicator's global cross-year extent
// plus a small pad, so axes hold still while the timeline plays (the Gapminder
// behavior) instead of silently rescaling each frame. Log axes need a positive
// min; diverging indicators keep their real negative floor.
function lockedAxisBounds(indicatorId, data, state, { log = false, diverging = false } = {}) {
  const ext = globalExtent(indicatorId, data, state);
  if (log) {
    // Multiplicative pad on a log axis; bail to autoscale if the data isn't positive.
    if (ext.min <= 0) return { min: undefined, max: ceilSig(ext.max * 1.05) };
    return { min: floorSig(ext.min / 1.15), max: ceilSig(ext.max * 1.05) };
  }
  if (diverging) {
    const pad = (ext.max - ext.min) * 0.05;
    return { min: floorSig(ext.min - pad), max: ceilSig(ext.max + pad) };
  }
  return { min: 0, max: ceilSig(ext.max * 1.02) };
}

function baseOption(story, data, state) {
  const xIndicator = story.x;
  const yIndicator = story.y;
  const logX = state.logX;
  // A published zero still needs a mark, including rounded severity values.
  const xMin = globalExtent(xIndicator, data, state).min;
  const xDiverging = xMin < 0;
  const yDiverging = globalExtent(yIndicator, data, state).min < 0;
  const effLogX = logX && xMin > 0;
  // Cross-year axis lock (Gapminder behavior): both axes hold the indicator's
  // global extent across every panel year, so bubbles move against a fixed frame
  // while the timeline plays instead of the axes rescaling per year.
  const xBounds = lockedAxisBounds(xIndicator, data, state, {
    log: effLogX,
    diverging: xDiverging,
  });
  const yBounds = lockedAxisBounds(yIndicator, data, state, { diverging: yDiverging });
  return {
    // The X picker and unit caption sit below the ticks. Timeline controls
    // sit outside the canvas and work across chart types.
    grid: { left: 60, right: 28, top: 56, bottom: 115 },
    xAxis: {
      type: effLogX ? "log" : "value",
      // Indicator name lives in the HTML picker pill ABOVE this caption.
      // nameGap places this italic caption far enough below the axis to sit
      // under the pill, not on top of it.
      name: shortAxisCaption(xIndicator, state) + (effLogX ? " · log scale" : " · linear"),
      nameLocation: "middle",
      nameGap: 100,
      nameTextStyle: { fontSize: 11, color: "#6b6b6b", fontStyle: "italic" },
      // Diverging indicator: no 0-floor (it would clip the negatives). Bounds are
      // the locked cross-year extent so the frame holds during play.
      min: xBounds.min,
      max: xBounds.max,
      scale: xDiverging,
      axisLine: { lineStyle: { color: "#ccc" } },
      axisTick: { show: false },
      splitLine: { show: true, lineStyle: { color: "#f0f0f0" } },
      axisLabel: {
        color: "#595959",
        // The locked extent draws a boundary tick at the global min; on narrow
        // screens it can land next to a decade tick, so drop whichever collides.
        hideOverlap: true,
        formatter: (v) => {
          if (xIndicator === "poverty_change_pp") return TICK.format(v) + " pp";
          if (PERCENT_IDS.has(xIndicator)) {
            return TICK.format(v) + "%";
          }
          if (v >= 1_000_000) return (v / 1_000_000).toFixed(1) + "M";
          if (v >= 1000) return (v / 1000).toFixed(0) + "k";
          return v.toString();
        },
      },
    },
    yAxis: {
      type: "value",
      // Y indicator name lives in the HTML picker pill at top-left of the chart.
      // We deliberately don't put a canvas Y axis name here; it overlaps the
      // tick labels at the chart's left edge and the pill already names it.
      name: "",
      nameLocation: "middle",
      nameGap: 0,
      nameTextStyle: { fontSize: 0 },
      min: yBounds.min,
      max: yIndicator === "poverty" ? 80 : yBounds.max,
      scale: yDiverging,
      axisLine: { lineStyle: { color: "#ccc" } },
      axisTick: { show: false },
      splitLine: { show: true, lineStyle: { color: "#f0f0f0" } },
      axisLabel: {
        color: "#595959",
        formatter: (v) => {
          if (yIndicator === "poverty_change_pp") return TICK.format(v) + " pp";
          if (PERCENT_IDS.has(yIndicator)) {
            return TICK.format(v) + "%";
          }
          if (v >= 1_000_000) return (v / 1_000_000).toFixed(1) + "M";
          if (v >= 1000) return (v / 1000).toFixed(0) + "k";
          return v.toString();
        },
      },
    },
    // Inside-type zoom on the bubble cloud only: at phone widths the log-X cloud
    // still overlaps heavily in the low band, so pinch (touch) or Ctrl+scroll
    // (desktop) zooms in. filterMode:none keeps every bubble alive (the window
    // moves, points are never dropped); plain drag and plain scroll are left
    // alone so the page still scrolls. Any re-render resets the window, which
    // doubles as the zoom-out affordance.
    dataZoom: [
      {
        type: "inside",
        xAxisIndex: 0,
        filterMode: "none",
        zoomOnMouseWheel: "ctrl",
        moveOnMouseMove: "ctrl",
        moveOnMouseWheel: false,
        preventDefaultMouseMove: false,
      },
      {
        type: "inside",
        yAxisIndex: 0,
        filterMode: "none",
        zoomOnMouseWheel: "ctrl",
        moveOnMouseMove: "ctrl",
        moveOnMouseWheel: false,
        preventDefaultMouseMove: false,
      },
    ],
    tooltip: {
      trigger: "item",
      // On touch devices ECharts' default 'mousemove|click' fires on the synthetic
      // mouseleave of the first tap and dismisses immediately. 'click' keeps the
      // tooltip visible until the next click anywhere.
      triggerOn: IS_TOUCH ? "click" : "mousemove|click",
      enterable: false,
      backgroundColor: "rgba(255,255,255,0.97)",
      borderColor: "#ddd",
      textStyle: { color: "#111" },
      formatter: (p) => {
        if (!p.value || p.value.length < 8) return "";
        const [x, y, pop, name, year, interp, island, extrap] = p.value;
        const color = PALETTE[island] || "#999";
        const swatch = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${color};margin-right:6px;vertical-align:middle"></span>`;
        let noteHtml = (p.data?.notes || []).map(note =>
          `<div style="color:#595959;font-size:12px">${escapeHtml(note)}</div>`).join("");
        if (extrap || interp) {
          // The 2018-2021 interpolation spans the pandemic; flag the two years
          // where a straight line is least likely to match what really happened.
          if (interp && (year === 2019 || year === 2020)) {
            noteHtml +=
              `<div style="color:#595959;font-size:11px;margin-top:2px">` +
              `2019-2020 values are linear estimates across the COVID years. ` +
              `The true path was likely not linear.</div>`;
          }
        }
        const xPrec = p.data && p.data.xPrec;
        const yPrec = p.data && p.data.yPrec;
        return (
          `<div style="font-weight:600;margin-bottom:4px">${swatch}${escapeHtml(name)} · ${year}</div>` +
          `<div style="color:#595959;font-size:11px;margin-bottom:6px">${escapeHtml(ISLAND_LABEL[island] || island)}</div>` +
          `<div>${escapeHtml(shortAxisName(xIndicator, state))}: <b>${escapeHtml(formatValue(x, xIndicator))}</b></div>` +
          ciTooltipLine(shortAxisName(xIndicator, state), xPrec, xIndicator) +
          `<div>${escapeHtml(shortAxisName(yIndicator, state))}: <b>${escapeHtml(formatValue(y, yIndicator))}</b></div>` +
          ciTooltipLine(shortAxisName(yIndicator, state), yPrec, yIndicator) +
          (pop ? `<div>Population (2020 Census): ${escapeHtml(COUNT.format(pop))}</div>` : "") +
          noteHtml
        );
      },
    },
    animationDurationUpdate: 700,
    animationEasingUpdate: "cubicInOut",
  };
}

function buildCompareSeries(story, data, state) {
  if (!state.compareYear || !story.panel_years.includes(state.compareYear)) return null;
  if (state.compareYear === state.year) return null;
  const rows = buildSeriesData(state.compareYear, story, data, state);
  // Render compare bubbles as ghosts: no labels, lower opacity, distinct border.
  return {
    id: "compare",
    type: "scatter",
    z: 0,
    silent: true,
    data: rows.map((r) => ({
      ...r,
      label: { show: false },
      itemStyle: {
        ...r.itemStyle,
        opacity: 0.18,
        borderColor: r.itemStyle.color,
        borderWidth: 2,
      },
      // ECharts will tween between series with same id; force a new id so the
      // compare overlay does not migrate the live bubbles when state changes.
      id: `cmp_${r.id}`,
    })),
  };
}

function buildCompareConnectors(year, story, data, state) {
  if (!state.compareYear || !story.panel_years.includes(state.compareYear)) return [];
  if (state.compareYear === year) return [];
  const out = [];
  for (const psgc of Object.keys(unitsOf(story, data))) {
    const live = pointFor(psgc, year, story, data, state);
    const ghost = pointFor(psgc, state.compareYear, story, data, state);
    if (!live || !ghost) continue;
    const color = PALETTE[live.island] || "#999";
    out.push({
      id: `cmp_link_${psgc}`,
      type: "line",
      name: `compare_link_${psgc}`,
      data: [
        [ghost.x, ghost.y],
        [live.x, live.y],
      ],
      symbol: "none",
      lineStyle: { color, width: 1, opacity: 0.35, type: "dotted" },
      tooltip: { show: false },
      silent: true,
      z: 0,
      animationDurationUpdate: 600,
    });
  }
  return out;
}

function buildOption(view, data, state) {
  if (state.chartType === "line") return buildLineOption(view, data, state);
  if (state.chartType === "bar") return buildBarOption(view, data, state);
  if (state.chartType === "map") return buildMapOption(view, data, state);
  if (state.chartType === "panels") return buildPanelsOption(view, data, state);
  return buildBubbleOption(view, data, state);
}

// Lazily-loaded province polygons, registered with ECharts once on first map use.
let PROVINCE_GEO = null;
let _mapLoading = false;
function ensureProvinceMap(onReady, onFail) {
  if (PROVINCE_GEO) {
    onReady();
    return;
  }
  if (_mapLoading) return;
  _mapLoading = true;
  fetchJson("data/ph-provinces.geojson")
    .then((geo) => {
      PROVINCE_GEO = geo;
      echarts.registerMap("ph-provinces", geo);
      _mapLoading = false;
      onReady();
    })
    .catch((e) => {
      _mapLoading = false;
      console.error("province map failed to load", e);
      if (onFail) onFail();
    });
}

function buildMapOption(view, data, state) {
  const yId = view.y;
  const yMeta = data.indicators[yId] || {};

  const mapUnits = unitsOf(view, data);
  const rows = [];
  for (const psgc of Object.keys(mapUnits)) {
    const row = lookupRow(yId, psgc, state.year, data);
    const val = row ? plottedValue(yId, row, data, state) : null;
    const name = mapUnits[psgc].name;
    if (val === null || val === undefined) {
      rows.push({ name, value: null, psgc });
    } else {
      const prec = state.deflate && DEFLATABLE_INDICATORS.has(yId) ? null : precisionOf(row);
      const imprecise = prec && prec.cv != null && prec.cv > CV_UNRELIABLE;
      const faded = groupFaded(state, mapUnits[psgc].island_group);
      const itemStyle = {
        ...(imprecise
          ? { borderColor: "#c05621", borderWidth: 1.4, borderType: "dashed" }
          : {}),
        // Island-group filter: fade shapes outside the active groups.
        ...(faded ? { opacity: GROUP_FADE_OPACITY } : {}),
      };
      rows.push({
        name,
        value: val,
        psgc,
        selected: state.sel.has(psgc),
        prec,
        // Amber outline marks provinces whose estimate is too imprecise to trust.
        ...(imprecise || faded ? { itemStyle } : {}),
      });
    }
  }
  // Fixed global min/max across ALL years so a province's colour reflects real
  // change between years, not a scale that silently rescales each frame.
  const { min, max } = globalExtent(yId, data, state);

  // Single-hue sequential blue ramp (module-level RAMP, shared with the
  // color-by-Y-quantile bubble encoding). Poverty/subsistence (bounded %) map
  // fine on a continuous linear ramp; log-skewed spend/GDP get quantile bins so
  // they don't wash pale.
  let visualMap;
  if (yMeta.log_natural && max > min) {
    const breaks = globalQuantiles(yId, data, state, RAMP.length);
    const edges = [min, ...breaks, max];
    const pieces = [];
    for (let i = 0; i < RAMP.length; i++) {
      const lo = edges[i];
      const hi = edges[i + 1];
      const bounds =
        i === 0 ? { lte: hi } : i === RAMP.length - 1 ? { gt: lo } : { gt: lo, lte: hi };
      pieces.push({
        ...bounds,
        color: RAMP[i],
        label: `${formatValue(lo, yId)} to ${formatValue(hi, yId)}`,
      });
    }
    visualMap = {
      type: "piecewise",
      pieces,
      right: 16,
      top: "middle",
      itemWidth: 14,
      itemHeight: 14,
      textStyle: { color: "#595959", fontSize: 11 },
    };
  } else {
    visualMap = {
      min,
      max,
      calculable: true,
      // Right edge, vertically centered: clear of the play button (bottom-left),
      // the indicator picker (top-left), and the title (top-center).
      right: 16,
      top: "middle",
      orient: "vertical",
      itemHeight: 140,
      text: [formatValue(max, yId), formatValue(min, yId)],
      inRange: { color: RAMP },
      textStyle: { color: "#595959", fontSize: 11 },
    };
  }

  return {
    // Faint year watermark (like bubble mode). The indicator name lives in the
    // picker pill top-left, so a centered title here would just collide with it
    // on narrow screens, so the watermark carries the year without overlapping.
    title: {
      text: `${state.year}`,
      left: "center",
      top: "middle",
      textStyle: { fontSize: 64, fontWeight: 700, color: "rgba(0,0,0,0.07)" },
    },
    tooltip: {
      trigger: "item",
      backgroundColor: "rgba(255,255,255,0.97)",
      borderColor: "#ddd",
      textStyle: { color: "#111" },
      formatter: (p) => {
        const v = p.data && p.data.value;
        const vs =
          v === null || v === undefined ? "no data" : escapeHtml(formatValue(v, yId));
        const prec = p.data && p.data.prec;
        return (
          `<div style="font-weight:600">${escapeHtml(p.name)}</div>` +
          `<div>${escapeHtml(yMeta.name || yId)}: <b>${vs}</b></div>` +
          ciTooltipLine(yMeta.name || yId, prec, yId)
        );
      },
    },
    visualMap,
    series: [
      {
        id: "map",
        type: "map",
        map: "ph-provinces",
        nameProperty: "name",
        roam: "scale", // pinch-zoom only; single-finger drag must scroll the page
        // Fit the (tall) archipelago inside the container instead of sizing by
        // width. Nudged left so the legend has the right margin to itself.
        layoutCenter: ["44%", "50%"],
        layoutSize: "100%",
        scaleLimit: { min: 1, max: 8 },
        selectedMode: "multiple",
        data: rows,
        itemStyle: { areaColor: "#eee", borderColor: "#fff", borderWidth: 0.5 },
        emphasis: { label: { show: false }, itemStyle: { areaColor: "#f6c453" } },
        select: {
          label: { show: false },
          itemStyle: { borderColor: "#111", borderWidth: 1.5, areaColor: null },
        },
      },
    ],
  };
}

// Median X/Y across all provinces at a given year. Used to anchor the arc's
// "high spend, still high poverty" quadrant shade to the real upper-right cell
// (the same median split the finding box reports), rather than a guessed pixel.
function medianXYForYear(year, story, data, state) {
  const xs = [];
  const ys = [];
  for (const psgc of Object.keys(unitsOf(story, data))) {
    const p = pointFor(psgc, year, story, data, state);
    if (p && p.x != null && p.y != null) {
      xs.push(p.x);
      ys.push(p.y);
    }
  }
  if (xs.length < 4) return null;
  const med = (arr) => {
    const s = [...arr].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  return { mx: med(xs), my: med(ys) };
}

// On-chart narration block for the guided arc. Styled like a small editorial
// callout (serif headline + sans sub-line) so it reads as voice, not chrome.
// Placement is responsive: on phones every beat sits centered in the sparse
// upper band (clear of the dense low-poverty cloud and the bottom controls); on
// wide screens each beat names its own empty corner via annotation.pos.
function arcAnnotationBlock(annotation) {
  const SERIF = "Georgia, 'Times New Roman', serif";
  const SANS =
    "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif";
  const narrow = window.innerWidth < 700;
  const pos = annotation.pos || "lowerLeft";
  let left;
  let top;
  let boxW;
  if (narrow) {
    left = "center";
    top = pos === "center" ? "30%" : "13%";
    boxW = Math.min(window.innerWidth - 52, 320);
  } else {
    boxW = pos === "center" ? 470 : 380;
    left = pos === "center" ? "center" : pos === "lowerRight" ? undefined : 78;
    const POS_TOP = { center: "40%", upperLeft: "13%", lowerLeft: "60%", lowerRight: "60%" };
    top = POS_TOP[pos] || "60%";
  }
  const big = pos === "center" && !narrow;
  const block = {
    text: annotation.text,
    subtext: annotation.sub || "",
    left,
    top,
    textAlign: "left",
    textStyle: {
      fontFamily: SERIF,
      fontSize: narrow ? 15 : big ? 21 : 17,
      fontWeight: 700,
      color: annotation.color || "#111",
      width: boxW,
      overflow: "break",
      lineHeight: narrow ? 20 : big ? 28 : 23,
    },
    subtextStyle: {
      fontFamily: SANS,
      fontSize: narrow ? 12 : 13,
      fontWeight: 500,
      color: "#333",
      width: boxW,
      overflow: "break",
      lineHeight: narrow ? 16 : 18,
    },
    backgroundColor: "rgba(255,255,255,0.94)",
    borderColor: annotation.color || "#e6e6e6",
    borderWidth: 1.5,
    borderRadius: 6,
    padding: [10, 14],
    itemGap: 6,
    z: 60,
  };
  // lowerRight anchors to the right edge instead of a left offset.
  if (!narrow && pos === "lowerRight") block.right = 36;
  return block;
}

function buildBubbleOption(story, data, state) {
  const years = story.panel_years;
  // Pre-compute the full trail set so base-option stubs and per-step series
  // agree on which series IDs exist. Auto-trails are added only when nothing
  // is user-selected; otherwise the chart focuses on the user's pick.
  const autoTrails =
    state.sel.size === 0 ? autoTrailProvinces(story, data) : [];
  const trailIds = [...state.sel, ...autoTrails];
  // CI whisker ids: two per selected province (x + y); empty on non-anchor years.
  const errIds = [];
  for (const psgc of state.sel) errIds.push(`err_y_${psgc}`, `err_x_${psgc}`);
  const compareSeries = buildCompareSeries(story, data, state);

  const xDeflatable = DEFLATABLE_INDICATORS.has(story.x);
  const yDeflatable = DEFLATABLE_INDICATORS.has(story.y);
  // Non-empty only when an axis carries the poverty indicator; gates the
  // "estimated, not surveyed" pill on years between PSA survey anchors.
  const povertyAnchorYears =
    story.x === "poverty" || story.y === "poverty" ? anchorYearsOf("poverty", data) : [];
  // For the base option we only need an empty stub per province for the connector
  // ids that may be active. Use union of every year's connectors so notMerge:true
  // re-attaches them on each step.
  const allConnectorIds = new Set();
  const stepOptions = years.map((year) => {
    const allTrails = buildTrails(year, story, data, state);
    const trailsByPsgc = new Map(
      allTrails.map((t) => [t.name.replace(/^trail_/, ""), t]),
    );
    const bubbleStep = { id: "bubbles", data: buildSeriesData(year, story, data, state) };
    // Arc reveal beat: shade the top-right cell (above the median on both axes) so
    // the "even high spenders stayed high-poverty" point is visible, not just
    // stated. Anchored to this year's real medians; the exact count lives in the
    // finding box, so the shade stays a qualitative pointer (no on-chart number).
    if (state.arc && state.arc.quadrant) {
      const med = medianXYForYear(year, story, data, state);
      if (med) {
        bubbleStep.markArea = {
          silent: true,
          itemStyle: { color: "rgba(197,48,48,0.07)" },
          label: { show: false },
          data: [[{ xAxis: med.mx, yAxis: med.my }, { xAxis: "max", yAxis: "max" }]],
        };
      }
    }
    const stepSeries = [bubbleStep];
    for (const psgc of trailIds) {
      const t = trailsByPsgc.get(psgc);
      stepSeries.push(
        t || { id: `trail_${psgc}`, type: "line", data: [], symbol: "none" },
      );
    }
    if (compareSeries) {
      stepSeries.push({ id: "compare", data: compareSeries.data });
      const connectors = buildCompareConnectors(year, story, data, state);
      for (const c of connectors) {
        stepSeries.push(c);
        allConnectorIds.add(c.id);
      }
    }
    const errBars = buildErrorBars(year, story, data, state);
    for (const id of errIds) {
      stepSeries.push(errBars.get(id) || { id, type: "line", data: [], symbol: "none" });
    }
    const titleBlocks = [
      {
        text: compareSeries
          ? `${year} vs ${state.compareYear}`
          : povertyAnchorYears.length && !povertyAnchorYears.includes(year)
            ? tFill(t("controls.estimated_year", "{year} estimate"), { year })
            : String(year),
        right: 28,
        top: 55,
        textStyle: { fontSize: 24, fontWeight: 700, color: "rgba(0,0,0,0.16)" },
      },
    ];
    const deflateBannerShown =
      (xDeflatable || yDeflatable) && state.deflate && year < CPI_BASE_YEAR;
    if (deflateBannerShown) {
      titleBlocks.push({
        text:
          "Spend bubbles hidden for this year. PSA CPI 2018-base does not cover years before 2018. Switch to nominal pesos to see them.",
        right: 28,
        top: 84,
        textStyle: {
          width: 170,
          overflow: "break",
          fontSize: 12,
          fontWeight: 500,
          color: "#a13b2d",
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif",
        },
        backgroundColor: "rgba(252, 239, 234, 0.95)",
        borderColor: "#e6c0b5",
        borderWidth: 1,
        borderRadius: 4,
        padding: [4, 10],
      });
    }
    if (state.arc && state.arc.annotation) {
      titleBlocks.push(arcAnnotationBlock(state.arc.annotation));
    }
    return {
      series: stepSeries,
      title: titleBlocks,
    };
  });

  const baseTrailStubs = trailIds.map((psgc) => ({
    id: `trail_${psgc}`,
    type: "line",
    data: [],
    symbol: "none",
    smooth: true,
    lineStyle: {
      color: PALETTE[unitsOf(story, data)[psgc]?.island_group] || "#999",
      width: 1.5,
      opacity: 0.45,
    },
    tooltip: { show: false },
    animationDurationUpdate: 600,
    z: 1,
  }));

  return {
    baseOption: {
      ...baseOption(story, data, state),
      timeline: {
        show: false,
        axisType: "category",
        data: years,
        currentIndex: Math.max(0, years.indexOf(state.year)),
        autoPlay: false,
        playInterval: years.length <= 3 ? 1400 : 1000,
        loop: false,
      },
      series: [
        {
          id: "bubbles",
          type: "scatter",
          data: [],
          emphasis: {
            focus: "self",
            scale: 1.2,
            label: { show: true, color: "#111", fontWeight: 600 },
          },
        },
        ...baseTrailStubs,
        ...errIds.map((id) => ({
          id,
          type: "line",
          data: [],
          symbol: "none",
          silent: true,
          z: 3,
        })),
        ...(compareSeries ? [{ id: "compare", type: "scatter", data: [], silent: true, z: 0 }] : []),
        ...[...allConnectorIds].map((id) => ({
          id,
          type: "line",
          data: [],
          symbol: "none",
          silent: true,
          z: 0,
        })),
      ],
    },
    options: stepOptions,
  };
}

// ---------- line chart (Y indicator over time, multi-province) ----------

function buildLineOption(view, data, state) {
  const years = view.panel_years;
  const yId = view.y;
  const yMeta = data.indicators[yId] || {};

  // Highlight selected + auto-trail. Other provinces are faded background context.
  const auto =
    state.sel.size === 0 ? new Set(autoTrailProvinces(view, data)) : new Set();
  const highlighted = new Set([...state.sel, ...auto]);

  const series = [];
  const lineUnits = unitsOf(view, data);
  for (const psgc of Object.keys(lineUnits)) {
    const info = lineUnits[psgc];
    const color = PALETTE[info.island_group] || "#999";
    const pts = [];
    for (const y of years) {
      const row = lookupRow(yId, psgc, y, data);
      if (!row) {
        pts.push(null);
        continue;
      }
      const val = plottedValue(yId, row, data, state);
      pts.push(val === null ? null : val);
    }
    // Drop provinces with no data for this indicator at all.
    if (pts.every((v) => v === null)) continue;
    const isHi = highlighted.has(psgc);
    // Island-group filter: lines outside the active groups fade to ghosts.
    const fadeMul = groupFaded(state, info.island_group) ? 0.2 : 1;
    series.push({
      id: `line_${psgc}`,
      name: info.name,
      type: "line",
      data: pts.map((v, i) => [years[i], v]),
      symbol: isHi ? "circle" : "none",
      symbolSize: isHi ? 5 : 0,
      smooth: false,
      lineStyle: {
        color,
        width: isHi ? 2.2 : 1,
        opacity: (isHi ? 0.85 : 0.26) * fadeMul,
      },
      itemStyle: { color, opacity: (isHi ? 0.95 : 0.4) * fadeMul },
      emphasis: {
        focus: "series",
        lineStyle: { width: 3, opacity: 1 },
      },
      endLabel: isHi && fadeMul === 1
        ? {
            show: true,
            formatter: info.name,
            color: "#111",
            fontSize: 11,
            fontWeight: 600,
            // A white text halo (not an opaque box) keeps labels legible over the
            // faint lines without one label's box hiding a neighbour's text when
            // two converge (e.g. Sulu over Lanao del Sur near 13% in 2023-24).
            textBorderColor: "#fff",
            textBorderWidth: 3,
          }
        : { show: false },
      z: isHi ? 2 : 1,
      // De-collide end labels: when two highlighted lines converge (e.g. Sulu and
      // Lanao del Sur both near 13% poverty in 2023-24) their end labels stack and
      // overprint. shiftY nudges overlapping labels apart vertically.
      labelLayout: isHi ? { moveOverlap: "shiftY", hideOverlap: false } : undefined,
    });
  }

  return {
    grid: { left: 62, right: window.innerWidth < 600 ? 38 : 120, top: 64, bottom: 60 },
    xAxis: {
      type: "value",
      min: years[0],
      max: years.at(-1),
      minInterval: 1,
      axisPointer: { snap: true },
      axisLine: { lineStyle: { color: "#ccc" } },
      axisTick: { show: false },
      axisLabel: { color: "#595959", formatter: value => String(value), hideOverlap: true },
      name: "Year",
      nameLocation: "middle",
      nameGap: 28,
      nameTextStyle: { fontSize: 11, color: "#6b6b6b", fontStyle: "italic" },
    },
    yAxis: {
      type: "value",
      name: shortAxisCaption(yId, state),
      nameLocation: "middle",
      nameGap: 56,
      nameTextStyle: { fontSize: 11, color: "#6b6b6b", fontStyle: "italic" },
      scale: yId === "poverty_change_pp",
      axisLabel: {
        color: "#595959",
        formatter: (v) => {
          if (yId === "poverty_change_pp") return TICK.format(v) + " pp";
          if (PERCENT_IDS.has(yId)) {
            return TICK.format(v) + "%";
          }
          if (v >= 1_000_000) return (v / 1_000_000).toFixed(1) + "M";
          if (v >= 1000) return (v / 1000).toFixed(0) + "k";
          return v.toString();
        },
      },
      splitLine: { show: true, lineStyle: { color: "#f0f0f0" } },
    },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: "#bbb" } },
      backgroundColor: "rgba(255,255,255,0.97)",
      borderColor: "#ddd",
      textStyle: { color: "#111", fontSize: 12 },
      formatter: (params) => {
        if (!Array.isArray(params) || !params.length) return "";
        const year = params[0].axisValue;
        const visible = params
          .map(p => ({ ...p, value: p.value?.[1] }))
          .filter(p => Number.isFinite(p.value))
          .sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity))
          .slice(0, 12);
        let html = `<div style="font-weight:600;margin-bottom:4px">${escapeHtml(String(year))}</div>`;
        for (const p of visible) {
          html += `<div><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${p.color};margin-right:6px;vertical-align:middle"></span>${escapeHtml(p.seriesName)}: <b>${escapeHtml(formatValue(p.value, yId))}</b></div>`;
        }
        if (params.length > visible.length) {
          html += `<div style="color:#6b6b6b;font-size:11px;margin-top:4px">... ${params.length - visible.length} more</div>`;
        }
        return html;
      },
    },
    title: {
      show: window.innerWidth >= 800,
      text: `${yMeta.name || yId} over time`,
      left: "center",
      top: 8,
      textStyle: { fontSize: 13, fontWeight: 600, color: "#444" },
    },
    series,
  };
}

// ---------- bar chart (Y indicator ranked at current year) ----------

function buildBarOption(view, data, state) {
  const yId = view.y;
  const yMeta = data.indicators[yId] || {};
  // On a phone the plot column is too narrow for the default ~5 percent ticks,
  // so they overprint into one smear. Ask for fewer and let ECharts hide any
  // that still collide.
  const narrow = window.innerWidth <= 520;

  // Collect (psgc, value) for the current year, drop null.
  const barUnits = unitsOf(view, data);
  const rows = [];
  for (const psgc of Object.keys(barUnits)) {
    const row = lookupRow(yId, psgc, state.year, data);
    if (!row) continue;
    const val = plottedValue(yId, row, data, state);
    if (val === null) continue;
    const prec = state.deflate && DEFLATABLE_INDICATORS.has(yId) ? null : precisionOf(row);
    rows.push({ psgc, name: barUnits[psgc].name, value: val,
      island: barUnits[psgc].island_group, prec });
  }
  rows.sort((a, b) => b.value - a.value);
  const precByName = new Map(rows.map((r) => [r.name, r.prec]));

  return {
    grid: { left: 170, right: 80, top: 48, bottom: 40 },
    xAxis: {
      type: "value",
      name: shortAxisCaption(yId, state),
      nameLocation: "middle",
      nameGap: 28,
      nameTextStyle: { fontSize: 11, color: "#6b6b6b", fontStyle: "italic" },
      scale: yId === "poverty_change_pp",
      splitNumber: narrow ? 3 : 5,
      axisLabel: {
        color: "#595959",
        hideOverlap: true,
        formatter: (v) => {
          if (yId === "poverty_change_pp") return TICK.format(v) + " pp";
          if (PERCENT_IDS.has(yId)) {
            return TICK.format(v) + "%";
          }
          if (v >= 1_000_000) return (v / 1_000_000).toFixed(1) + "M";
          if (v >= 1000) return (v / 1000).toFixed(0) + "k";
          return v.toString();
        },
      },
      splitLine: { show: true, lineStyle: { color: "#f0f0f0" } },
    },
    yAxis: {
      type: "category",
      data: rows.map((r) => r.name),
      inverse: true,
      axisLine: { lineStyle: { color: "#ccc" } },
      axisTick: { show: false },
      axisLabel: { color: "#444", fontSize: 11 },
    },
    title: {
      text: `${state.year}`,
      left: "center",
      top: "middle",
      textStyle: { fontSize: 64, fontWeight: 700, color: "rgba(0,0,0,0.07)" },
    },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      backgroundColor: "rgba(255,255,255,0.97)",
      borderColor: "#ddd",
      textStyle: { color: "#111" },
      formatter: (params) => {
        if (!Array.isArray(params) || !params.length) return "";
        const p = params[0];
        return `<div style="font-weight:600">${escapeHtml(p.name)}</div>` +
          `<div>${escapeHtml(yMeta.name || yId)}: <b>${escapeHtml(formatValue(p.value, yId))}</b></div>` +
          ciTooltipLine(yMeta.name || yId, precByName.get(p.name), yId);
      },
    },
    series: [
      {
        id: "ranks",
        type: "bar",
        data: rows.map((r) => ({
          value: r.value,
          itemStyle: {
            color: PALETTE[r.island] || "#999",
            // Island-group filter: bars outside the active groups fade.
            opacity: groupFaded(state, r.island) ? GROUP_FADE_OPACITY : 0.92,
          },
        })),
        // No fixed barWidth: let ECharts size bars to fit all 82 areas in
        // the column (a fixed 12px overflowed and clipped the bottom ~37).
        // Per-bar value labels are off (82 would overlap illegibly); the value
        // shows on hover via the axis tooltip, and bar length encodes it.
        label: { show: false },
        emphasis: {
          itemStyle: { opacity: 1 },
          label: {
            show: true,
            position: "right",
            distance: 4,
            color: "#444",
            fontSize: 11,
            formatter: (p) => formatValue(p.value, yId),
          },
        },
      },
    ],
  };
}

// ---------- side-by-side panels (A2: spend vs GDP, both against poverty) ----------

// The two fixed X indicators of the contrast. Y is always poverty (the view is
// only offered when poverty is on the Y axis).
const PANELS_LEFT_X = "dpwh_spend_per_capita";
const PANELS_RIGHT_X = "gdp_per_capita";

function horizontalMeasures(view, state) {
  return state.chartType === "panels" ? [PANELS_LEFT_X, PANELS_RIGHT_X] : [view.x];
}

// Years where BOTH panels have data: intersection of the poverty panel with the
// two X indicators' coverage.
function panelsYears(data) {
  const ids = [PANELS_LEFT_X, PANELS_RIGHT_X, "poverty"];
  let years = null;
  for (const id of ids) {
    const meta = data.indicators[id] || {};
    const set = new Set(meta.panel_years || []);
    years = years === null ? [...set] : years.filter((y) => set.has(y));
  }
  return (years || []).sort((a, b) => a - b);
}

// Rho for one panel at the displayed year. When a preset story computed its
// finding at this exact year and pair, reuse it (stories.json); otherwise compute
// live with the same Spearman + permutation machinery the custom picker uses.
function panelRho(xId, year, data, state) {
  const preset = (data.stories || []).find(
    (s) => s.x === xId && s.y === "poverty" && s.finding && s.finding.year === year,
  );
  if (preset && preset.finding.available && typeof preset.finding.spearman === "number") {
    return { rho: preset.finding.spearman, pValue: preset.finding.p_value };
  }
  const live = computeLiveFinding({ x: xId, y: "poverty" }, data, {
    ...state,
    year,
  });
  return live ? { rho: live.rho, pValue: live.pValue } : null;
}

function buildPanelsOption(view, data, state) {
  const stacked = window.matchMedia("(max-width: 700px)").matches;
  const panels = [
    { x: PANELS_LEFT_X, title: "DPWH awards per person" },
    { x: PANELS_RIGHT_X, title: "GDP per person" },
  ];

  // Shared Y range across both panels so the two clouds are read against the
  // same poverty scale (the whole point of the contrast).
  const grids = stacked
    ? [
        { left: 54, right: 30, top: "15%", height: "26%" },
        { left: 54, right: 30, top: "65%", height: "26%" },
      ]
    : [
        { left: 64, width: "37%", top: 78, bottom: 96 },
        { left: "57%", width: "37%", top: 78, bottom: 96 },
      ];

  const xAxes = [];
  const yAxes = [];
  const series = [];
  const titles = [
    // Faint year watermark between/above the panels so the year control reads.
    {
      text: `${state.year}`,
      left: "center",
      show: !stacked,
      top: 8,
      textStyle: { fontSize: 34, fontWeight: 700, color: "rgba(0,0,0,0.08)" },
    },
  ];

  panels.forEach((p, i) => {
    const xMeta = data.indicators[p.x] || {};
    const bounds = lockedAxisBounds(p.x, data, state, { log: true });
    xAxes.push({
      gridIndex: i,
      type: "log",
      min: bounds.min,
      max: bounds.max,
      name: stacked ? "" : `${xMeta.name || p.x} · log scale`,
      nameLocation: "middle",
      nameGap: 26,
      nameTextStyle: { fontSize: 11, color: "#6b6b6b", fontStyle: "italic" },
      axisLine: { lineStyle: { color: "#ccc" } },
      axisTick: { show: false },
      splitLine: { show: true, lineStyle: { color: "#f0f0f0" } },
      axisLabel: {
        color: "#595959",
        margin: stacked ? 15 : 8,
        hideOverlap: true,
        formatter: (v) => {
          if (v >= 1_000_000) return (v / 1_000_000).toFixed(1) + "M";
          if (v >= 1000) return (v / 1000).toFixed(0) + "k";
          return v.toString();
        },
      },
    });
    yAxes.push({
      gridIndex: i,
      type: "value",
      min: 0,
      max: 80,
      name: stacked ? "Poverty (%)" : i === 0 ? "poverty incidence (%)" : "",
      nameLocation: "middle",
      nameGap: 38,
      nameTextStyle: { fontSize: 11, color: "#6b6b6b", fontStyle: "italic" },
      axisLine: { lineStyle: { color: "#ccc" } },
      axisTick: { show: false },
      splitLine: { show: true, lineStyle: { color: "#f0f0f0" } },
      axisLabel: { color: "#595959", formatter: (v) => TICK.format(v) + "%" },
    });
    // Reuse the bubble builder with a pseudo-story carrying this panel's axes.
    const pseudo = { ...view, x: p.x, y: "poverty" };
    const rows = buildSeriesData(state.year, pseudo, data, state).map((r) => ({
      ...r,
      id: `p${i}_${r.id}`,
      // Two side-by-side half-width grids: outlier labels overflow, keep only
      // user-selected labels.
      label: { ...r.label, show: state.sel.has(r.id) },
    }));
    series.push({
      id: `panel_${i}`,
      type: "scatter",
      xAxisIndex: i,
      yAxisIndex: i,
      data: rows,
      emphasis: { focus: "self", scale: 1.2 },
    });
    const rhoInfo = panelRho(p.x, state.year, data, state);
    const rhoTxt = rhoInfo
      ? `rho = ${rhoInfo.rho >= 0 ? "+" : ""}${rhoInfo.rho.toFixed(2)}` +
        (rhoInfo.pValue != null ? ` (${formatPValue(rhoInfo.pValue)})` : "")
      : "rho unavailable";
    titles.push({
      text: stacked
        ? `${p.title} (${i === 0 && !state.deflate ? "current" : "2018"} PHP)`
        : p.title,
      subtext: `${state.year} · ${rhoTxt}${stacked ? " · log scale" : ""}`,
      itemGap: 4,
      left: stacked ? "center" : i === 0 ? "21%" : "71%",
      top: stacked ? (i === 0 ? 0 : "50%") : 30,
      // left:"center" already centers the block; adding textAlign would shift
      // it half a width left. Only the percent-anchored desktop titles need it.
      ...(stacked ? {} : { textAlign: "center" }),
      textStyle: {
        fontSize: stacked ? 13 : 14,
        fontWeight: 600,
        color: "#333",
        fontFamily: "Georgia, 'Times New Roman', serif",
      },
      subtextStyle: { fontSize: 11, color: "#6b6b6b" },
    });
  });

  return {
    grid: grids,
    xAxis: xAxes,
    yAxis: yAxes,
    title: titles,
    series,
    tooltip: {
      trigger: "item",
      triggerOn: IS_TOUCH ? "click" : "mousemove|click",
      enterable: false,
      backgroundColor: "rgba(255,255,255,0.97)",
      borderColor: "#ddd",
      textStyle: { color: "#111" },
      formatter: (p) => {
        if (!p.value || p.value.length < 8) return "";
        const xId = p.seriesId === "panel_0" ? PANELS_LEFT_X : PANELS_RIGHT_X;
        const [x, y, pop, name, year, , island] = p.value;
        const color = PALETTE[island] || "#999";
        const swatch = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${color};margin-right:6px;vertical-align:middle"></span>`;
        return (
          `<div style="font-weight:600;margin-bottom:4px">${swatch}${escapeHtml(name)} · ${year}</div>` +
          `<div>${escapeHtml(shortAxisName(xId, state))}: <b>${escapeHtml(formatValue(x, xId))}</b></div>` +
          `<div>${escapeHtml(shortAxisName("poverty", state))}: <b>${escapeHtml(formatValue(y, "poverty"))}</b></div>` +
          `<div>Population (2020 Census): ${escapeHtml(COUNT.format(pop))}</div>`
        );
      },
    },
    animationDurationUpdate: 700,
    animationEasingUpdate: "cubicInOut",
  };
}

// ---------- URL hash state ----------

function parseHash(stories) {
  const h = window.location.hash.replace(/^#/, "");
  const params = new URLSearchParams(h);
  const storyId = params.get("story") || (stories[0] && stories[0].id);
  const story = stories.find((s) => s.id === storyId) || stories[0];
  const year = parseInt(params.get("year"), 10);
  const cmp = parseInt(params.get("cmp"), 10);
  const logX = params.get("log");
  const sel = (params.get("sel") || "").split(",").filter(Boolean);
  const deflate = params.get("deflate");
  const xParam = params.get("x");
  const yParam = params.get("y");
  const ctParam = (params.get("ct") || "bubbles").toLowerCase();
  const chartType = ["bubbles", "line", "bar", "map", "panels"].includes(ctParam)
    ? ctParam
    : "bubbles";
  const extrap = params.get("extrap");
  // Island-group focus filter: comma-joined group keys; unknown keys dropped.
  const grp = new Set(
    (params.get("grp") || "")
      .split(",")
      .filter((g) => Object.prototype.hasOwnProperty.call(PALETTE, g)),
  );
  // Playback speed: only 0.5 / 2 are meaningful in the URL (1 is the default).
  const spdParam = parseFloat(params.get("spd"));
  const speed = [0.5, 2].includes(spdParam) ? spdParam : 1;
  // Bubble encodings: island-color + population-size are the defaults; only the
  // alternates ride in the URL.
  const colorBy = params.get("col") === "yq" ? "yq" : "island";
  const sizeBy = params.get("size") === "eq" ? "eq" : "pop";
  return {
    colorBy,
    sizeBy,
    story,
    xIndicator: xParam || story.x,
    yIndicator: yParam || story.y,
    chartType,
    year: story && story.panel_years.includes(year) ? year : (story && story.default_year),
    compareYear: story && story.panel_years.includes(cmp) ? cmp : null,
    logX: logX === null ? !!(story && story.default_log_x) : logX === "x",
    sel: new Set(sel),
    deflate: deflate === null ? true : deflate === "real",
    extrapolate: extrap === "on",
    grp,
    speed,
    embed: params.get("embed") === "1",
    hadHash: h.length > 0,
  };
}

function writeHash(state, view) {
  // Don't pollute the URL while the guided arc is running. The arc switches story
  // and pins/unpins provinces transiently; persisting those mid-show would leave a
  // misleading shareable link. The first post-arc render writes a clean hash.
  if (state.arc) return;
  const params = canonicalParams(state, view);
  window.history.replaceState(null, "", "#" + params.toString());
  // The embed attribution chip links to the full explorer view: the same state
  // minus the embed flag. Kept in sync here so the link always mirrors the chart.
  if (state.embed) {
    const chip = document.getElementById("embed-chip");
    if (chip) {
      params.delete("embed");
      chip.href = `${window.location.origin}${window.location.pathname}#${params.toString()}`;
    }
  }
}

function renderViewEvidence(view, data, state) {
  const evidence = data.viewEvidence;
  const content = document.getElementById("view-trust-content");
  const body = document.querySelector("#view-coverage tbody");
  if (!evidence || !content || !body) return;
  const active = [...horizontalMeasures(view, state), view.y].map((id) => ({ id, item: runtimeEvidence(data, id) })).filter(({ item }) => item);
  content.replaceChildren();
  body.replaceChildren();
  for (const { id, item } of active) {
    const year = item.coverage.find((row) => row.year === state.year);
    const p = document.createElement("section");
    const failed = failedIndicator(data, id);
    const heading = document.createElement("strong");
    heading.textContent = data.indicators[id]?.name || id;
    const fields = document.createElement("dl");
    const add = (label, value) => {
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      fields.append(dt, dd);
    };
    add(t("trust.source", "Source"), item.source);
    add(t("trust.release", "Release"), item.release_status);
    const source = seriesSource(evidence, data.manifest, id, state.year);
    add(t("trust.source_id", "Source ID"), source.tables);
    add(t("trust.expected_update", "Expected update"), item.expected_update);
    add(t("trust.grain", "Grain"), item.natural_grain);
    add(t("trust.current_coverage", "Current coverage"), coverageLabel(year, failed));
    const archive = document.createElement("a");
    archive.href = source.archive;
    archive.rel = "noopener";
    archive.textContent = t("trust.open_archive", "Open source archive");
    const archiveDt = document.createElement("dt");
    archiveDt.textContent = t("trust.archive", "Archive");
    const archiveDd = document.createElement("dd");
    archiveDd.appendChild(archive);
    fields.append(archiveDt, archiveDd);
    const transforms = document.createElement("details");
    const transformsSummary = document.createElement("summary");
    transformsSummary.textContent = t("trust.transform", "Transform");
    const transformsText = document.createElement("p");
    transformsText.textContent = item.transforms;
    transforms.append(transformsSummary, transformsText);
    p.append(heading, fields, transforms);
    content.appendChild(p);
    if (item.warnings.length) {
      const warning = document.createElement("p");
      warning.textContent = `${t("trust.warning", "Warning")}: ${item.warnings.join(" ")}`;
      content.appendChild(warning);
    }
    for (const row of item.coverage) {
      const tr = document.createElement("tr");
      for (const value of [data.indicators[id]?.name || id, row.year, coverageLabel(row, failed)]) {
        const td = document.createElement("td");
        td.textContent = String(value);
        tr.appendChild(td);
      }
      body.appendChild(tr);
    }
  }
  const procurement = evidence.procurement_status;
  if (procurement) {
    const p = document.createElement("p");
    p.textContent = tFill(t("trust.procurement", "Status: {warning} {year} is {status}. Failed gates: {gates}. The {invalid} invalid and {future} future award dates are {scope}. Snapshot: {snapshot}."), {
      warning: evidence.procurement_warning,
      year: procurement.candidate_year,
      status: t(`trust.status_${procurement.status}`, procurement.status),
      gates: procurement.failed_gates.join(", "),
      invalid: procurement.snapshot_anomalies.invalid_award_date_count,
      future: procurement.snapshot_anomalies.future_award_date_count,
      scope: anomalyScopeLabel(procurement.snapshot_anomalies.scope),
      snapshot: procurement.snapshot_identity,
    });
    content.appendChild(p);
  }
}

// ---------- search ----------

function wireSearch(input, data, state, render) {
  // Search runs over the active view's unit set: provinces on provincial
  // stories, the 18 regions on regional ones.
  const matches = (q) => {
    const lower = q.trim().toLowerCase();
    if (!lower) return [];
    return Object.entries(unitsOf(state.view || state.story, data))
      .filter(([, info]) => info.name.toLowerCase().includes(lower))
      .map(([psgc, info]) => ({ psgc, name: info.name }))
      .slice(0, 6);
  };

  const list = document.getElementById("search-results");

  // Roving keyboard highlight: ArrowUp/ArrowDown move it, Enter picks it. The
  // input points at the highlighted option via aria-activedescendant, so a
  // screen reader hears the option without focus ever leaving the input.
  let activeIdx = -1;
  const setActive = (idx) => {
    const items = [...list.children];
    // idx < 0 clears the highlight (fresh result list, no roving position yet).
    activeIdx = !items.length || idx < 0 ? -1 : Math.min(idx, items.length - 1);
    items.forEach((li, i) => li.classList.toggle("kb-active", i === activeIdx));
    if (activeIdx >= 0) {
      input.setAttribute("aria-activedescendant", items[activeIdx].id);
      items[activeIdx].scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  };
  const closeList = () => {
    list.replaceChildren();
    setActive(-1);
    input.setAttribute("aria-expanded", "false");
  };

  const updateList = () => {
    const q = input.value;
    const ms = matches(q);
    list.replaceChildren();
    for (const m of ms) {
      const li = document.createElement("li");
      const selected = state.sel.has(m.psgc);
      li.textContent = m.name + (selected ? "  ✓" : "");
      li.dataset.psgc = m.psgc;
      li.id = `search-opt-${m.psgc}`;
      li.tabIndex = -1;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", selected ? "true" : "false");
      const choose = () => {
        chooseArea(m.psgc, state, render);
        input.value = "";
        closeList();
        input.focus();
      };
      li.addEventListener("click", choose);
      list.appendChild(li);
    }
    setActive(-1);
    input.setAttribute("aria-expanded", ms.length ? "true" : "false");
  };

  input.addEventListener("input", updateList);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(activeIdx + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(Math.max(0, activeIdx - 1));
    } else if (e.key === "Enter") {
      const items = [...list.children];
      const pick =
        activeIdx >= 0 && items[activeIdx] ? items[activeIdx].dataset.psgc : null;
      if (pick) {
        chooseArea(pick, state, render);
        input.value = "";
        closeList();
        input.focus();
        return;
      }
      const ms = matches(input.value);
      if (ms.length) {
        chooseArea(ms[0].psgc, state, render);
        input.value = "";
        closeList();
        input.focus();
      }
    } else if (e.key === "Escape") {
      e.stopPropagation();
      input.value = "";
      closeList();
    }
  });
}

function chooseArea(psgc, state, render) {
  if (state.sel.has(psgc)) state.sel.delete(psgc);
  else state.sel.add(psgc);
  render();
}

function syncMobileControlShell(state, data) {
  const narrow = window.matchMedia("(max-width: 1099px)").matches;
  const controls = document.getElementById("controls");
  const shell = document.getElementById("mobile-control-shell");
  const toggle = document.getElementById("mobile-controls-toggle");
  const summary = document.getElementById("mobile-selected-summary");
  if (!controls || !shell || !toggle || !summary) return;
  const visible = narrow && !state.embed;
  shell.hidden = !visible;
  controls.classList.toggle("mobile-controls-open", visible && state.mobileControlsOpen);
  toggle.setAttribute("aria-expanded", visible && state.mobileControlsOpen ? "true" : "false");
  toggle.textContent = visible && state.mobileControlsOpen
    ? t("controls.mobile_controls_hide", "Hide controls")
    : t("controls.mobile_controls", "Show controls");
  const units = unitsOf(state.view || state.story, data);
  const selected = [...state.sel].map((id) => units[id]).filter(Boolean);
  summary.textContent = selected.map((area) => area.name).join(", ");
}

function renderSelChips(state, data, render) {
  const root = document.getElementById("selected-chips");
  const hint = document.getElementById("selected-hint");
  root.replaceChildren();
  for (const psgc of state.sel) {
    // Selections can hold ids from either unit set (a region pin survives a
    // story switch in the hash); chips render whichever set knows the id.
    const info = data.provinces[psgc] || (data.regions || {})[psgc];
    if (!info) continue;
    const color = PALETTE[info.island_group] || "#999";
    const ink = readableInk(color);
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.style.background = color;
    chip.style.color = ink;
    chip.appendChild(document.createTextNode(info.name + " "));
    const btn = document.createElement("button");
    btn.id = `chip-remove-${psgc}`;
    btn.setAttribute("aria-label", tFill(t("controls.remove_area", "Remove {name}"), { name: info.name }));
    btn.style.color = ink;
    btn.textContent = "×";
    btn.addEventListener("click", () => {
      const ids = [...state.sel];
      const index = ids.indexOf(psgc);
      const next = ids[index + 1] || ids[index - 1] || null;
      state.sel.delete(psgc);
      render();
      queueMicrotask(() => {
        const target = next
          ? document.getElementById(`chip-remove-${next}`)
          : document.getElementById("search");
        if (target) target.focus();
      });
    });
    chip.appendChild(btn);
    root.appendChild(chip);
  }
  if (hint) hint.style.display = state.sel.size ? "none" : "";
}

// ---------- year + compare controls ----------

function renderYearControls(state, view, data, render) {
  const display = document.getElementById("year-display");
  if (display) display.textContent = String(state.year);

  const note = document.getElementById("chart-year-note");
  const plotsPoverty = view.y === "poverty" || (state.chartType === "bubbles" && view.x === "poverty");
  const anchors = plotsPoverty ? anchorYearsOf("poverty", data) : [];
  const showNote = anchors.length && !anchors.includes(state.year);
  note.hidden = !showNote;
  const message = showNote
    ? tFill(t("controls.poverty_year_note", "PSA published family poverty rates for {years}. Values for {year} use estimates."), {
      years: anchors.join(", "),
      year: state.year,
    })
    : "";
  if (note.textContent !== message) note.textContent = message;

  // A single-year panel (e.g. the cumulative-spend story, anchored to 2023) has
  // nothing to scrub: disable the slider and the stepper instead of offering
  // dead controls.
  const single = view.panel_years.length <= 1;
  for (const id of ["year-prev", "year-next"]) {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = single;
  }

  // Native range slider: an AT-accessible year control (real slider role +
  // aria-valuetext), mirroring the stepper buttons and arrow-key scrubbing.
  const range = document.getElementById("year-range");
  if (range) {
    const years = view.panel_years;
    const idx = Math.max(0, years.indexOf(state.year));
    range.max = String(Math.max(0, years.length - 1));
    range.value = String(idx);
    range.disabled = single;
    range.setAttribute("aria-valuetext", String(state.year));
    range.oninput = () => {
      const y = years[parseInt(range.value, 10)];
      if (y !== undefined && y !== state.year) {
        state.year = y;
        render();
      }
    };
  }

  const select = document.getElementById("compare-select");
  if (!select) return;
  const current = state.compareYear || "";
  select.innerHTML = "";
  const off = document.createElement("option");
  off.value = "";
  off.textContent = "Off";
  select.appendChild(off);
  for (const y of view.panel_years) {
    if (y === state.year) continue;
    const opt = document.createElement("option");
    opt.value = String(y);
    opt.textContent = String(y);
    if (y === state.compareYear) opt.selected = true;
    select.appendChild(opt);
  }
  select.value = current ? String(current) : "";
  select.onchange = () => {
    const v = parseInt(select.value, 10);
    state.compareYear = Number.isFinite(v) ? v : null;
    render();
  };
}

function stepYear(state, delta, render) {
  const years = (state.view && state.view.panel_years) || state.story.panel_years;
  const idx = years.indexOf(state.year);
  const next = years[idx + delta];
  if (next === undefined) return;
  state.year = next;
  render();
}

// Award-based spend indicators: PhilGEPS awards, not disbursement.
const AWARDS_INDICATORS = new Set([
  "dpwh_share_pct",
  "dpwh_spend_per_capita",
  "dpwh_spend_per_capita_cum",
  "all_spend_per_capita",
  "doh_spend_per_capita",
  "infra_spend_per_capita",
]);

// Axis-level caveats for the indicators actually plotted: the awards/disbursement
// gap, single-snapshot indicators that don't vary by year, and short panels.
// Returned as {tag, text} so the renderer can bold the tag.
function activeCaveats(view, data, state) {
  const ids = state.chartType === "bubbles" ? [view.x, view.y] : [view.y];
  const out = [];
  if (state.chartType === "map") {
    const idsOnMap = Object.keys(unitsOf(view, data));
    const available = idsOnMap.filter(code => plottedValue(view.y, lookupRow(view.y, code, state.year, data), data, state) != null);
    if (available.length < idsOnMap.length) {
      out.push({ tag: "Map coverage", text: `${available.length} of ${idsOnMap.length} areas. Grey indicates no estimate.` });
    }
  }
  if (ids.some((id) => AWARDS_INDICATORS.has(id))) {
    const txt = (data.stories.find((s) => s.awards_caveat) || {}).awards_caveat;
    if (txt) out.push({ tag: "Awards, not disbursement", text: txt + " BARMM province values are lower bounds because attribution is incomplete." });
  }
  for (const id of ids) {
    const m = data.indicators[id] || {};
    if (m.static_snapshot && m.snapshot_label) {
      out.push({ tag: m.name, text: m.snapshot_label });
    } else if (m.coverage_label) {
      out.push({ tag: m.name, text: m.coverage_label });
    }
  }
  return out;
}

// ---------- story switcher UI ----------

function setStoryMenuOpen(open) {
  document.getElementById("story-menu-toggle").setAttribute("aria-expanded", String(open));
}

function renderStorySwitcher(stories, state, view, data, render) {
  const nav = document.getElementById("story-switcher");
  const menu = document.getElementById("story-menu-toggle");
  const currentLabel = document.getElementById("current-story-label");
  const curated = document.getElementById("curated-view-links");
  const focusedStoryId = nav.contains(document.activeElement)
    ? document.activeElement.dataset.storyId
    : null;
  nav.replaceChildren();
  if (curated) curated.replaceChildren();
  if (curated) curated.setAttribute("aria-label", t("trust.curated_views", "curated views"));
  // A preset tab counts as active only when the user has not deviated from
  // its X/Y picks (i.e. view is not custom AND its story id matches).
  const activeId = view.isCustom ? null : state.story.id;
  currentLabel.textContent = t("controls.custom_axes", "Custom indicators");
  for (const s of stories) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.storyId = s.id;
    btn.setAttribute("aria-pressed", s.id === activeId ? "true" : "false");
    btn.className = "story-btn" + (s.id === activeId ? " active" : "");
    const unavailable = failedIndicator(data, s.x) || failedIndicator(data, s.y);
    if (unavailable) {
      btn.setAttribute("aria-disabled", "true");
      btn.disabled = true;
    }
    const label = t(
      `stories.${s.id}.tab_label`,
      s.tab_label || s.headline.split(".")[0],
    );
    if (s.id === activeId) currentLabel.textContent = label;
    btn.textContent = unavailable ? `${label} (${t("trust.unavailable", "unavailable")})` : label;
    btn.addEventListener("click", () => {
      if (unavailable) return;
      track("story", { id: s.id });
      state.story = s;
      state.xIndicator = s.x;
      state.yIndicator = s.y;
      state.year = s.default_year;
      state.logX = !!s.default_log_x;
      if (menu.offsetWidth) {
        setStoryMenuOpen(false);
        menu.focus();
      }
      render();
    });
    nav.appendChild(btn);
    if (curated) {
      const link = document.createElement("a");
      link.dataset.storyId = s.id;
      link.href = `#story=${encodeURIComponent(s.id)}&year=${s.default_year}`;
      link.textContent = label;
      if (unavailable) {
        link.removeAttribute("href");
        link.setAttribute("aria-disabled", "true");
        link.textContent = `${label} (${t("trust.unavailable", "unavailable")})`;
      }
      curated.appendChild(link);
    }
  }
  // Append a "Custom" pill when the user has gone off-preset.
  if (view.isCustom) {
    const tag = document.createElement("span");
    tag.className = "story-btn custom-tag active";
    tag.textContent = "Custom";
    tag.setAttribute("aria-label", "Custom indicator selection");
    nav.appendChild(tag);
  }
  if (focusedStoryId) {
    const next = nav.querySelector(`[data-story-id="${focusedStoryId}"]`);
    if (next && !next.disabled) next.focus();
  }
}

// ---------- indicator picker (Gapminder X/Y dropdowns) ----------

function renderIndicatorPickers(state, view, data, render) {
  const allIndicators = Object.values(data.indicators);
  // Axes never mix unit sets (a regional indicator against a provincial one
  // has no shared rows), so the choices on offer are the current set's only.
  const unitSet = (data.indicators[view.y] || {}).unit_set || "provinces";
  const wireOne = (selectId, currentId, otherId, onChange) => {
    const select = document.getElementById(selectId);
    if (!select) return;
    // Build options once per unit set. On subsequent renders just mutate
    // enabled/selected, so Playwright (and screen readers) don't see
    // flickering DOM children.
    if (select.options.length === 0 || select.dataset.unitSet !== unitSet) {
      select.replaceChildren();
      select.dataset.unitSet = unitSet;
      for (const ind of allIndicators) {
        if (ind.national_only) continue; // no per-province variation; not an axis choice
        if ((ind.unit_set || "provinces") !== unitSet) continue;
        const opt = document.createElement("option");
        opt.value = ind.id;
        opt.textContent = ind.name;
        select.appendChild(opt);
      }
      select.onchange = () => {
        onChange(select.value);
        render();
      };
    }
    for (const opt of select.options) {
      opt.disabled = opt.value === otherId || failedIndicator(data, opt.value);
    }
    select.value = currentId;
  };
  wireOne("y-select", view.y, view.x, (val) => {
    track("axis_pick", { axis: "y", id: val });
    state.yIndicator = val;
  });
  wireOne("x-select", view.x, view.y, (val) => {
    track("axis_pick", { axis: "x", id: val });
    state.xIndicator = val;
  });
}

// ---------- sr-only data table ----------

function renderSrTable(story, data, state, render) {
  const root = document.getElementById("chart-sr-table");
  const regionMode = isRegionView(story, data);
  const rows = [];
  const xs = horizontalMeasures(story, state);
  const singleMeasure = ["map", "bar", "line"].includes(state.chartType);
  for (const psgc of Object.keys(unitsOf(story, data))) {
    const points = xs.map(x => pointFor(psgc, state.year, { ...story, x }, data, state, singleMeasure));
    const point = points.find(Boolean);
    if (!point) continue;
    const notes = [...new Set(points.flatMap(p => p?.notes || []))];
    rows.push({ ...point, points, notes });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));

  // Concise live summary (the only part announced on year change). Highest/
  // lowest are by the Y indicator the chart foregrounds.
  // Skip the live announcement while autoplay is running: one polite message
  // per ~1.1s frame floods a screen reader. The final/paused frame is announced
  // when the loop stops (stopPlay calls render with the flag cleared).
  const summary = document.getElementById("sr-summary");
  if (summary && !IS_AUTOPLAYING) {
    const yName = indicatorName(story.y, data);
    if (rows.length) {
      const byY = [...rows].sort((a, b) => b.y - a.y);
      const hi = byY[0];
      const lo = byY[byY.length - 1];
      summary.textContent = AWARDS_INDICATORS.has(story.y)
        ? `${state.year} · ${yName} · ${rows.length} areas. BARMM province values are lower bounds.`
        : tFill(
        t(
          "controls.chart_summary",
          "{year}: {indicator}, {count} areas. Highest {highest} {highest_value}, lowest {lowest} {lowest_value}.",
        ),
        {
          year: state.year,
          indicator: yName,
          count: rows.length,
          highest: hi.name,
          highest_value: formatValue(hi.y, story.y),
          lowest: lo.name,
          lowest_value: formatValue(lo.y, story.y),
        },
      );
    } else {
      summary.textContent = tFill(
        t("controls.chart_no_data", "{year}: no data for this combination."),
        { year: state.year },
      );
    }
  }

  const tbl = document.createElement("table");
  const cap = document.createElement("caption");
  cap.textContent = tFill(
    t("controls.table_caption", "{headline} Year {year}, {count} areas."),
    {
      headline: story.isCustom ? story.headline : t(`stories.${story.id}.headline`, story.headline),
      year: state.year,
      count: rows.length,
    },
  );
  tbl.appendChild(cap);
  const thead = document.createElement("thead");
  const trh = document.createElement("tr");
  for (const h of [
    regionMode ? t("controls.table_region", "Region") : t("controls.table_province", "Province"),
    t("controls.table_island", "Island group"),
    ...xs.map(id => indicatorName(id, data)),
    indicatorName(story.y, data),
    t("controls.table_population", "Population (2020)"),
    t("controls.select_area", "Select area"),
  ]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = h;
    trh.appendChild(th);
  }
  thead.appendChild(trh);
  tbl.appendChild(thead);

  const tbody = document.createElement("tbody");
  for (const r of rows) {
    const tr = document.createElement("tr");
    const name = document.createElement("th");
    name.scope = "row";
    name.textContent = r.name;
    if (r.notes?.length) {
      const note = document.createElement("small");
      note.textContent = " · " + r.notes.join(". ");
      name.append(note);
    }
    tr.appendChild(name);
    for (const cell of [
      ISLAND_LABEL[r.island] || r.island,
      ...r.points.map((p, i) => formatValue(p?.x, xs[i]) + (p?.xPrec ?
        ` (95% CI ${formatValue(p.xPrec.ci_lo, xs[i])} to ${formatValue(p.xPrec.ci_hi, xs[i])})` : "")),
      formatValue(r.y, story.y) + (r.yPrec ? ` (95% CI ${formatValue(r.yPrec.ci_lo, story.y)} to ${formatValue(r.yPrec.ci_hi, story.y)})` : ""),
      r.pop ? COUNT.format(r.pop) : t("controls.population_unavailable", "not shown at this grain"),
    ]) {
      const td = document.createElement("td");
      td.textContent = cell;
      tr.appendChild(td);
    }
    const action = document.createElement("td");
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.areaId = r.psgc;
    // chooseArea toggles, so a button that always reads "Select area" states the
    // opposite of what it does once the area is chosen.
    const chosen = state.sel.has(r.psgc);
    button.setAttribute("aria-pressed", chosen ? "true" : "false");
    button.textContent = chosen
      ? t("controls.remove_area_short", "Remove area")
      : t("controls.select_area", "Select area");
    button.setAttribute(
      "aria-label",
      chosen
        ? tFill(t("controls.remove_area", "Remove {name}"), { name: r.name })
        : tFill(t("controls.select_area_named", "Select {name}"), { name: r.name }),
    );
    button.addEventListener("click", () => chooseArea(r.psgc, state, render));
    action.appendChild(button);
    tr.appendChild(action);
    tbody.appendChild(tr);
  }
  tbl.appendChild(tbody);
  root.replaceChildren(tbl);
}

// ---------- CSV download ----------

function csvEscape(v) {
  const s = String(v ?? "");
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

const CSV_HEADERS = [
  "psgc", "province", "island_group", "year", "x_indicator", "x_value", "x_unit",
  "y_indicator", "y_value", "y_unit", "population_2020", "interpolated", "extrapolated",
  "geography", "x_basis", "y_basis", "x_ci_low", "x_ci_high", "y_ci_low", "y_ci_high",
  "x_cv", "y_cv", "x_source", "y_source", "x_revision", "y_revision", "built_at", "notes",
  "observed_years", "window_years", "x_source_table", "y_source_table",
];

function downloadCsv(view, data, state, allYears = false) {
  const rows = [CSV_HEADERS.join(",")];
  for (const x of horizontalMeasures(view, state)) {
    appendRows({ ...view, x });
  }

  function appendRows(story) {
    const years = allYears ? story.panel_years || [state.year] : [state.year];
    for (const year of years) {
      for (const psgc of Object.keys(unitsOf(story, data))) {
        const p = pointFor(psgc, year, story, data, state, ["map","bar","line"].includes(state.chartType));
        if (!p) continue;
        const x = lookupRow(story.x, psgc, year, data) || {};
        const y = lookupRow(story.y, psgc, year, data);
        const sx = seriesSource(data.viewEvidence, data.manifest, story.x, year);
        const sy = seriesSource(data.viewEvidence, data.manifest, story.y, year);
        const notes = [...p.notes];
        if ([story.x, story.y].some(id => AWARDS_INDICATORS.has(id))) {
          notes.push("Contract awards only. BARMM province values are lower bounds.");
        }
        rows.push(
          [
            p.psgc,
            p.name,
            ISLAND_LABEL[p.island] || p.island,
            p.year,
            story.x,
            p.x,
            unitFor(story.x, state),
            story.y,
            p.y,
            unitFor(story.y, state),
            p.pop ?? "",
            p.interp ? "true" : "false",
            p.extrap ? "true" : "false",
            isRegionView(story, data) ? "region" : "historical analysis area",
            p.x === null ? "unavailable" : rowBasis(story.x, x, state), rowBasis(story.y, y, state),
            x.ci_lo, x.ci_hi, y.ci_lo, y.ci_hi, x.cv, y.cv,
            sx.url, sy.url, sx.revision, sy.revision,
            data.manifest.built_at, notes.join(". "),
            x.observed_years ?? y.observed_years, x.window_years ?? y.window_years, sx.tables, sy.tables,
          ]
            .map(csvEscape)
            .join(","),
        );
      }
    }
  }
  const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  // Custom picker pairs have no story id; name the file after the pair instead.
  const pairName = state.chartType === "panels" ? "panels" :
    view.isCustom ? `${view.x}-vs-${view.y}` : view.id;
  a.href = url;
  a.download = allYears
    ? `dataviz-ph-${pairName}-all-years.csv`
    : `dataviz-ph-${pairName}-${state.year}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 0);
}

// ---------- axis pickers (Gapminder-style: click axis label, pick indicator) ----------

function attachAxisInfoButtons(chart, view, data, chartType) {
  // Overlay a clickable picker pill on each axis. The pill shows the current
  // indicator name + a "▼" affordance; clicking opens an indicator panel.
  // A small "i" badge alongside still opens the definition popover.
  const root = document.getElementById("chart");
  if (!root) return;
  let layer = document.getElementById("axis-info-layer");
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "axis-info-layer";
    root.appendChild(layer);
  }
  layer.replaceChildren();

  const place = (kind, indicatorId, otherId, position) => {
    const info = data.indicators && data.indicators[indicatorId];
    if (!info) return;
    const group = document.createElement("div");
    group.className = `axis-picker axis-picker-${kind}`;
    group.style.position = "absolute";
    Object.assign(group.style, position);

    const pick = document.createElement("button");
    pick.type = "button";
    pick.id = `axis-pick-${kind}`;
    pick.className = "axis-pick-btn";
    const axisLabel = kind === "x" ? t("controls.axis_x", "X axis") : t("controls.axis_y", "Y axis");
    const label = indicatorName(indicatorId, data);
    pick.setAttribute("aria-haspopup", "dialog");
    pick.setAttribute("aria-expanded", "false");
    pick.setAttribute("aria-controls", "indicator-panel");
    pick.setAttribute(
      "aria-label",
      tFill(t("controls.axis_picker", "{axis} indicator: {name}. Choose an indicator."), {
        axis: axisLabel,
        name: label,
      }),
    );
    pick.innerHTML = `<span class="axis-pick-name"></span><span class="axis-pick-caret">▾</span>`;
    pick.querySelector(".axis-pick-name").textContent = label;
    pick.addEventListener("click", (e) => {
      e.stopPropagation();
      showIndicatorPanel(pick, kind, indicatorId, otherId, data);
    });

    const inf = document.createElement("button");
    inf.type = "button";
    inf.id = `axis-info-${kind}`;
    inf.className = "axis-info-btn";
    inf.setAttribute("aria-label", `${info.name}: definition and source`);
    inf.textContent = "i";
    inf.addEventListener("click", (e) => {
      e.stopPropagation();
      showAxisPopover(inf, info);
    });

    group.appendChild(pick);
    group.appendChild(inf);
    layer.appendChild(group);
  };

  if (chartType === "bubbles") {
    // X picker: bottom-center, below ticks, above the italic caption.
    place("x", view.x, view.y, {
      left: "50%",
      bottom: "41px",
      transform: "translateX(-50%)",
    });
    // Y picker: top-left, horizontal text.
    place("y", view.y, view.x, { left: "12px", top: "8px" });
  } else if (chartType === "line") {
    // Line: X is year (locked). Only Y is choosable, top-left.
    place("y", view.y, view.x, { left: "12px", top: "8px" });
  } else if (chartType === "bar") {
    // Bar (ranks): only Y is choosable. Top-left (like line/map) so it never
    // collides with the X-axis caption at the bottom on narrow screens.
    place("y", view.y, view.x, { left: "12px", top: "8px" });
  } else if (chartType === "map") {
    // Map colours a single indicator (the Y) across provinces. Picker top-left.
    place("y", view.y, view.x, { left: "12px", top: "8px" });
  }
}

// Indicator selection panel: list of all indicators, search, click to pick.
let _indicatorPanelOpenFor = null;
let _indicatorPanelTrigger = null;

function showIndicatorPanel(anchorBtn, kind, currentId, otherId, data) {
  closeIndicatorPanel();
  _indicatorPanelOpenFor = kind;
  _indicatorPanelTrigger = anchorBtn;
  const root = document.getElementById("chart");
  if (!root) return;
  const panel = document.createElement("div");
  panel.id = "indicator-panel";
  panel.className = `indicator-panel indicator-panel-${kind}`;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "false");
  panel.setAttribute("aria-labelledby", "indicator-panel-title");
  anchorBtn.setAttribute("aria-expanded", "true");

  const header = document.createElement("div");
  header.className = "ipanel-head";
  const title = document.createElement("strong");
  title.id = "indicator-panel-title";
  title.textContent = kind === "x" ? t("controls.axis_x", "X axis") : t("controls.axis_y", "Y axis");
  header.appendChild(title);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "ipanel-close";
  close.setAttribute("aria-label", t("controls.close", "Close"));
  close.textContent = "×";
  close.addEventListener("click", closeIndicatorPanel);
  header.appendChild(close);
  panel.appendChild(header);

  const list = document.createElement("ul");
  list.className = "ipanel-list";
  list.setAttribute("role", "listbox");
  list.setAttribute("tabindex", "0");
  list.setAttribute("aria-label", t("controls.axis_picker_list", "Indicators"));
  panel.appendChild(list);

  const allIndicators = Object.values(data.indicators);
  // Offer only indicators from the same unit set as the current pick: regional
  // and provincial indicators share no rows, so cross-set pairs plot nothing.
  const panelUnitSet = ((data.indicators || {})[currentId] || {}).unit_set || "provinces";
  let activeIndex = 0;
  let choices = [];
  function setActive(index) {
    if (!choices.length) return;
    activeIndex = (index + choices.length) % choices.length;
    const active = choices[activeIndex];
    list.setAttribute("aria-activedescendant", active.id);
    for (const option of choices) option.classList.toggle("active-option", option === active);
    active.scrollIntoView({ block: "nearest" });
  }
  function chooseActive() {
    const active = choices[activeIndex];
    if (!active) return;
    const id = active.dataset.indicator;
    _indicatorPickHandler(kind, id);
    closeIndicatorPanel(`axis-pick-${kind}`);
  }
  function renderList() {
    list.replaceChildren();
    const filtered = allIndicators.filter(
      (i) =>
        !i.national_only &&
        (i.unit_set || "provinces") === panelUnitSet,
    );
    choices = [];
    for (const ind of filtered) {
      const li = document.createElement("li");
      li.className = "ipanel-item";
      li.setAttribute("role", "option");
      const sameAsOther = ind.id === otherId || failedIndicator(data, ind.id);
      const isCurrent = ind.id === currentId;
      const name = document.createElement("div");
      name.className = "ipanel-name";
      name.textContent = indicatorName(ind.id, data);
      if (isCurrent) li.classList.add("active");
      if (sameAsOther) li.classList.add("disabled");
      if (sameAsOther) li.setAttribute("aria-disabled", "true");
      if (failedIndicator(data, ind.id)) {
        li.setAttribute("aria-disabled", "true");
        name.textContent = `${indicatorName(ind.id, data)} (${t("trust.unavailable", "unavailable")})`;
      }
      li.dataset.indicator = ind.id;
      li.id = `axis-option-${kind}-${ind.id}`;
      li.setAttribute("aria-selected", isCurrent ? "true" : "false");
      const meta = document.createElement("div");
      meta.className = "ipanel-meta";
      const unit = ind.unit ? ind.unit : "";
      const flag = ind.national_only ? " · national only" : "";
      meta.textContent = unit + flag;
      li.appendChild(name);
      if (unit || flag) li.appendChild(meta);
      if (!sameAsOther) {
        li.tabIndex = -1;
        choices.push(li);
        li.addEventListener("click", () => {
          _indicatorPickHandler(kind, ind.id);
          closeIndicatorPanel(`axis-pick-${kind}`);
        });
      }
      list.appendChild(li);
    }
    setActive(Math.max(0, choices.findIndex((option) => option.dataset.indicator === currentId)));
  }
  renderList();
  list.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(activeIndex + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(activeIndex - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(choices.length - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      chooseActive();
    }
  });

  // Position the panel near the anchor, clamped to chart bounds.
  const aRect = anchorBtn.getBoundingClientRect();
  const rRect = root.getBoundingClientRect();
  panel.style.position = "absolute";
  panel.style.left = `${Math.max(12, Math.min(aRect.left - rRect.left, rRect.width - 340))}px`;
  if (kind === "x") {
    // anchor below the X picker (above the timeline) - place ABOVE the pill
    panel.style.bottom = `${rRect.bottom - aRect.top + 6}px`;
  } else {
    // Y picker is rotated; place panel to the right of where the un-rotated text
    // would sit, near the top-left of the chart
    panel.style.top = `${Math.max(12, aRect.top - rRect.top)}px`;
  }
  panel.style.maxHeight = `${Math.min(rRect.height - 24, 520)}px`;

  root.appendChild(panel);
  setTimeout(() => list.focus(), 0);
  setTimeout(() => {
    document.addEventListener("click", _outsideIndicatorClick, { capture: true });
    document.addEventListener("keydown", _escIndicatorClose);
  }, 0);
}

function _outsideIndicatorClick(e) {
  const panel = document.getElementById("indicator-panel");
  if (panel && !panel.contains(e.target)) closeIndicatorPanel();
}

function _escIndicatorClose(e) {
  if (e.key === "Escape") {
    e.stopPropagation();
    closeIndicatorPanel();
  }
}

function closeIndicatorPanel(restoreId = null) {
  const panel = document.getElementById("indicator-panel");
  if (panel) panel.remove();
  _indicatorPanelOpenFor = null;
  document.removeEventListener("click", _outsideIndicatorClick, { capture: true });
  document.removeEventListener("keydown", _escIndicatorClose);
  // Restore focus to the picker pill that opened the panel (WCAG 2.4.3).
  // No-op if it was detached by a re-render after a selection.
  const trigger = restoreId
    ? document.getElementById(restoreId)
    : _indicatorPanelTrigger;
  if (trigger && document.contains(trigger)) {
    trigger.setAttribute("aria-expanded", "false");
    trigger.focus();
  }
  _indicatorPanelTrigger = null;
}

// Bound from main() so the panel has access to render() + state mutation.
let _indicatorPickHandler = () => {};

// Restore focus here when the definition popover closes (WCAG 2.4.3).
let _axisPopoverTrigger = null;

function showAxisPopover(anchorBtn, info) {
  closeAxisPopover();
  _axisPopoverTrigger = anchorBtn;
  const root = document.getElementById("chart");
  if (!root) return;
  const pop = document.createElement("div");
  pop.id = "axis-popover";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-modal", "false");
  const title = document.createElement("h3");
  // A role=dialog with no name is announced as an unnamed dialog, so the heading
  // that already carries the indicator name becomes that name.
  title.id = "axis-popover-title";
  pop.setAttribute("aria-labelledby", title.id);
  title.textContent = info.name;
  pop.appendChild(title);
  const body = document.createElement("p");
  body.textContent = info.definition || info.vintage || "";
  pop.appendChild(body);
  if (info.source) {
    const meta = document.createElement("p");
    meta.className = "axis-popover-meta";
    meta.textContent = `Source: ${info.source}`;
    pop.appendChild(meta);
  }
  if (info.source_url) {
    const link = document.createElement("a");
    link.href = info.source_url;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "Open source";
    pop.appendChild(link);
  }
  const close = document.createElement("button");
  close.type = "button";
  close.className = "axis-popover-close";
  close.setAttribute("aria-label", "close definition");
  close.textContent = "×";
  close.addEventListener("click", closeAxisPopover);
  pop.appendChild(close);

  // Position next to the anchor button; clamp inside the chart bounds.
  const aRect = anchorBtn.getBoundingClientRect();
  const rRect = root.getBoundingClientRect();
  pop.style.position = "absolute";
  pop.style.left = `${Math.max(12, aRect.left - rRect.left)}px`;
  pop.style.top = `${Math.max(12, aRect.top - rRect.top + aRect.height + 6)}px`;
  pop.style.maxWidth = `${Math.min(360, rRect.width - 24)}px`;

  root.appendChild(pop);

  // Dismiss on outside click or Escape
  setTimeout(() => {
    document.addEventListener("click", _outsideAxisClick, { capture: true });
    document.addEventListener("keydown", _escAxisClose);
  }, 0);
}

function _outsideAxisClick(e) {
  const pop = document.getElementById("axis-popover");
  if (pop && !pop.contains(e.target)) closeAxisPopover();
}

function _escAxisClose(e) {
  if (e.key === "Escape") closeAxisPopover();
}

function closeAxisPopover() {
  const pop = document.getElementById("axis-popover");
  if (pop) pop.remove();
  document.removeEventListener("click", _outsideAxisClick, { capture: true });
  document.removeEventListener("keydown", _escAxisClose);
  if (_axisPopoverTrigger && document.contains(_axisPopoverTrigger)) {
    _axisPopoverTrigger.focus();
  }
  _axisPopoverTrigger = null;
}

// ---------- last-tapped panel (mobile) ----------

function renderLastTapPanel(seriesPoint, state) {
  const panel = document.getElementById("last-tap-panel");
  if (!panel) return;
  if (!seriesPoint || !seriesPoint.value || seriesPoint.value.length < 8) {
    panel.replaceChildren();
    return;
  }
  const [x, y, pop, name, year, interp, island, extrap] = seriesPoint.value;
  const color = PALETTE[island] || "#999";
  const v = state.view || state.story;
  const xLabel = shortAxisName(v.x, state);
  const yLabel = shortAxisName(v.y, state);
  const noteText = (seriesPoint.notes || []).join(". ");
  panel.replaceChildren();
  const head = document.createElement("div");
  head.className = "ltp-head";
  const dot = document.createElement("span");
  dot.className = "ltp-dot";
  dot.style.background = color;
  head.appendChild(dot);
  const headText = document.createElement("strong");
  headText.textContent = `${name} · ${year}`;
  head.appendChild(headText);
  const island_lbl = document.createElement("span");
  island_lbl.className = "ltp-island";
  island_lbl.textContent = ISLAND_LABEL[island] || island;
  head.appendChild(island_lbl);
  panel.appendChild(head);
  const rows = [
    [xLabel, formatValue(x, v.x)],
    [yLabel, formatValue(y, v.y)],
    ...(pop ? [["Population (2020)", COUNT.format(pop)]] : []),
  ];
  for (const [k, v] of rows) {
    const row = document.createElement("div");
    row.className = "ltp-row";
    const ks = document.createElement("span");
    ks.className = "ltp-k";
    ks.textContent = k;
    const vs = document.createElement("span");
    vs.className = "ltp-v";
    vs.textContent = v;
    row.appendChild(ks);
    row.appendChild(vs);
    panel.appendChild(row);
  }
  if (noteText) {
    const note = document.createElement("div");
    note.className = "ltp-note";
    note.textContent = noteText;
    panel.appendChild(note);
  }
}

// ---------- boot ----------

// The DPWH award-trajectory figures (total / early-avg / peak / ratio) and their
// renderer moved to methodology.js with the methodology section. The chart page no
// longer carries the methodology prose, so that compute lives next to its markup.

async function main() {
  const root = document.getElementById("chart");
  const loading = document.getElementById("loading");
  const data = await loadData();
  if (loading) loading.remove();

  const initial = parseHash(data.stories);
  const state = {
    story: initial.story,
    xIndicator: initial.xIndicator,
    yIndicator: initial.yIndicator,
    chartType: initial.chartType,
    year: initial.year,
    compareYear: initial.compareYear,
    logX: initial.logX,
    sel: initial.sel,
    deflate: initial.deflate,
    extrapolate: initial.extrapolate,
    grp: initial.grp,
    speed: initial.speed,
    embed: initial.embed,
    colorBy: initial.colorBy,
    sizeBy: initial.sizeBy,
    view: null,
    howtoDismissed: readHowtoDismissed(),
    mobileControlsOpen: false,
    // Guided-narrative arc state (Rosling hook->reveal->twist->release). null when
    // the reader is in free explore; an object {beat, annotation, dim, quadrant}
    // while the arc is running. render() reads it to overlay on-chart narration.
    arc: null,
  };

  // Embed mode: a chrome-less chart for iframes. The CSS class hides topbar,
  // sidebar, footer and how-to; a small fixed chip credits the source and links
  // to the full explorer view (same state, minus the embed flag). Applied
  // before echarts.init so the chart sizes to the embed layout.
  function syncEmbedMode() {
    document.body.classList.toggle("embed-mode", !!state.embed);
    let chip = document.getElementById("embed-chip");
    if (state.embed && !chip) {
      chip = document.createElement("a");
      chip.id = "embed-chip";
      chip.target = "_blank";
      chip.rel = "noopener";
      chip.textContent = "dataviz.ph";
      chip.href = `${window.location.origin}${window.location.pathname}`;
      document.body.appendChild(chip);
    } else if (!state.embed && chip) {
      chip.remove();
    }
  }
  syncEmbedMode();

  // Language boots from localStorage; the TL dictionary is fetched only when
  // Tagalog is active (returning TL readers pay one small JSON fetch).
  LANG = readLang();
  if (LANG === "tl") {
    TL_DICT = await fetchJson("locales/tl.json").catch(() => null);
    if (!TL_DICT) LANG = "en";
  }
  applyStaticLocale();

  const chart = echarts.init(root, null, { renderer: "canvas" });
  renderFreshness(data.manifest);

  // Wire the axis-picker panel selection back into state.
  _indicatorPickHandler = (kind, id) => {
    track("axis_pick", { axis: kind, id });
    if (kind === "x") state.xIndicator = id;
    else state.yIndicator = id;
    render();
  };

  // Computed finding: the data-grounded answer to the story's question.
  // Presets ship a precomputed finding; custom picker pairs get the same
  // sentence computed live in the browser at the displayed year. Year-dependent
  // (the live finding and the "chart is showing YEAR" note both move with the
  // year), so both render() and the autoplay fast path renderFrame() call it.
  function updateFindingBox(view) {
    const findingEl = document.getElementById("story-finding");
    if (!findingEl) return;
    const prefix = t("finding.prefix", "What the data shows.");
    if (failedIndicator(data, view.x) || failedIndicator(data, view.y)) {
      findingEl.textContent = "This finding is unavailable because supporting data did not load. Refresh to retry.";
      findingEl.hidden = false;
      return;
    }
    const f = !view.isCustom ? view.finding : null;
    if (view.isCustom) {
      const lf = computeLiveFinding(view, data, state);
      if (lf) {
        // The picker lets a reader test any of dozens of indicator pairs, so an
        // uncorrected p-value here is a multiple-comparison/p-hacking surface.
        // Say so once, plainly, rather than let a lone low p read as a finding.
        const exploreNote = t(
          "finding.exploratory",
          "Exploratory pairing: this p-value isn't adjusted for the many pairs the picker lets you compare.",
        );
        const count = Object.keys(unitsOf(view, data)).length;
        const coverage = lf.n < count ? ` Paired observations cover ${lf.n} of ${count} areas.` : "";
        findingEl.textContent = `${prefix} ${lf.sentence}${coverage} ${lf.caveat} ${exploreNote}`;
        findingEl.hidden = false;
      } else {
        // Visible empty state: a custom pair with no overlapping data at this year
        // would otherwise blank the chart with nothing on screen explaining why
        // (only the sr-only table said anything). Keep the box visible and say it.
        const yr = state.year != null ? state.year : "";
        const tpl = t("finding.no_data", null);
        findingEl.textContent = tpl
          ? tFill(tpl, { year: yr })
          : `Not enough overlapping data to compare these two indicators${yr ? " in " + yr : ""}.`;
        findingEl.hidden = false;
      }
    } else if (f && f.available && f.sentence) {
      // The preset sentence ships precomputed in English (stories.json). In TL
      // mode, rebuild it from the same computed components through the
      // translated template: identical numbers, translated frame. The
      // both-above-median clause rides along when the ETL computed one.
      let sentence = f.sentence;
      if (LANG === "tl" && typeof f.spearman === "number") {
        sentence = findingSentence({
          year: f.year,
          n: f.n,
          xName: indicatorName(view.x, data),
          yName: indicatorName(view.y, data),
          rho: f.spearman,
          pValue: f.p_value,
        });
        const bamTpl = t("finding.both_above_median", null);
        if (bamTpl && typeof f.both_above_median === "number") {
          sentence += " " + tFill(bamTpl, { k: f.both_above_median, n: f.n });
        }
      }
      const caveat = LANG === "tl" ? findingCaveat(view.x, view.y) : f.caveat || "";
      // On the DPWH-vs-poverty story, set the non-result against the one
      // pairing that does track poverty: per-capita GDP. The contrast is the
      // point, so pull the GDP story's own computed rho (no hardcoded number).
      let contrast = "";
      if (state.story && state.story.id === "spend-vs-poverty") {
        const g = (data.stories || []).find((s) => s.id === "gdp-vs-poverty");
        const gs = g && g.finding && typeof g.finding.spearman === "number" ? g.finding.spearman : null;
        if (gs !== null) {
          const r = (Math.sign(gs) * Math.round(Math.abs(gs) * 100)) / 100;
          const rTxt = `${r >= 0 ? "+" : ""}${r.toFixed(2)}`;
          const cTpl = t("finding.contrast", null);
          contrast = cTpl
            ? ` ${g.finding.year} · ${tFill(cTpl, { rho: rTxt })}`
            : ` In ${g.finding.year}, GDP per person and poverty had a rank correlation of ${rTxt}.`;
        }
      }
      // The finding is a fixed-reference-year correlation; when the reader has
      // scrubbed elsewhere, say so rather than let the year control and the
      // finding silently disagree.
      let yearNote = "";
      if (f.year != null && state.year != null && state.year !== f.year) {
        const yTpl = t("finding.year_note", null);
        yearNote = yTpl
          ? ` ${tFill(yTpl, { shown: state.year, measured: f.year })}`
          : ` (Chart is showing ${state.year}; this correlation is measured at ${f.year}.)`;
      }
      findingEl.textContent = `${prefix} ${sentence}${contrast} ${caveat}${yearNote}`;
      findingEl.hidden = false;
    } else {
      findingEl.textContent = "";
      findingEl.hidden = true;
    }
  }

  let rendering = false;
  function render() {
    if (rendering) return;
    rendering = true;
    try {
      // Compute the active view (preset overlaid with any custom indicator picks).
      // Clamp year to the view's effective panel before any sub-render uses it.
      const view = makeView(state, data);
      // Panels only makes sense with poverty on the Y axis; if state landed there
      // anyway (hash, story switch, axis pick), fall back to bubbles and say so.
      if (state.chartType === "panels" && view.y !== "poverty") {
        state.chartType = "bubbles";
        showChartNotice("Panels needs poverty on the Y axis. Showing bubbles instead.");
      }
      // Region stories have no region-grain geojson, so the map view is off
      // there (the 18 units read fine as bubbles, lines, and ranks).
      const regionMode = isRegionView(view, data);
      const compareLink = document.getElementById("compare-places");
      if (compareLink) {
        const query = new URLSearchParams({ level: regionMode ? "regions" : "provinces" });
        const areaIds = [...state.sel].filter(k => Object.hasOwn(unitsOf(view, data), k)).slice(0, 3);
        if (areaIds.length) query.set("sel", areaIds.join(","));
        const measure = [view.y, view.x].find(id => !AWARDS_INDICATORS.has(id) && id !== "poverty_change_pp");
        if (measure) query.set("measure", measure);
        compareLink.href = "/compare/#" + query;
      }
      if (state.chartType === "map" && regionMode) {
        state.chartType = "bubbles";
        showChartNotice("The map is not available for regional stories. Showing bubbles instead.");
      }
      // In Panels the playable years are the overlap of both X indicators'
      // coverage (per-capita GDP is the short one), not the story's full panel.
      if (state.chartType === "panels") {
        const py = panelsYears(data);
        if (py.length) {
          view.panel_years = py;
          if (!py.includes(view.default_year)) view.default_year = py[py.length - 1];
        }
      }
      state.view = view;
      const linearOnly = globalExtent(view.x, data, state).min <= 0;
      if (linearOnly) state.logX = false;
      if (!view.panel_years.includes(state.year)) {
        state.year = view.default_year;
      }
      if (state.compareYear && !view.panel_years.includes(state.compareYear)) {
        state.compareYear = null;
      }
      // A single-year panel has nothing to animate or scrub.
      const singleYear = view.panel_years.length <= 1;

      const xIndicator = data.indicators[view.x];
      // Headline + tagline update with view. Presets localize through the
      // locale dict; custom picker views keep their computed English copy.
      document.getElementById("story-headline").textContent = view.isCustom
        ? view.headline
        : t(`stories.${view.id}.headline`, view.headline);
      document.getElementById("story-tagline").textContent = view.isCustom
        ? view.tagline
        : t(`stories.${view.id}.tagline`, view.tagline);
      // Per-story why + source link: hide on custom views (preset copy doesn't apply)
      const whyEl = document.getElementById("story-why");
      if (whyEl) {
        whyEl.textContent = view.isCustom ? "" : view.why || "";
        whyEl.hidden = view.isCustom || !view.why;
      }
      const srcEl = document.getElementById("story-source");
      if (srcEl) {
        if (!view.isCustom && view.source_url) {
          srcEl.href = view.source_url;
          srcEl.hidden = false;
        } else {
          srcEl.hidden = true;
        }
      }
      // Computed finding: the data-grounded answer to the story's question.
      // (Year-dependent, so the autoplay fast path renderFrame() calls it too.)
      updateFindingBox(view);
      renderViewEvidence(view, data, state);
      // Axis caveats: awards-not-disbursement, single-snapshot, short-panel.
      const caveatEl = document.getElementById("story-caveat");
      if (caveatEl) {
        const cavs = activeCaveats(view, data, state);
        caveatEl.replaceChildren();
        for (const c of cavs) {
          const line = document.createElement("div");
          line.className = "caveat-line";
          const tag = document.createElement("strong");
          tag.textContent = `${c.tag}: `;
          line.appendChild(tag);
          line.appendChild(document.createTextNode(c.text));
          caveatEl.appendChild(line);
        }
        caveatEl.hidden = cavs.length === 0;
      }
      // Deflate toggle: keys off the indicator actually plotted. Bubbles put the
      // spend axis on X; line/bar/map all foreground the Y indicator.
      const deflateIndicator =
        state.chartType === "bubbles" ? xIndicator : data.indicators[view.y];
      const deflateBlock = document.getElementById("deflate-block");
      const deflateBtn = document.getElementById("deflate-toggle");
      if (deflateIndicator && deflateIndicator.can_deflate) {
        deflateBlock.hidden = false;
        deflateBtn.textContent = state.deflate ? "PHP, 2018-real" : "PHP, nominal";
      } else {
        deflateBlock.hidden = true;
      }
      // Log toggle only governs the bubble X axis; hide it elsewhere (it was a
      // dead control in line/bar/map).
      const logBlock = document.getElementById("log-block");
      if (logBlock) logBlock.hidden = state.chartType !== "bubbles";
      const logToggle = document.getElementById("log-toggle");
      // Poverty change crosses zero, so a log X is impossible there; reflect the
      // fixed-linear state instead of offering a dead toggle.
      if (linearOnly) {
        logToggle.textContent = "X: linear (fixed)";
        logToggle.disabled = true;
      } else {
        logToggle.textContent = state.logX ? "X: log" : "X: linear";
        logToggle.disabled = false;
      }
      // Extrap toggle label
      const extBtn = document.getElementById("extrap-toggle");
      if (extBtn) {
        extBtn.textContent = state.extrapolate
          ? "Project past anchors: on"
          : "Project past anchors: off";
        extBtn.setAttribute("aria-pressed", state.extrapolate ? "true" : "false");
        extBtn.classList.toggle("on", state.extrapolate);
      }
      // Indicator pickers (X + Y dropdowns)
      renderIndicatorPickers(state, view, data, render);
      // Story tabs (mark active when view matches preset exactly)
      renderStorySwitcher(data.stories, state, view, data, render);
      // Year stepper + compare year selector
      renderYearControls(state, view, data, render);
      // Chart-type strip active state. The Panels tab (the side-by-side
      // spend-vs-GDP contrast) is only offered when poverty is the Y axis.
      document.querySelectorAll(".chart-type-btn").forEach((b) => {
        const active = b.dataset.type === state.chartType;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
        if (b.dataset.type === "panels") b.hidden = view.y !== "poverty";
        if (b.dataset.type === "map") b.hidden = regionMode;
      });
      // Island-group filter buttons mirror the active set (empty = all normal).
      document.querySelectorAll(".legend-toggle").forEach((b) => {
        const on = state.grp.has(b.dataset.group);
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.classList.toggle("on", on);
        b.classList.toggle("dimmed", state.grp.size > 0 && !on);
      });
      // Expose the active chart type so CSS can move the play button clear of the
      // left-hand province labels in the bar view on narrow screens.
      const chartWrap = document.getElementById("chart-wrap");
      if (chartWrap) chartWrap.dataset.ct = state.chartType;
      // Island-group legend doubles as the focus filter, so it stays visible on
      // every view (the map is coloured by the value scale, but its shapes still
      // fade by group when the filter is active).
      const islandLegend = document.getElementById("island-legend");
      if (islandLegend) islandLegend.hidden = false;
      // In line mode most provinces are faint context, so the saturated island
      // key over-promises. The note tells the reader what bold vs faint means.
      const islandNote = document.getElementById("island-legend-note");
      if (islandNote) islandNote.hidden = state.chartType !== "line";
      // Size key: bubbles and panels encode the 4th variable (population) as
      // area. Line/bar/map drop it, and the equal-size encoding drops it too,
      // so the key would be a lie there.
      const sizeLegend = document.getElementById("size-legend");
      const bubbleLike = state.chartType === "bubbles" || state.chartType === "panels";
      if (sizeLegend) {
        // Region units carry no population, so size encodes nothing there.
        const showSize = bubbleLike && state.sizeBy !== "eq" && !regionMode;
        sizeLegend.hidden = !showSize;
        if (showSize) renderSizeLegend();
      }
      // Bubble encoding selectors only apply where bubbles render; mirror state
      // into the selects so hash-driven loads land on the right options.
      const encodeBlock = document.getElementById("encode-block");
      if (encodeBlock) {
        encodeBlock.hidden = !bubbleLike;
        const colorSel = document.getElementById("color-by");
        const sizeSel = document.getElementById("size-by");
        if (colorSel) colorSel.value = state.colorBy === "yq" ? "yq" : "island";
        if (sizeSel) {
          sizeSel.value = state.sizeBy === "eq" ? "eq" : "pop";
          // Regions carry no population, so there is nothing for size to
          // encode; the control would be a dead switch.
          sizeSel.disabled = regionMode;
        }
        const yqNote = document.getElementById("encode-yq-note");
        if (yqNote) yqNote.hidden = state.colorBy !== "yq";
      }
      // First-read scaffold: one plain-language line above the chart for the
      // novice landing on a 4-D moving scatter. Bubble mode only (the other
      // views are read differently), and stays gone once dismissed.
      const howto = document.getElementById("chart-howto");
      if (howto) {
        // The guided arc is its own intro, so the static how-to scaffold would
        // double up and clutter the top band the annotations use. Hide it while
        // the arc runs; it returns afterward (unless the reader dismissed it).
        const showHowto =
          state.chartType === "bubbles" && !state.howtoDismissed && !state.arc;
        howto.hidden = !showHowto;
        if (showHowto) {
          const yrs = view.panel_years;
          const span = yrs && yrs.length ? `${yrs[0]}→${yrs[yrs.length - 1]}` : "the years";
          document.getElementById("chart-howto-text").textContent = tFill(
            regionMode
              ? t(
                  "controls.howto_region",
                  "Each bubble is one of the 18 regions, all drawn the same size. Press play to watch {span}.",
                )
              : t(
                  "controls.howto",
                  "Each bubble is a province or Metro Manila. Size = population. Press play to watch {span}.",
                ),
            { span },
          );
        }
      }
      // Search block heading follows the unit set.
      const findHead = document.querySelector('[data-i18n="controls.find"]');
      if (findHead) {
        findHead.textContent = regionMode
          ? t("controls.find_region", "Find a region")
          : t("controls.find", findHead.dataset.i18nEn || "Find a province");
      }
      const search = document.getElementById("search");
      if (search) {
        search.setAttribute(
          "aria-label",
          regionMode
            ? t("controls.find_region", "Find a region")
            : t("controls.find", "Find a province"),
        );
      }
      const selHint = document.getElementById("selected-hint");
      if (selHint) {
        // On touch, the first tap on a bubble shows the tooltip and the second
        // tap pins, so "click to keep it labeled" would describe the wrong
        // gesture. Map taps pin on the first tap on every input type.
        if (state.chartType === "map") {
          selHint.textContent = IS_TOUCH
            ? t("controls.hint_tap_map", "Tap a province to keep it labeled.")
            : t("controls.hint_click_map", "Click a province to keep it labeled.");
        } else {
          selHint.textContent = IS_TOUCH
            ? t("controls.hint_tap_bubble", "Tap a bubble for details. Tap again to keep it labeled.")
            : t("controls.hint_click_bubble", "Click a bubble to keep it labeled.");
        }
      }
      // Big play button: hidden in line mode (X axis is already year) and on
      // single-year panels (nothing to animate). Same for the speed control.
      const bp = document.getElementById("big-play");
      const hidePlay = state.chartType === "line" || singleYear;
      if (bp) bp.hidden = hidePlay;
      const spdBtn = document.getElementById("play-speed");
      if (spdBtn) {
        spdBtn.hidden = hidePlay;
        const spdLabel = state.speed === 0.5 ? "0.5x" : `${state.speed}x`;
        spdBtn.textContent = spdLabel;
        spdBtn.setAttribute("aria-label", `playback speed: ${spdLabel}`);
      }
      // Chart (notMerge:true so a fresh axis indicator triggers full re-render).
      // Map mode needs the province polygons registered first; lazy-load them
      // on first use and re-render once ready (fall back to bubbles on failure).
      if (state.chartType === "map" && !PROVINCE_GEO) {
        chart.showLoading({
          text: "Loading map...",
          color: "#2b6cb0",
          textColor: "#595959",
          maskColor: "rgba(255,255,255,0.85)",
        });
        ensureProvinceMap(
          () => render(),
          () => {
            state.chartType = "bubbles";
            showChartNotice("Map could not load. Showing bubbles instead.");
            render();
          },
        );
      } else {
        chart.hideLoading();
        const opt = buildOption(view, data, state);
        // Honor prefers-reduced-motion for manual scrubbing too, not just the
        // initial autoplay: snap to the new frame instead of tweening positions.
        if (REDUCE_MOTION) opt.animation = false;
        chart.setOption(opt, { notMerge: true });
      }
      // Axis pickers: bubbles gets both, line gets Y only, bar gets Y only.
      attachAxisInfoButtons(chart, view, data, state.chartType);
      // Selection chips
      renderSelChips(state, data, render);
      syncMobileControlShell(state, data);
      // SR mirror
      renderSrTable(view, data, state, render);
      // URL hash
      writeHash(state, view);
    } finally {
      rendering = false;
    }
  }

  // ---------- autoplay fast path ----------
  // Each play tick used to rerun the full render(): rebuild the per-year step
  // options for EVERY panel year, the sidebar DOM, and the screen-reader table,
  // then setOption(notMerge:true) — ~11x the necessary work per frame. The
  // bubble chart is a timeline option, so the chart already holds every year's
  // step option from the last full render(); switching frames only needs the
  // timeline index plus the year-dependent DOM. Anything other than a play tick
  // (manual scrub, story/axis/selection/compare/deflate/log/group changes) still
  // goes through render(), which rebuilds the step options from current state.
  let suppressTimelineEvent = false;
  // SR table during play: rebuilding the 82-row mirror table every ~1.1s frame
  // is wasted DOM work for a sighted reader and churn for an AT one. Throttle it
  // mid-play; stopPlay() ends with a full render() so the final frame is exact.
  let srTableLastAt = 0;
  const SR_TABLE_PLAY_THROTTLE_MS = 900;
  function renderFrame() {
    const view = state.view;
    // Only the bubble chart is a timeline option; every other type (and any
    // year not in the panel) takes the full path.
    if (!view || state.chartType !== "bubbles") {
      render();
      return;
    }
    const idx = view.panel_years.indexOf(state.year);
    if (idx < 0) {
      render();
      return;
    }
    // The chart applies the prebuilt step option for this year (trails, compare
    // connectors, CI whiskers, arc quadrant/annotation blocks were all baked
    // per-year by the last full render). Suppress our own timelinechanged
    // handler: renderFrame does its DOM/hash updates itself, throttled.
    suppressTimelineEvent = true;
    try {
      chart.dispatchAction({ type: "timelineChange", currentIndex: idx });
    } finally {
      suppressTimelineEvent = false;
    }
    // Year-dependent DOM: stepper label + slider position, the finding box
    // (custom pairs compute live findings at the displayed year; presets carry
    // a "chart is showing YEAR" note), and the URL hash.
    renderYearControls(state, view, data, render);
    updateFindingBox(view);
    renderViewEvidence(view, data, state);
    writeHash(state, view);
    const now = Date.now();
    if (now - srTableLastAt >= SR_TABLE_PLAY_THROTTLE_MS) {
      srTableLastAt = now;
      renderSrTable(view, data, state, render);
    }
  }

  chart.on("timelinechanged", (e) => {
    if (suppressTimelineEvent) return; // renderFrame already did these updates
    const panel = (state.view && state.view.panel_years) || state.story.panel_years;
    state.year = panel[e.currentIndex];
    writeHash(state, state.view);
    if (state.view) renderSrTable(state.view, data, state, render);
  });

  let lastTapPsgc = null;
  let lastTapAt = 0;
  chart.on("click", (params) => {
    if (params.componentType !== "series") return;
    // Map mode: click a province to pin/unpin it (round-trips with bubble select).
    if (params.seriesId === "map") {
      const mpsgc = params.data && params.data.psgc;
      if (mpsgc) chooseArea(mpsgc, state, render);
      return;
    }
    if (params.seriesId !== "bubbles") return;
    const psgc = params.data && params.data.id;
    if (!psgc) return;
    renderLastTapPanel(params.data, state);
    if (IS_TOUCH) {
      // First tap: show tooltip + panel only. Second tap within 4s on the same
      // bubble: toggle selection. This stops touch users from pinning trails
      // accidentally while they are trying to read the tooltip.
      const now = Date.now();
      const isRepeat = psgc === lastTapPsgc && now - lastTapAt < 4000;
      lastTapPsgc = psgc;
      lastTapAt = now;
      if (isRepeat) {
        chooseArea(psgc, state, render);
        lastTapPsgc = null;
      }
      return;
    }
    chooseArea(psgc, state, render);
  });

  document.getElementById("log-toggle").addEventListener("click", () => {
    state.logX = !state.logX;
    render();
  });

  document.getElementById("deflate-toggle").addEventListener("click", () => {
    state.deflate = !state.deflate;
    render();
  });

  document.getElementById("extrap-toggle").addEventListener("click", () => {
    state.extrapolate = !state.extrapolate;
    render();
  });

  document.getElementById("chart-howto-dismiss").addEventListener("click", () => {
    state.howtoDismissed = true;
    persistHowtoDismissed();
    const howto = document.getElementById("chart-howto");
    if (howto) howto.hidden = true;
  });

  const noticeDismiss = document.getElementById("chart-notice-dismiss");
  if (noticeDismiss) noticeDismiss.addEventListener("click", hideChartNotice);

  // Optional indicator files that failed to fetch degraded to empty series
  // (population also drives bubble size). Tell the reader once, quietly.
  if (data.optionalFailures && data.optionalFailures.length) {
    console.warn("optional data files failed to load:", data.optionalFailures.map((f) => f.path));
    const optNotice = document.getElementById("optional-load-notice");
    if (optNotice) {
      optNotice.hidden = false;
      const populationFailed = failedIndicator(data, "population");
      optNotice.textContent = populationFailed
        ? t("trust.population_fallback", "Population data did not load. The plot uses equal-size bubbles. Refresh to retry.")
        : t("trust.optional_failure", "Some optional indicators are unavailable because their data did not load. Refresh to retry.");
    }
    // Without a signal, a corrupt or missing optional file degrades every
    // visitor's chart for weeks before anyone notices.
    track("soft_fail", { files: data.optionalFailures.map((failure) => failure.path).join(",").slice(0, 200) });
  }

  document.getElementById("csv").addEventListener("click", () => {
    track("export", { fmt: "csv", scope: "year" });
    downloadCsv(state.view || state.story, data, state);
  });

  document.getElementById("csv-all").addEventListener("click", () => {
    track("export", { fmt: "csv", scope: "all" });
    downloadCsv(state.view || state.story, data, state, true);
  });

  function downloadText(text, filename, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function viewBundle() {
    const view = state.view || state.story;
    const params = canonicalParams(state, view);
    params.delete("embed");
    const viewUrl = `${window.location.origin}${window.location.pathname}#${params.toString()}`;
    const ids = [...horizontalMeasures(view, state), view.y];
    const sourceIds = Object.fromEntries(
      ids.map((id) => [id, data.viewEvidence.indicators[id]?.source_ids || []]),
    );
    const artifactIds = Object.fromEntries(
      ids.map((id) => [
        id,
        data.manifest?.sha256_per_file?.[data.viewEvidence.indicators[id]?.source_id] || null,
      ]),
    );
    const pairName = view.isCustom ? `${view.x}-vs-${view.y}` : view.id;
    const citation = `dataviz.ph. ${view.headline}. ${viewUrl}. Build timestamp: ${data.manifest?.built_at || "unknown"}.`;
    return {
      canonical_state: { ...Object.fromEntries(params), year: state.year },
      csv_field_contract: CSV_HEADERS,
      citation,
      method_url: `${window.location.origin}/methodology`,
      view_url: viewUrl,
      source_ids: sourceIds,
      artifact_ids: artifactIds,
      build_timestamp: data.manifest?.built_at || "unknown",
      build_id: data.manifest?.sha256_per_file?.["view_evidence.json"] || "unknown",
      snapshot_ids: { philgeps: data.viewEvidence.procurement_status?.snapshot_identity || null },
      warnings: Object.fromEntries(ids.map((id) => [id, runtimeEvidence(data, id)?.warnings || []])),
      coverage: Object.fromEntries(ids.map((id) => [id, runtimeEvidence(data, id)?.coverage || []])),
    };
  }

  document.getElementById("metadata-json").addEventListener("click", () => {
    const view = state.view || state.story;
    const pairName = view.isCustom ? `${view.x}-vs-${view.y}` : view.id;
    downloadText(JSON.stringify(viewBundle(), null, 2) + "\n", `dataviz-ph-${pairName}-${state.year}-metadata.json`, "application/json");
  });

  document.getElementById("citation-text").addEventListener("click", () => {
    const view = state.view || state.story;
    const pairName = view.isCustom ? `${view.x}-vs-${view.y}` : view.id;
    downloadText(viewBundle().citation + "\n", `dataviz-ph-${pairName}-${state.year}-citation.txt`, "text/plain;charset=utf-8");
  });

  // Island-group focus filter: each legend row toggles its group in/out of the
  // active set. Empty set = everything at full strength.
  document.querySelectorAll(".legend-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const g = btn.dataset.group;
      if (!g) return;
      if (state.grp.has(g)) state.grp.delete(g);
      else state.grp.add(g);
      track("group_filter", { groups: [...state.grp].join(",") || "none" });
      render();
    });
  });

  // Chart-type strip: switch between bubble / line / bar.
  document.querySelectorAll(".chart-type-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = btn.dataset.type;
      if (!t || t === state.chartType) return;
      track("chart_type", { type: t });
      // Switching away from bubbles stops any running play loop.
      if (t !== "bubbles" && typeof window.__datavizph_stopPlay === "function") {
        window.__datavizph_stopPlay();
      }
      state.chartType = t;
      render();
    });
  });

  // Big yellow play button: drives a self-managed setInterval that steps the
  // year. ECharts' built-in timelinePlayChange action is unreliable when
  // autoPlay is false and controls are hidden, so we run our own loop.
  const bigPlay = document.getElementById("big-play");
  let playTimer = null;
  // Fires once when the loop reaches the last year on its own (not on manual
  // pause/abort). The arc sequencer uses it to advance to the next beat.
  let playOnComplete = null;
  function setPlayingState(playing) {
    if (bigPlay) {
      bigPlay.classList.toggle("playing", playing);
      bigPlay.setAttribute("aria-pressed", playing ? "true" : "false");
      bigPlay.setAttribute("aria-label", playing ? "pause timeline" : "play timeline");
    }
  }
  function stopPlay() {
    const wasPlaying = playTimer !== null;
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
    IS_AUTOPLAYING = false;
    playOnComplete = null;
    setPlayingState(false);
    // Announce the year we landed on (suppressed during the run). render() is
    // synchronous, so a render() that immediately follows in the same handler
    // supersedes this one before paint, no flicker.
    if (wasPlaying) render();
  }
  const panelYears = () =>
    (state.view && state.view.panel_years) || state.story.panel_years;
  // One autoplay step: advance to the next panel year and draw it via the fast
  // path (renderFrame reuses the timeline step options already on the chart
  // instead of rebuilding every year's option; non-timeline chart types fall
  // back to a full render inside renderFrame). Returns false at the panel end.
  function playTick() {
    const cur = panelYears();
    const idx = cur.indexOf(state.year);
    if (idx < 0 || idx >= cur.length - 1) return false;
    state.year = cur[idx + 1];
    renderFrame();
    return true;
  }
  function startPlay(onComplete) {
    if (playTimer) return;
    if (state.chartType === "line") return;
    playOnComplete = onComplete || null;
    // If we're sitting on the last year, rewind to the first so play means
    // "watch the full animation" rather than "do nothing."
    let ys = panelYears();
    if (state.year === ys[ys.length - 1]) {
      state.year = ys[0];
      render();
      ys = panelYears();
    }
    setPlayingState(true);
    IS_AUTOPLAYING = true;
    // The speed control scales free-explore playback only. The guided arc keeps
    // its scripted pacing (its beat timers assume the 1x sweep duration).
    const speedFactor = state.arc ? 1 : state.speed || 1;
    const interval = (ys.length <= 3 ? 1500 : 1100) / speedFactor;
    playTimer = setInterval(() => {
      if (!playTick()) {
        const cb = playOnComplete;
        stopPlay();
        if (cb) cb();
      }
    }, interval);
  }
  // Expose for the chart-type strip handler so switching away from bubbles
  // stops the timer.
  window.__datavizph_stopPlay = stopPlay;
  window.__datavizph_startPlay = startPlay;
  // Read-mostly test accessors (same pattern as __datavizph_chartOption): the
  // perf script and browser tests time the full render vs the play-tick frame
  // path directly instead of guessing from wall-clock playback.
  window.__datavizph_render = render;
  window.__datavizph_chooseArea = (psgc) => chooseArea(psgc, state, render);
  window.__datavizph_playTick = playTick;
  // Read-only: true while the autoplay interval is armed. Lets the visibility
  // pause/resume test assert timer state without racing wall-clock year advance.
  window.__datavizph_playing = () => playTimer !== null;
  if (bigPlay) {
    bigPlay.addEventListener("click", () => {
      if (state.chartType === "line") return;
      if (playTimer) stopPlay();
      else startPlay();
    });
  }

  // Playback speed: cycles 1x -> 2x -> 0.5x. Applies mid-play by restarting
  // the interval at the new pace (the arc keeps its own scripted timing).
  const SPEED_CYCLE = [1, 2, 0.5];
  const speedBtn = document.getElementById("play-speed");
  if (speedBtn) {
    speedBtn.addEventListener("click", () => {
      const idx = SPEED_CYCLE.indexOf(state.speed);
      state.speed = SPEED_CYCLE[(idx + 1) % SPEED_CYCLE.length];
      track("play_speed", { speed: state.speed });
      if (playTimer && !state.arc) {
        const cb = playOnComplete;
        clearInterval(playTimer);
        playTimer = null;
        startPlay(cb);
      }
      render(); // refresh the button label + hash
    });
  }

  // ---------- Guided narrative arc (Rosling: hook -> reveal -> twist -> release) ----------
  // A small scene sequencer that scripts the default first-visit view into a
  // 4-beat story, then hands control back to the explorer. Every beat drives the
  // same render() path a user click uses, so nothing here forks the chart engine.
  const ARC_SEEN_KEY = "datavizph_arc_seen_v1";
  // Fallback chain: localStorage (persists) -> sessionStorage (tab-lifetime) ->
  // in-memory flag (private browsing where both storages throw). Without the chain
  // a private-browsing visitor replays the arc on every page load within the same
  // tab, which is disruptive once they've already dismissed it.
  let _arcSeenMemory = false;
  function readArcSeen() {
    try {
      if (localStorage.getItem(ARC_SEEN_KEY) === "1") return true;
    } catch {
      /* localStorage unavailable */
    }
    try {
      if (sessionStorage.getItem(ARC_SEEN_KEY) === "1") return true;
    } catch {
      /* sessionStorage unavailable */
    }
    return _arcSeenMemory;
  }
  function writeArcSeen() {
    _arcSeenMemory = true;
    try {
      localStorage.setItem(ARC_SEEN_KEY, "1");
      return;
    } catch {
      /* localStorage unavailable — try sessionStorage */
    }
    try {
      sessionStorage.setItem(ARC_SEEN_KEY, "1");
    } catch {
      /* both unavailable; in-memory flag is set above */
    }
  }

  const replayBtn = document.getElementById("replay-arc");
  const skipBtn = document.getElementById("arc-skip");
  const startChoice = document.getElementById("story-start");
  const playGuidedBtn = document.getElementById("play-guided-story");
  const exploreBtn = document.getElementById("explore-data");
  const showReplay = (show) => {
    if (replayBtn) replayBtn.hidden = !show;
  };
  const showSkip = (show) => {
    if (skipBtn) skipBtn.hidden = !show;
  };
  const showStartChoice = (show) => {
    if (startChoice) startChoice.hidden = !show;
  };
  // The first-use choice removes itself from the page, so the button that was
  // pressed disappears and focus falls to the body unless it is moved here.
  const focusChart = () => {
    const chartEl = document.getElementById("chart");
    if (chartEl) queueMicrotask(() => chartEl.focus());
  };
  function pulseControls() {
    if (bigPlay) {
      bigPlay.classList.add("arc-pulse");
      setTimeout(() => bigPlay.classList.remove("arc-pulse"), 1800);
    }
  }

  // Story + finding lookups for live annotation copy. Rho is read from the data,
  // never typed in, so the on-chart number can't drift from the finding box.
  const spendStory = data.stories.find((s) => s.id === "spend-vs-poverty");
  const gdpStory = data.stories.find((s) => s.id === "gdp-vs-poverty");
  const fmtRho = (r) => {
    if (!Number.isFinite(r)) return "unavailable";
    const v = (Math.sign(r) * Math.round(Math.abs(r) * 100)) / 100;
    return (v < 0 ? "−" : "+") + Math.abs(v).toFixed(2);
  };

  let arcRunning = false;
  let arcPriorSel = null;
  let arcTimers = [];
  // Switch the arc onto a preset story exactly the way a tab click does: reset the
  // X/Y indicator overrides and the log default too, or makeView() keeps the old
  // axis indicators and the chart never actually changes axes.
  const arcSetStory = (s) => {
    state.story = s;
    state.xIndicator = s.x;
    state.yIndicator = s.y;
    state.logX = !!s.default_log_x;
  };
  // Arc waits track their fire deadline so the visibility handler can freeze the
  // chain when the tab is backgrounded and re-arm it with the remaining time on
  // return, instead of letting a ~24s scripted story run on unseen in a hidden tab.
  const arcWait = (ms, fn) => {
    const entry = { fn, deadline: performance.now() + ms, id: null };
    entry.id = setTimeout(() => {
      const i = arcTimers.indexOf(entry);
      if (i >= 0) arcTimers.splice(i, 1);
      fn();
    }, ms);
    arcTimers.push(entry);
    return entry.id;
  };
  const clearArcTimers = () => {
    arcTimers.forEach((e) => clearTimeout(e.id));
    arcTimers = [];
  };
  const setArc = (beat) => {
    state.arc = beat;
    render();
  };

  // Cross-fade the chart between two stories (the twist) so the axis swap reads as
  // a transition, not a reload. Reduced motion: swap instantly.
  function arcCrossfade(swap, done) {
    if (REDUCE_MOTION) {
      swap();
      render();
      if (done) done();
      return;
    }
    root.classList.add("arc-dim");
    arcWait(420, () => {
      swap();
      render();
      arcWait(40, () => {
        root.classList.remove("arc-dim");
        if (done) done();
      });
    });
  }

  function abortArc() {
    if (!arcRunning && !state.arc) return;
    clearArcTimers();
    if (playTimer) stopPlay();
    arcRunning = false;
    state.arc = null;
    if (arcPriorSel) state.sel = arcPriorSel;
    arcPriorSel = null;
    root.classList.remove("arc-dim");
    render();
    showReplay(true);
    showSkip(false);
  }

  function runArc() {
    if (arcRunning) return;
    // Never narrate inside an iframe: an embed is someone else's page, and the
    // chrome the arc relies on (skip/replay, finding box) is hidden there.
    if (state.embed) return;
    if (REDUCE_MOTION) {
      // Reduced motion drops the animation, not the story. Land straight on the
      // beat the animation exists to reach: the spend story at its last year,
      // the median-split quadrant, and the non-result stated on the chart. No
      // timers, no autoplay, no cross-fade.
      stopPlay();
      writeArcSeen();
      showStartChoice(false);
      showSkip(false);
      arcSetStory(spendStory);
      state.sel = new Set();
      // Reference the same preset year as the finding while preserving the selected year.
      setArc({
        beat: "reveal-end",
        dim: false,
        quadrant: true,
        annotation: {
          pos: "lowerLeft",
          color: "#111",
          text: `DPWH awards and poverty in ${spendStory.finding.year}`,
          sub: `Rank correlation ρ = ${fmtRho(spendStory.finding.spearman)}. The shaded area is above both medians.`,
        },
      });
      showReplay(true);
      focusChart();
      return;
    }
    // Stop any live autoplay loop so startPlay() in beat REVEAL doesn't early-return.
    stopPlay();
    arcRunning = true;
    arcPriorSel = new Set(state.sel);
    showReplay(false);
    showSkip(true);

    // Open on the spend-vs-poverty story, clean selection, the site's default
    // (2018-real) inflation mode for full defensibility. Real DPWH spend can't be
    // computed before the CPI base year, so the sweep starts at 2018 (the same
    // floor the default autoplay uses) rather than the 2014 panel start, which
    // would show empty frames.
    arcSetStory(spendStory);
    state.chartType = "bubbles";
    state.sel = new Set();
    const sy = spendStory.panel_years;
    const arcFirstYear =
      DEFLATABLE_INDICATORS.has(spendStory.x) && state.deflate
        ? Math.max(sy[0], CPI_BASE_YEAR)
        : sy[0];
    state.year = arcFirstYear;

    // BEAT 0 - HOOK: state the assumption, dim the cloud, let it land.
    setArc({
      beat: "hook",
      dim: true,
      quadrant: false,
      annotation: {
        pos: "center",
        color: "#111",
        text: "How do awards compare with poverty?",
        sub: "Each bubble shows one area. Higher means a larger share of families in poverty.",
      },
    });

    arcWait(4600, () => {
      // BEAT 1 - REVEAL: play 2018->2024, shade the upper-right, the cloud holds.
      state.year = arcFirstYear;
      setArc({
        beat: "reveal",
        dim: false,
        quadrant: true,
        annotation: {
          pos: "lowerLeft",
          color: "#0e7c86",
          text: "Watch how the areas move.",
          sub: "Further right means more DPWH contract value awarded per person.",
        },
      });
      startPlay(() => {
        // Landed on the last year: state the non-result.
        setArc({
          beat: "reveal-end",
          dim: false,
          quadrant: true,
          annotation: {
            pos: "lowerLeft",
            color: "#111",
            text: `DPWH awards and poverty in ${spendStory.finding.year}`,
            sub: `Rank correlation ρ = ${fmtRho(spendStory.finding.spearman)}. The shaded area is above both medians.`,
          },
        });
        arcWait(3600, beatSpecific);
      });
    });

    function beatSpecific() {
      // Return to a survey year before explaining uncertainty.
      state.year = spendStory.finding.year;
      state.sel = new Set();
      setArc({
        beat: "specific",
        dim: false,
        quadrant: false,
        annotation: {
          pos: "lowerRight",
          color: "#c53030",
          text: "Check the survey years.",
          sub: `PSA survey years in this view: ${anchorYearsOf("poverty", data).join(", ")}. Other years are estimates.`,
        },
      });
      arcWait(5400, beatTwist);
    }

    function beatTwist() {
      // BEAT 3 - TWIST: switch the X axis to wealth; the diagonal appears.
      arcCrossfade(
        () => {
          arcSetStory(gdpStory);
          state.sel = new Set();
          state.year = gdpStory.default_year; // 2023
          state.arc = {
            beat: "twist",
            dim: false,
            quadrant: false,
            annotation: {
              pos: "lowerLeft",
              color: "#0e7c86",
              text: `GDP per person and poverty in ${gdpStory.finding.year}`,
              sub: `Rank correlation ρ = ${fmtRho(gdpStory.finding.spearman)}. This comparison cannot establish cause.`,
            },
          };
        },
        () => arcWait(6400, beatRelease),
      );
    }

    function beatRelease() {
      // BEAT 4 - RELEASE: hand the explorer over.
      setArc({
        beat: "release",
        dim: false,
        quadrant: false,
        annotation: {
          pos: "lowerLeft",
          color: "#595959",
          text: "Now explore it yourself.",
          sub: "Pick a year, a province, or compare two paths. Every figure here is open data.",
        },
      });
      pulseControls();
      arcWait(4400, () => {
        // Full arc completed: mark it seen so returning visits skip to gentle autoplay.
        writeArcSeen();
        track("arc_complete");
        state.arc = null;
        arcRunning = false;
        arcPriorSel = null;
        render(); // first clean hash write of the post-arc view
        showReplay(true);
        showSkip(false);
      });
    }
  }

  // First deliberate user gesture during the arc hands control to the explorer.
  // A scroll (pointerdown + move >= 10px) must NOT abort the arc — the user is
  // just scrolling past. Only a tap (pointerup at nearly the same position as
  // pointerdown) aborts. We never call stopImmediatePropagation/preventDefault so
  // the aborting tap's click still reaches the freshly-restored explorer UI.
  // Keydown still aborts (but no preventDefault so Tab/Space work normally).
  let _arcTapOrigin = null;
  const TAP_THRESHOLD_PX = 10;
  const arcPointerDown = (e) => {
    if (!arcRunning && !state.arc) return;
    if (e.target && e.target.closest && e.target.closest("#arc-skip, #replay-arc")) return;
    _arcTapOrigin = { x: e.clientX, y: e.clientY };
  };
  const arcPointerUp = (e) => {
    if (!arcRunning && !state.arc) return;
    if (e.target && e.target.closest && e.target.closest("#arc-skip, #replay-arc")) return;
    if (!_arcTapOrigin) return;
    const dx = e.clientX - _arcTapOrigin.x;
    const dy = e.clientY - _arcTapOrigin.y;
    _arcTapOrigin = null;
    // Scroll-like gesture: don't abort.
    if (Math.sqrt(dx * dx + dy * dy) >= TAP_THRESHOLD_PX) return;
    writeArcSeen();
    track("arc_abort", { via: "tap", beat: state.arc ? state.arc.beat : "" });
    abortArc();
  };
  const arcKeyGuard = (e) => {
    if (!arcRunning && !state.arc) return;
    if (e.target && e.target.closest && e.target.closest("#arc-skip, #replay-arc")) return;
    // No preventDefault: Tab, Space, arrow keys must reach their targets.
    writeArcSeen();
    track("arc_abort", { via: "key", beat: state.arc ? state.arc.beat : "" });
    abortArc();
  };
  document.addEventListener("pointerdown", arcPointerDown, true);
  document.addEventListener("pointerup", arcPointerUp, true);
  window.addEventListener("keydown", arcKeyGuard, true);
  if (skipBtn) {
    skipBtn.addEventListener("click", (e) => {
      e.preventDefault();
      // Explicit skip counts as seen: don't replay on next visit.
      writeArcSeen();
      track("arc_skip", { beat: state.arc ? state.arc.beat : "" });
      abortArc();
    });
  }
  if (replayBtn) {
    replayBtn.addEventListener("click", (e) => {
      e.preventDefault();
      showReplay(false);
      runArc();
    });
  }
  if (playGuidedBtn) {
    playGuidedBtn.addEventListener("click", () => {
      showStartChoice(false);
      runArc();
    });
  }
  if (exploreBtn) {
    exploreBtn.addEventListener("click", () => {
      writeArcSeen();
      showStartChoice(false);
      showReplay(true);
      // The button the reader just pressed leaves the page, so send focus to the
      // chart instead of dropping it back on the document body (WCAG 2.4.3).
      focusChart();
    });
  }
  window.__datavizph_runArc = runArc;
  // Read-only accessor for the current arc beat (null in free explore). Lets tests
  // and the screenshot harness sync to a beat deterministically instead of racing
  // wall-clock timers.
  window.__datavizph_arcBeat = () => (state.arc ? state.arc.beat : null);
  // Read-only accessor for the rendered ECharts option (titles, grids, series).
  // Canvas text is invisible to the DOM, so browser tests assert through this.
  window.__datavizph_chartOption = () => chart.getOption();

  // Pause autoplay + the guided arc while the tab is hidden; resume on return.
  // Without this the play setInterval and the arc's chained setTimeouts keep
  // firing in a backgrounded tab, so a visitor who tab-switches mid-arc comes
  // back past the story they came to watch.
  let _hiddenResumePlay = null; // { cb } captured when autoplay was running at hide
  let _hiddenArcWaits = null; // [{ fn, remaining }] for the frozen arc chain
  function pauseForHidden() {
    if (playTimer) {
      _hiddenResumePlay = { cb: playOnComplete };
      clearInterval(playTimer);
      playTimer = null;
    }
    if (arcTimers.length) {
      const now = performance.now();
      _hiddenArcWaits = arcTimers.map((e) => ({
        fn: e.fn,
        remaining: Math.max(0, e.deadline - now),
      }));
      arcTimers.forEach((e) => clearTimeout(e.id));
      arcTimers = [];
    }
  }
  function resumeFromHidden() {
    if (_hiddenArcWaits) {
      const waits = _hiddenArcWaits;
      _hiddenArcWaits = null;
      waits.forEach((w) => arcWait(w.remaining, w.fn));
    }
    if (_hiddenResumePlay) {
      const { cb } = _hiddenResumePlay;
      _hiddenResumePlay = null;
      // Re-arm the loop; startPlay only rewinds if we're sitting on the last year,
      // which can't happen while a tick interval was still pending.
      startPlay(cb);
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pauseForHidden();
    else resumeFromHidden();
  });

  // Use the same vector composition for both formats. Keep the plotted option
  // and wrap it in a page with the titles and evidence that otherwise live in HTML.
  function exportChartSvg(view) {
    const type = state.chartType;
    const isScatter = type === "bubbles" || type === "panels";
    const isLine = type === "line";
    const compare = type === "bubbles" ? state.compareYear : null;
    const xIds = type === "panels" ? [PANELS_LEFT_X, PANELS_RIGHT_X] :
      type === "bubbles" ? [view.x] : [];
    const ids = [...xIds, view.y];
    const years = isLine ? view.panel_years : [state.year, compare].filter(Boolean);
    const axisLabel = (id) => {
      const label = indicatorName(id, data);
      if (id === "poverty_change_pp") return label.includes("(pp)") ? label : label + " (percentage points)";
      return label + " · " + unitFor(id, state);
    };
    const region = isRegionView(view, data);
    const yearLabel = isLine ? years[0] + " to " + years.at(-1) : years.join(" compared with ");
    const context = region ? "Philippine regions" : "81 historical provinces and Metro Manila";
    const measure = axisLabel(view.y);
    const measures = type === "map" ? ["Color scale · " + measure] :
      type === "bar" ? ["Horizontal axis · " + measure] :
      ["Vertical axis · " + measure, "Horizontal axis · " +
        (xIds.length ? xIds.map(axisLabel).join(" / ") : "Calendar year")];
    const sources = [...new Set(ids.map(id => data.indicators[id]?.source).filter(Boolean))];
    const sourcesLine = "Sources · " + sources.join(" / ");
    const notes = [];
    if (isScatter) notes.push("Associations do not establish cause.");
    if (ids.some(id => AWARDS_INDICATORS.has(id))) {
      notes.push("Contract awards exclude disbursements. BARMM province values are lower bounds.");
    }
    const units = Object.keys(unitsOf(view, data));
    const basis = new Set();
    for (const id of ids) {
      for (const year of years) {
        for (const code of units) {
          const row = lookupRow(id, code, year, data);
          if (row) basis.add(rowBasis(id, row, state));
        }
      }
    }
    const estimates = ["interpolated", "held", "projected"].filter(item => basis.has(item));
    if (estimates.length) notes.push("Includes estimated values (" + estimates.join(", ") + ").");
    if (type === "map") notes.push("Grey indicates an unavailable estimate.");
    if (compare && compare !== state.year) notes.push("Outlined markers show " + compare + ".");

    const opt = chart.getOption();
    opt.animation = false;
    opt.backgroundColor = "#fff";
    if (isLine) {
      // Mobile line views reserve less room for names beside each highlighted
      // series. Restore that room when the exported plot has a wider canvas.
      for (const grid of opt.grid || []) grid.right = 160;
    }
    const width = Math.max(860, chart.getWidth());
    const height = Math.max(440, chart.getHeight(), type === "bar" ?
      20 * (opt.series?.find(s => s.id === "ranks")?.data?.length || 0) + 90 : 0);
    const scope = type === "bubbles" ? opt.series?.find(s => s.id === "bubbles")?.data?.length :
      type === "bar" ? opt.series?.find(s => s.id === "ranks")?.data?.length :
      type === "map" ? opt.series?.find(s => s.id === "map")?.data?.filter(r => r.value != null).length :
      isLine ? opt.series?.filter(s => s.id.startsWith("line_")).length : null;
    if (scope != null) notes.push(scope + " of " + units.length + " areas " +
      (isLine ? "have data in the period." : "shown for " + state.year + "."));

    const renderer = echarts.init(null, null, { renderer: "svg", ssr: true, width, height });
    let plot;
    try {
      renderer.setOption(opt);
      plot = new DOMParser().parseFromString(renderer.renderToSVGString(), "image/svg+xml").documentElement;
    } finally {
      renderer.dispose();
    }
    if (plot.localName !== "svg") throw new Error("Chart did not render as SVG");

    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const add = (tag, attrs, text) => {
      const el = document.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
      if (text) el.textContent = text;
      svg.append(el);
      return el;
    };
    const title = type === "bubbles" || type === "panels" ? view.headline : indicatorName(view.y, data);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-labelledby", "export-title export-description");
    svg.setAttribute("width", width);
    add("title", { id: "export-title" }, title);
    add("desc", { id: "export-description" }, [yearLabel, context, ...measures, sourcesLine, ...notes].join(". "));
    const background = add("rect", { x: 0, y: 0, width, fill: "#fff" });
    const metric = document.createElement("canvas").getContext("2d");
    let y = 31;
    function line(value, { fontSize = 14, bold = false, color = "#374151" } = {}) {
      const weight = bold ? 700 : 400;
      const family = "Arial, sans-serif";
      metric.font = weight + " " + fontSize + "px Arial";
      const draw = text => {
        add("text", { x: 26, y, fill: color, "font-family": family,
          "font-size": fontSize, "font-weight": weight }, text);
        y += fontSize + 7;
      };
      let words = "";
      for (const word of value.split(/\s+/)) {
        const next = words ? words + " " + word : word;
        if (words && metric.measureText(next).width > width - 54) {
          draw(words);
          words = word;
        } else {
          words = next;
        }
      }
      if (words) draw(words);
    }
    line("dataviz.ph · " + yearLabel + " · " + context, { bold: true, color: "#0a5f67" });
    y += 8;
    line(title, { fontSize: 25, bold: true, color: "#15202b" });
    for (const text of measures) line(text);
    const plotTop = y - 11;
    plot.setAttribute("y", plotTop);
    svg.append(plot);
    y = plotTop + height + 14;

    if (type !== "map") {
      if (isScatter && state.colorBy === "yq") {
        line("Color · Lighter to darker shades mark lower to higher Y values.");
      } else {
        let x = 26;
        for (const [group, color] of Object.entries(PALETTE)) {
          const label = ISLAND_LABEL[group];
          add("circle", { cx: x + 5, cy: y - 4, r: 5, fill: color });
          add("text", { x: x + 14, y, "font-family": "Arial, sans-serif",
            "font-size": 14, fill: "#374151" }, label);
          x += 58 + label.length * 5;
        }
        y += 21;
      }
    }
    if (isScatter && !region && state.sizeBy === "pop") {
      line("Bubble size · 2020 Census population");
    }
    line(sourcesLine, { bold: true });
    for (const note of notes) line(note);
    svg.setAttribute("height", y + 6);
    svg.setAttribute("viewBox", "0 0 " + width + " " + (y + 6));
    background.setAttribute("height", y + 6);
    return new XMLSerializer().serializeToString(svg);
  }

  async function downloadChart(format) {
    track("export", { fmt: format });
    const view = state.view || state.story;
    const name = view.isCustom ? (view.x + "-vs-" + view.y) : view.id;
    const filename = "dataviz-ph-" + name + "-" + state.year + "." + format;
    try {
      const svg = exportChartSvg(view);
      let blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      if (format === "png") {
        const image = new Image();
        // The site CSP allows data images. A blob image would be blocked there.
        image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth * 2;
        canvas.height = image.naturalHeight * 2;
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
        if (!blob) throw new Error("Chart image is too large");
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      console.error(format + " export failed", e);
      showChartNotice(format.toUpperCase() + " export failed. Try another format.");
      track("client_error", {
        message: format + "_export: " + String(e?.message || e).slice(0, 160),
        source: format + "-export",
      });
    }
  }
  for (const format of ["png", "svg"]) {
    document.getElementById(format).addEventListener("click", () => downloadChart(format));
  }

  // Bubble encoding selectors (color-by / size-by).
  const colorBySel = document.getElementById("color-by");
  if (colorBySel) {
    colorBySel.addEventListener("change", () => {
      state.colorBy = colorBySel.value === "yq" ? "yq" : "island";
      track("encode", { colorBy: state.colorBy, sizeBy: state.sizeBy });
      render();
    });
  }
  const sizeBySel = document.getElementById("size-by");
  if (sizeBySel) {
    sizeBySel.addEventListener("change", () => {
      state.sizeBy = sizeBySel.value === "eq" ? "eq" : "pop";
      track("encode", { colorBy: state.colorBy, sizeBy: state.sizeBy });
      render();
    });
  }

  // EN <-> Tagalog toggle. The button shows the language you would switch TO.
  const langBtn = document.getElementById("lang-toggle");
  function syncLangButton() {
    if (!langBtn) return;
    langBtn.textContent = LANG === "tl" ? "EN" : "TL";
    langBtn.setAttribute(
      "aria-label",
      LANG === "tl" ? "Switch to English" : "Lumipat sa Tagalog",
    );
  }
  syncLangButton();
  if (langBtn) {
    langBtn.addEventListener("click", async () => {
      const next = LANG === "tl" ? "en" : "tl";
      if (next === "tl" && !TL_DICT) {
        TL_DICT = await fetchJson("locales/tl.json").catch(() => null);
        if (!TL_DICT) {
          showChartNotice("Tagalog strings could not load. Staying in English.");
          return;
        }
      }
      LANG = next;
      persistLang(LANG);
      track("lang", { lang: LANG });
      applyStaticLocale();
      syncLangButton();
      render();
      const optNotice = document.getElementById("optional-load-notice");
      if (optNotice && data.optionalFailures.length) {
        optNotice.textContent = failedIndicator(data, "population")
          ? t("trust.population_fallback", "Population data did not load. The plot uses equal-size bubbles. Refresh to retry.")
          : t("trust.optional_failure", "Some optional indicators are unavailable because their data did not load. Refresh to retry.");
      }
      // Be honest that the Tagalog layer is partial: the first-read surface and
      // controls are translated, but the methodology, footer, and the public-data
      // disclaimer stay in English. Saying "beta" reads as in-progress, not broken.
      if (next === "tl") {
        showChartNotice(
          "Beta pa ang salin sa Tagalog. Nasa Ingles pa ang ilang label, ang metodolohiya, at ang babala sa datos.",
        );
      }
    });
  }

  document.getElementById("year-prev").addEventListener("click", () => {
    stepYear(state, -1, render);
  });

  const mobileControlsToggle = document.getElementById("mobile-controls-toggle");
  const findPlace = document.getElementById("mobile-find-place");
  const focusAreaSearch = () => queueMicrotask(() => document.getElementById("search")?.focus());
  findPlace.addEventListener("click", () => {
    state.mobileControlsOpen = true;
    render();
    focusAreaSearch();
  });
  mobileControlsToggle.addEventListener("click", () => {
    state.mobileControlsOpen = !state.mobileControlsOpen;
    render();
    if (state.mobileControlsOpen) {
      focusAreaSearch();
    }
  });

  const storyMenu = document.getElementById("story-menu-toggle");
  storyMenu.addEventListener("click", () => {
    setStoryMenuOpen(storyMenu.getAttribute("aria-expanded") !== "true");
  });
  document.getElementById("story-selector").addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || storyMenu.getAttribute("aria-expanded") !== "true") return;
    event.stopPropagation();
    setStoryMenuOpen(false);
    storyMenu.focus();
  });

  document.getElementById("mobile-trust-link").addEventListener("click", () => {
    const trust = document.getElementById("view-trust");
    const summary = trust?.querySelector(":scope > summary");
    if (!trust || !summary) return;
    trust.open = true;
    summary.scrollIntoView({ block: "start" });
    summary.focus();
  });
  document.getElementById("year-next").addEventListener("click", () => {
    stepYear(state, +1, render);
  });

  document.getElementById("share").addEventListener("click", async () => {
    track("share_link");
    const status = document.getElementById("share-status");
    try {
      await navigator.clipboard.writeText(window.location.href);
      const btn = document.getElementById("share");
      const prev = btn.textContent;
      btn.textContent = "Copied";
      if (status) status.textContent = "Link copied to clipboard.";
      setTimeout(() => {
        btn.textContent = prev;
        if (status) status.textContent = "";
      }, 1800);
    } catch (e) {
      console.error("clipboard failed", e);
      if (status)
        status.textContent =
          "Could not copy. Long-press the address bar instead.";
    }
  });

  // Copy a ready-to-paste iframe snippet for the current view. Same clipboard
  // try/fallback pattern as the copy-link button above.
  document.getElementById("embed-code").addEventListener("click", async () => {
    track("embed_copy");
    const status = document.getElementById("share-status");
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    params.set("embed", "1");
    const src = `https://dataviz.ph/#${params.toString()}`;
    const code =
      `<iframe src="${escapeHtml(src)}" width="800" height="560" ` +
      `style="border:0;width:100%;max-width:800px" loading="lazy" ` +
      `title="dataviz.ph: ${escapeHtml(document.getElementById("story-headline").textContent)}"></iframe>`;
    try {
      await navigator.clipboard.writeText(code);
      const btn = document.getElementById("embed-code");
      const prev = btn.textContent;
      btn.textContent = "Copied";
      if (status) status.textContent = "Embed code copied to clipboard.";
      setTimeout(() => {
        btn.textContent = prev;
        if (status) status.textContent = "";
      }, 1800);
    } catch (e) {
      console.error("clipboard failed", e);
      if (status)
        status.textContent =
          "Could not copy the embed code. Copy the page link and add &embed=1 to it.";
    }
  });

  wireSearch(document.getElementById("search"), data, state, render);

  let lastControlFocusId = null;
  document.addEventListener("focusin", (e) => {
    if (e.target.closest?.("#controls")) lastControlFocusId = e.target.id;
  });

  // Keyboard year scrubbing works only from a non-interactive chart surface.
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.mobileControlsOpen) {
      state.mobileControlsOpen = false;
      render();
      queueMicrotask(() => mobileControlsToggle.focus());
      return;
    }
    const target = e.target;
    if (
      target &&
      target.closest &&
      target.closest(
        "a[href], button, input, textarea, select, summary, [contenteditable]:not([contenteditable='false']), [role=button], [role=combobox], [role=link], [role=listbox], [role=menuitem], [role=option]",
      )
    ) {
      return;
    }
    const panel = (state.view && state.view.panel_years) || state.story.panel_years;
    if (e.key === "ArrowRight") {
      stepYear(state, +1, render);
    } else if (e.key === "ArrowLeft") {
      stepYear(state, -1, render);
    } else if (e.key === "Home" || e.key === "End") {
      // Home and End belong to the page. Scrub only while the chart holds focus,
      // otherwise one press both scrolled the document and jumped the year.
      const chartEl = document.getElementById("chart");
      if (!chartEl || !chartEl.contains(document.activeElement)) return;
      e.preventDefault();
      state.year = e.key === "Home" ? panel[0] : panel[panel.length - 1];
      render();
    }
  });

  new ResizeObserver(() => chart.resize()).observe(document.getElementById("chart"));
  window.matchMedia("(max-width: 700px)").addEventListener("change", () => {
    if (state.chartType === "panels") render();
  });
  window.addEventListener("resize", () => {
    const activeId = document.activeElement?.id || lastControlFocusId;
    syncMobileControlShell(state, data);
    const active = activeId && document.getElementById(activeId);
    if (active && active.offsetParent) active.focus();
  });
  window.addEventListener("hashchange", () => {
    if (state.arc) abortArc();
    // Pure in-page anchors (e.g. #methodology) carry no chart state. Ignore them
    // so an anchor click never resets the visualization to defaults.
    const rawHash = window.location.hash.replace(/^#/, "");
    if (rawHash && !/[=&]/.test(rawHash)) return;
    const next = parseHash(data.stories);
    state.story = next.story;
    state.xIndicator = next.xIndicator;
    state.yIndicator = next.yIndicator;
    state.year = next.year;
    state.compareYear = next.compareYear;
    state.logX = next.logX;
    state.sel = next.sel;
    state.deflate = next.deflate;
    state.extrapolate = next.extrapolate;
    state.grp = next.grp;
    state.speed = next.speed;
    state.colorBy = next.colorBy;
    state.sizeBy = next.sizeBy;
    if (next.embed !== state.embed) {
      state.embed = next.embed;
      syncEmbedMode();
      chart.resize();
    }
    // If chart type changes via URL nav, stop any running play loop so the
    // year-stepper doesn't keep firing while the chart re-renders as a
    // non-bubble view.
    if (next.chartType !== state.chartType) {
      if (typeof window.__datavizph_stopPlay === "function") {
        window.__datavizph_stopPlay();
      }
      state.chartType = next.chartType;
    }
    render();
  });

  render();

  if (!initial.hadHash) {
    // Start from a year that has data in the current deflate mode so viewers
    // don't watch empty frames before bubbles appear. With deflate=real we can't
    // render pre-CPI-base years, so start at CPI_BASE_YEAR.
    const panel = state.view.panel_years;
    const safeFirstYear =
      DEFLATABLE_INDICATORS.has(state.view.x) && state.deflate
        ? Math.max(panel[0], CPI_BASE_YEAR)
        : panel[0];
    state.year = panel.includes(safeFirstYear) ? safeFirstYear : panel[0];
    render();

    // Keep every first and returning view static. Readers choose whether to run
    // the guided narrative, including when reduced motion is active.
    if (readArcSeen()) showReplay(true);
    else showStartChoice(true);
  }
}

main().catch((e) => {
  console.error(e);
  track("client_error", {
    message: String((e && e.message) || e).slice(0, 200),
    source: "load",
  });
  const root = document.getElementById("chart");
  root.replaceChildren();
  const msg = document.createElement("div");
  msg.id = "loading";
  msg.setAttribute("role", "alert");
  const text = document.createElement("p");
  text.textContent =
    "Chart could not load. Refresh the page, or check the browser console for details.";
  msg.appendChild(text);
  const retry = document.createElement("button");
  retry.type = "button";
  retry.id = "retry-load";
  retry.textContent = "Retry";
  retry.addEventListener("click", () => location.reload());
  msg.appendChild(retry);
  root.appendChild(msg);
  // Without data every control is dead weight; hide the shell so the page does
  // not look interactive when nothing behind it works.
  for (const id of ["controls", "chart-type-strip", "chart-toolbar", "story-selector", "big-play", "view-evidence-panel"]) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
  }
});
