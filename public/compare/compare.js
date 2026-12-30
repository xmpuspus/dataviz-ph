import { seriesSource } from "../series-source.js";

// Every row on this page comes from a published year. Never use a filled
// survey year, the 2020 population proxy, or a cross-grain substitution.
const byId = id => document.getElementById(id);
const select = id => byId(id).value;
const sources = {
  poverty: ["poverty", "Families below the poverty line"],
  subsistence_incidence: ["subsistence", "Families below the food threshold"],
  poverty_poor_families: ["poverty_depth", "Families in poverty (thousands)"],
  poverty_income_gap: ["poverty_depth", "Income gap"],
  poverty_poverty_gap: ["poverty_depth", "Poverty gap"],
  poverty_severity: ["poverty_depth", "Poverty severity"],
  gdp_per_capita: ["gdp_per_capita", "GDP per person (2018 pesos)"],
  population: ["population", "Census population"],
  region_poverty: ["region_poverty", "Families below the poverty line"],
  region_cpi_yoy_pct: ["region_cpi_yoy_pct", "Annual inflation"],
};
function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
const cache = new Map();
async function load(file) {
  if (!cache.has(file)) cache.set(file, fetch(`/data/${file}.json`, { cache: "no-cache" }).then(r => {
    if (!r.ok) throw new Error(file);
    return r.json();
  }).catch(error => {
    cache.delete(file);
    throw error;
  }));
  return cache.get(file);
}
function options(id, choices, value) {
  byId(id).replaceChildren(...choices.map(([v, name]) => new Option(name, v)));
  if (choices.some(([v]) => String(v) === String(value))) byId(id).value = value;
}
function median(rows) {
  const a = rows.map(r => r.value).sort((a, b) => a - b);
  if (!a.length) return null;
  return { value: (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2 };
}
function csvCell(cell) {
  return `"${String(cell ?? "").replaceAll('"', '""')}"`;
}
function warnings(row, coverage, code) {
  if (!row) {
    const reason = coverage?.missing_reasons?.[code];
    const notes = ["Unavailable"];
    if (reason === "source_marker_dash") notes.push("PSA reports a dash");
    if (coverage?.source_warnings?.[code]?.includes("source_small_sample_warning")) {
      notes.push("Small sample");
    }
    return notes.join(". ");
  }
  const notes = [];
  if (row.cv > 30) notes.push("High uncertainty (CV above 30%)");
  if (row.source_small_sample_warning) notes.push("Small sample");
  if (row.source_revision_markers?.length) notes.push(`Revised ${row.source_revision_markers.join(", ")}`);
  return notes.join(". ");
}

async function main() {
  const [catalog, provinces, regions, manifest, evidence] = await Promise.all(
    ["indicators", "provinces", "regions", "manifest", "view_evidence"].map(load)
  );
  const params = new URLSearchParams(location.hash.slice(1));
  const metadata = Object.fromEntries(catalog.map(i => [i.id, i]));
  const areas = { provinces, regions };
  const level = () => select("level");
  const measure = () => select("measure");
  const units = () => areas[level()];
  const chosen = new Set();
  let byYear, years, revision = 0, csv;
  if (params.get("level") === "regions") byId("level").value = "regions";
  for (const id of (params.get("sel") || "").split(",")) {
    if (chosen.size < 3 && Object.hasOwn(units(), id)) chosen.add(id);
  }
  function resetMeasures(initial) {
    const choices = Object.entries(sources).filter(([id]) =>
      metadata[id] && (metadata[id].unit_set || "provinces") === level()
    ).map(([id, [, label]]) => [id, label]);
    options("measure", choices, initial);
  }
  async function updateSeries(initial = false) {
    const request = ++revision;
    const id = measure();
    byId("workspace").setAttribute("aria-busy", "true");
    // A removal would redraw the previous observations with the new measure.
    // render() replaces these buttons when the requested data is ready.
    for (const button of byId("pins").querySelectorAll("button")) button.disabled = true;
    for (const control of ["place","from","to","download","print","share"]) byId(control).disabled = true;
    byId("loading").hidden = false;
    const [file] = sources[id];
    let data;
    try {
      data = await load(file);
    } catch (error) {
      if (request !== revision) return;
      throw error;
    }
    if (request !== revision) return;
    byYear = new Map();
    for (const row of data) {
      if (row.measure && row.measure !== id) continue;
      if (row.interp || row.extrap || row.estimate || row.official === false) continue;
      if (!Number.isFinite(row.value) || !Object.hasOwn(units(), row.psgc)) continue;
      if (!byYear.has(row.year)) byYear.set(row.year, new Map());
      byYear.get(row.year).set(row.psgc, row);
    }
    years = [...byYear.keys()].sort((a, b) => a - b);
    if (years.length < 2) throw new Error("Missing comparison years");
    const start = initial ? Number(params.get("from")) : years[0];
    options("from", years.slice(0,-1).map(y => [y, y]), start);
    resetEnd(initial ? Number(params.get("to")) : years.at(-1));
    render();
    byId("loading").hidden = true;
    byId("workspace").hidden = false;
    byId("workspace").setAttribute("aria-busy", "false");
    for (const control of ["from","to","download","print","share"]) byId(control).disabled = false;
  }
  function resetEnd(year) {
    const valid = years.filter(y => y > Number(select("from")));
    options("to", valid.map(y => [y, y]), valid.includes(year) ? year : valid.at(-1));
  }
  function render() {
    const first = Number(select("from")), last = Number(select("to"));
    const id = measure(), info = metadata[id];
    const quality = evidence.indicators[id];
    const [, label] = sources[id];
    const isCount = id === "poverty_poor_families";
    const isGDP = id === "gdp_per_capita";
    const rate = !isGDP && !isCount && id !== "population";
    const digits = isCount ? 2 : rate ? 1 : 0;
    const number = new Intl.NumberFormat("en-PH", {minimumFractionDigits:digits, maximumFractionDigits:digits});
    function value(n, delta = false) {
      if (n == null) return "Unavailable";
      const sign = delta && n > 0 ? "+" : "";
      const unit = rate ? (delta ? " pp" : "%") : "";
      return sign + (isGDP ? "₱" : "") + number.format(n) + unit;
    }
    const query = new URLSearchParams({level:level(), measure:id, from:first, to:last});
    if (chosen.size) query.set("sel", [...chosen].join(","));
    history.replaceState(null, "", `#${query}`);
    const story = level() === "regions" ? "inflation-vs-poverty" : "gdp-vs-poverty";
    const back = new URLSearchParams({story});
    if (chosen.size) back.set("sel", [...chosen].join(","));
    byId("explorer").href = `/#${back}`;
    byId("feedback").textContent = "";
    const choices = Object.entries(units()).filter(([code]) => !chosen.has(code))
      .map(([code, a]) => [code, a.name]).sort((a,b) => a[1].localeCompare(b[1]));
    options("place", [["",chosen.size === 3 ? "Three places selected" : "Choose a place…"], ...choices], "");
    byId("place").disabled = chosen.size === 3;
    byId("pins").replaceChildren();
    for (const code of chosen) {
      const name = units()[code].name;
      const btn = node("button", `${name} ×`);
      btn.setAttribute("aria-label", `Remove ${name}`);
      btn.onclick = () => { chosen.delete(code); render(); byId("place").focus(); };
      byId("pins").append(btn);
    }
    const a = byYear.get(first), b = byYear.get(last);
    const paired = Object.keys(units()).filter(k => a.has(k) && b.has(k));
    const rows = [...chosen].map(code => [code, units()[code].name, a.get(code), b.get(code)]);
    rows.push(["", "Area median", median(paired.map(k => a.get(k))), median(paired.map(k => b.get(k)))]);
    const [, name, x, y] = rows[0];
    const heading = node("h2", label);
    const change = x && y ? y.value - x.value : null;
    const lead = node("p", `${name} · ${first} to ${last}  `);
    lead.append(node("strong", change == null ? "Incomplete pair" : value(change, true)));
    byId("headline").replaceChildren(heading, lead);
    const uncertain = rows.filter(r => r.slice(2).some(v => v?.cv > 30 || v?.source_small_sample_warning));
    if (uncertain.length) {
      byId("headline").append(node("p", "High uncertainty for " + uncertain.map(r => r[1]).join(", ") +
        ". Check the survey intervals before interpreting differences.", "precision"));
    }
    const lows = rows.flatMap(r => r.slice(2).map(v => v?.value).filter(Number.isFinite));
    const lo = Math.min(0,...lows), hi = Math.max(0,...lows);
    const position = n => `${100 * (n - lo) / (hi - lo || 1)}%`;
    byId("plot").replaceChildren();
    const table = byId("values");
    table.replaceChildren(node("caption", `${label}, ${first} and ${last}`));
    const tr = table.createTHead().insertRow();
    for (const title of ["Area", first, last, rate ? "Change (pp)" : "Change"]) {
      const cell = node("th", title); cell.scope = "col"; tr.append(cell);
    }
    const body = table.createTBody();
    const hasCI = rows.some(r => r.slice(2).some(point => point?.ci_lo != null));
    byId("interval-note").hidden = !hasCI;
    csv = [["area_id","area","geography","indicator","year","value","unit","ci_low","ci_high","cv","note",
      "paired_areas","total_areas","source","source_url","revision","release","built_at","view","source_table"]];
    const total = Object.keys(units()).length;
    for (const [code, title, start, end] of rows) {
      const line = body.insertRow();
      const th = node("th", title); th.scope = "row"; line.append(th);
      const group = node("div", null, code ? "series" : "series median");
      group.append(node("h3", title));
      for (const [year, row] of [[first,start],[last,end]]) {
        const column = line.insertCell();
        column.dataset.label = year;
        column.textContent = value(row?.value);
        if (row?.ci_lo != null && row.ci_hi != null) {
          column.append(node("small", `${value(row.ci_lo)} to ${value(row.ci_hi)}`));
        }
        const source = seriesSource(evidence, manifest, id, year);
        const coverage = quality.coverage.find(entry => entry.year === year);
        const note = warnings(row, coverage, code);
        if (note && note !== "Unavailable") column.append(node("small", note.replace(/^Unavailable\. /, "")));
        const band = node("div", null, "band");
        const track = node("div", null, "track");
        if (row) {
          const bar = node("div", null, "bar");
          bar.style.left = position(Math.min(0, row.value));
          bar.style.width = `${100 * Math.abs(row.value) / (hi - lo || 1)}%`;
          track.append(bar);
        }
        band.append(node("span",year),track,node("b",value(row?.value)));
        group.append(band);
        csv.push([code, title, level(), id, year, row?.value, info.unit, row?.ci_lo, row?.ci_hi,
          row?.cv, code ? note : "Unweighted median of areas present at both dates",
          paired.length, total, info.source, source.url, source.revision,
          quality.release, manifest.built_at, location.href, source.tables]);
      }
      const changeCell = line.insertCell();
      changeCell.dataset.label = rate ? "Change (pp)" : "Change";
      changeCell.textContent = start && end ? value(end.value - start.value, true) : "Unavailable";
      byId("plot").append(group);
    }
    byId("legend").textContent = rate ? "Change is in percentage points (pp). Values are rounded after calculation." : "All bars share a zero baseline. Values are rounded after calculation.";
    byId("coverage").textContent = `${paired.length} of ${total} areas have values for both years. Each area has equal weight in the median, which can differ from a national estimate.`;
    byId("notes").textContent = (rate && id !== "region_cpi_yoy_pct") || isCount
      ? "Only survey years are shown. Missing estimates stay blank in the CSV." : "";
    if (rows.some(r => r.slice(2).some(row => !row || warnings(row)))) {
      byId("notes").textContent += " Check the table for precision or revision flags.";
    }
    const source = node("a", info.source);
    source.href = info.source_url;
    byId("origin").replaceChildren("Source · ", source, ` · Build ${manifest.built_at.slice(0,10)}`);
    byId("definition").textContent = info.definition;
    byId("universe").textContent = level() === "regions"
      ? "Regional series use PSA regional observations directly. Regional boundaries can change between releases."
      : "The historical areas include a unified Maguindanao and a single NCR. GDP and population include eligible highly urbanized cities. Survey rates use the PSA reporting area. Check geography before comparing measures.";
    byId("vintage").textContent = "Years available for direct comparison here: " + years.join(", ") +
      ". The chart explorer uses the following rules. " + info.vintage;
  }
  resetMeasures(params.get("measure"));
  await updateSeries(true);
  byId("level").onchange = () => { chosen.clear(); resetMeasures(); updateSeries().catch(showError); };
  byId("measure").onchange = () => updateSeries().catch(showError);
  byId("from").onchange = () => { resetEnd(Number(select("to"))); render(); };
  byId("to").onchange = render;
  byId("place").onchange = () => {
    if (!select("place") || chosen.size >= 3) return;
    chosen.add(select("place")); render();
    if (byId("place").disabled) byId("pins").lastChild.focus();
  };
  byId("share").onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      byId("feedback").textContent = "Link copied";
    } catch {
      byId("feedback").textContent = "Copy the comparison URL from the address bar.";
    }
  };
  byId("print").onclick = () => window.print();
  const tableDetails = byId("values").closest("details");
  let restoreClosed = false;
  window.addEventListener("beforeprint", () => {
    restoreClosed = !tableDetails.open;
    tableDetails.open = true;
  });
  window.addEventListener("afterprint", () => {
    if (restoreClosed) tableDetails.open = false;
    restoreClosed = false;
  });
  byId("download").onclick = () => {
    const link = node("a");
    link.download = `dataviz-ph-${measure()}-${select("from")}-${select("to")}.csv`;
    link.href = URL.createObjectURL(new Blob([csv.map(r => r.map(csvCell).join(",")).join("\r\n")], {type:"text/csv;charset=utf-8"}));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
}

function showError() {
  byId("workspace").hidden = true;
  const retry = node("button", "Retry");
  retry.onclick = () => location.reload();
  byId("loading").hidden = false;
  byId("loading").replaceChildren("The comparison data could not be loaded. ", retry);
}
main().catch(showError);
