// A table can be revised in place. Identify both the source tables and the
// exact published series, including both inputs for an interpolated population.
export function seriesSource(evidence, manifest, id, year) {
  const item = evidence.indicators[id];
  const sources = item.source_ids.map(key => evidence.sources[key]).filter(Boolean);
  const used = id === "population" ? sources.filter(source =>
    year <= 2020 ? source.years.includes(2020) :
    year >= 2024 ? source.years.includes(2024) : true
  ) : sources;
  const census = id === "population" && used.length === 1 ? used[0] : null;
  return {
    url: census?.source_url || item.source_url,
    archive: census?.source_url || item.archive_url,
    tables: used.map(source => source.snapshot_or_fetch_id).join(" | ") || item.snapshot_or_fetch_id,
    revision: manifest.sha256_per_file[item.source_id],
  };
}
