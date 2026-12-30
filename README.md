# dataviz.ph

[Open the chart explorer](https://dataviz.ph/) or [compare places](https://dataviz.ph/compare/). See how poverty, economic output, prices and population differ across the Philippines. Explore PhilGEPS contract awards alongside these measures.

![Play the chart, then compare family poverty estimates for two places](docs/demo.gif)

## Start with a question

| Question | Where to start | What to check |
| --- | --- | --- |
| How did poverty change where I live? | [Compare family poverty](https://dataviz.ph/compare/#measure=poverty) and add up to three places. | The bars share a baseline. The table gives confidence intervals and changes in percentage points. |
| How far below the line are poor families? | [Income gap](https://dataviz.ph/compare/#measure=poverty_income_gap) | The income gap covers poor families. The poverty gap also counts families above the threshold, with zero shortfall. |
| What is the latest economic output per person? | [Compare real GDP](https://dataviz.ph/compare/#measure=gdp_per_capita) | This series extends through 2025. It measures output in constant 2018 pesos. |
| How did inflation differ by region? | [Compare regional inflation](https://dataviz.ph/compare/#level=regions&measure=region_cpi_yoy_pct) | These are annual regional CPI changes. The explorer keeps regions separate from provinces. |
| Did areas with higher poverty receive larger contract awards per person? | [DPWH awards and poverty](https://dataviz.ph/s/spend-vs-poverty/) | Check the year, missing coverage and 2020 population denominator. Correlation cannot establish cause. |

Compare places uses survey years and census anchors directly. Each median uses the same set of areas at both dates. It gives areas equal weight. Missing observations appear as unavailable, with blank values in the CSV. Copy a link to restore the comparison or print it with its source notes.

## Explore a chart

The first screen stays static. Select **Play the guided story** for the short explanation, or select **Explore the data** for direct control.

Returning readers see the same static screen and can replay the guided story. Reduced-motion Play and replay keep the selected year unchanged.

Choose a story or select an axis to change the measure. The picker includes families in poverty (thousands), income gap, poverty gap and poverty severity. These four measures use published PSA survey estimates only.

Select an area by chart, search box or data table. On a phone, open the story menu to switch topics. The year slider stays beside the chart. With the chart focused, use the arrow keys to step through years. The table gives the plotted values in text. Choose **Compare places** to take up to three selections into a side-by-side comparison.

## The explorer shows evidence with each view

The trust panel shows the source, update, grain, transforms, status, coverage, warnings, and archive information for the active view. A coverage table shows full, partial, and unavailable years.

Download CSV data, metadata JSON and citation text together. CSV columns include units, source tables, measurement basis and published intervals. Each revision field holds the SHA-256 digest of the published series file. Panels exports include both sets of points, identified by `x_indicator`. The metadata includes the view URL, method URL, source identifiers, warnings and coverage. The package date differs from each source’s publication date.

The [embed kit](https://dataviz.ph/embed-kit/) gives a responsive iframe for each named view. The attribution link restores the explorer state. The share cards plot the observations behind the preset findings.

## Geography and data limits

The geography contract preserves source identifiers and documents how areas changed.

Population and award totals sum additive Highly Urbanized City values into the matching historical analysis area. Cotabato City remains unattributed. The build never averages poverty, FIES, or GDP rates across areas. It recomputes a rate from additive components or leaves it unavailable. The contract records the historical Maguindanao treatment, the Negros Island Region change, the Sulu transfer, and virtual NCR.

The 82-area series covers 81 historical provinces and one Metro Manila unit. GDP covers 2018 through 2025. Population uses 2020 and 2024 anchors, then estimates 2021 through 2023 between them. Poverty-depth data ends in 2023.

The official 2025 poverty and FIES workbooks do not ship. They need source, precision, crosswalk, weight, and revision gates before publication. If they pass, the explorer labels them preliminary and states the revision policy.

PhilGEPS data shows contract awards. Cash disbursements and completion are outside the data. BARMM province values are lower bounds because attribution is incomplete. Cumulative values record how many usable years each sum includes. Small populations can distort per-person rankings.

PhilGEPS 2025 is unavailable because the reviewed snapshot failed date and correction checks. DBM COMPASS and CBMS need access, geography, coverage and suppression checks. Read the [source ledger](docs/roadmap.md) and [methodology](https://dataviz.ph/methodology/).

## Run the site locally

Serve the committed site with `python3 -m http.server --bind 127.0.0.1 -d public 8765` and open [localhost](http://127.0.0.1:8765/). The committed data works offline.

For development, use Python 3.12.4 and the locked toolchain.

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --requirement requirements.lock
python -m pip install --no-deps -e "."
python -m pip check

python3 -m playwright install chromium
python3 -m etl.build --published-only

ruff check .
ruff format --check .
python3 -m pytest -q
python3 -m http.server -d public 8765
```

`--published-only` rebuilds the presentation files offline from committed observations. Use `python3 -m etl.build` for the PSA refresh path, and `--no-cache` to fetch again. Neither command fetches PhilGEPS snapshots or the 2025 poverty and FIES workbooks.

Follow [operations](docs/operations.md) to compare a deployed site with the checkout using file digests and real browser downloads. See the [product and data review](docs/product-review.md) for the design decisions and open evidence gaps.

Run `python3 -m etl.build_share_pages` after a story change. Run `node docs/build_og_cards.js` after a visible card change. The share-page test compares generated pages with committed pages. Card PNG bytes can differ by browser rendering, so inspect every changed card at 1200 by 630 pixels before commit. Treat `public/og.png` as the site-wide fallback card and each `public/og/<story>.png` as a story card. Classify and inspect both kinds when their visible inputs change.

To record the demo, serve `public/` on port 8099 and follow the [recording instructions](CLAUDE.md). Other formats include the [square recording](docs/linkedin-demo.gif) and [wide recording](docs/linkedin-demo-landscape.gif).

## The repository keeps source and generated files separate

| Path | Purpose |
| --- | --- |
| `etl/` | Data refresh, geography, validation, and generated share pages. |
| `public/` | Static explorer, data, methodology, share pages, embed kit, and cards. |
| `tests/` | Data, browser, share-page, and documentation checks. |
| `docs/` | Source ledger, card source, demo recorder, and demo GIF. |

This explorer visualizes public statistical indicators. Any specific allegation needs independent evidence.
