"""Cross-check browser comparisons and downloads against the published observations."""

import csv
import json
import statistics
from pathlib import Path

import pytest

from tests.test_browser_task6 import base_url, browser, page  # noqa: F401

ROOT = Path(__file__).resolve().parents[1]


def _rows(name):
    return json.loads((ROOT / "public" / "data" / f"{name}.json").read_bytes())


def _download(tab, selector):
    with tab.expect_download() as result:
        tab.locator(selector).click()
    with result.value.path().open(encoding="utf-8-sig") as stream:
        return list(csv.DictReader(stream))


def test_survey_comparison_uses_common_areas_and_keeps_suppression(page, base_url):  # noqa: F811
    source = _rows("poverty_depth")
    data = {
        year: {
            row["psgc"]: row
            for row in source
            if row["year"] == year and row["measure"] == "poverty_severity"
        }
        for year in (2018, 2023)
    }
    sample = data[2018].keys() & data[2023].keys()
    missing = sorted(data[2018].keys() - sample)[0]
    page.goto(base_url + "compare/#measure=poverty_severity&sel=" + missing)
    page.wait_for_selector("#plot .series")
    assert page.locator("#from option").all_text_contents() == ["2018", "2021"]
    assert f"{len(sample)} of {len(_rows('provinces'))}" in page.inner_text("#coverage")
    assert "Incomplete pair" in page.inner_text("#headline")
    rows = _download(page, "#download")
    assert len(rows) == 4
    assert rows[1]["value"] == ""
    assert rows[1]["note"] == "Unavailable. PSA reports a dash. Small sample"
    assert "PSA reports a dash. Small sample" in page.locator("#values").text_content()
    for row in rows[2:]:
        year = int(row["year"])
        expected = statistics.median(data[year][k]["value"] for k in sample)
        assert float(row["value"]) == pytest.approx(expected)
        assert row["revision"] and row["source_url"] and row["built_at"]


def test_place_handoff_and_keyboard_regional_comparison(page, base_url):  # noqa: F811
    page.set_viewport_size({"width": 375, "height": 812})
    page.goto(base_url + "#story=gdp-vs-poverty&sel=141100000")
    page.wait_for_function("document.querySelector('#compare-places').href.includes('141100000')")
    page.click("#compare-places")
    page.wait_for_selector("#pins button")
    assert "Benguet" in page.inner_text("#pins")
    page.select_option("#measure", "gdp_per_capita")
    page.wait_for_function("document.querySelector('#to').value === '2025'")
    page.select_option("#measure", "population")
    page.wait_for_function("document.querySelector('#to').value === '2024'")
    assert page.locator("#from option").all_text_contents() == ["2020"]
    page.select_option("#level", "regions")
    page.wait_for_function("location.hash.includes('level=regions')")
    assert page.locator("#pins button").count() == 0
    page.add_script_tag(path=str(ROOT / "tests/vendor/axe-core-4.12.1/axe.min.js"))
    assert page.evaluate("async () => (await axe.run()).violations.map(v => v.id)") == []
    page.select_option("#place", "r05")
    page.select_option("#place", "r06")
    page.reload(wait_until="networkidle")
    assert page.locator("#pins button").count() == 2
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert page.evaluate(
        "document.querySelector('.scroll').scrollWidth <= "
        "document.querySelector('.scroll').clientWidth"
    )
    rows = _download(page, "#download")
    assert rows[0]["area_id"] == "r05" and rows[0]["unit"] == "%"
    assert rows[0]["ci_low"] and rows[0]["ci_high"]


@pytest.mark.parametrize(
    "measure",
    ["poverty_poor_families", "poverty_income_gap", "poverty_poverty_gap", "poverty_severity"],
)
def test_new_measures_match_source_and_intervals(page, base_url, measure):  # noqa: F811
    page.goto(base_url + f"#story=gdp-vs-poverty&x=gdp_per_capita&y={measure}&year=2023")
    page.wait_for_selector("#chart canvas")
    expected = {
        r["psgc"]: r
        for r in _rows("poverty_depth")
        if r["measure"] == measure and r["year"] == 2023
    }
    rows = _download(page, "#csv")
    assert {r["psgc"] for r in rows} == set(expected)
    for row in rows:
        ref = expected[row["psgc"]]
        assert float(row["y_value"]) == ref["value"]
        assert float(row["y_ci_low"]) == ref["ci_lo"]
        assert row["y_unit"] == ("thousand families" if ref["kind"] == "count" else "%")
        assert row["y_basis"] == "published"
        assert row["y_revision"] and row["y_source"]
        assert "undefined" not in row.values()


def test_region_table_and_csv_show_rates(page, base_url):  # noqa: F811
    page.goto(base_url + "#story=inflation-vs-poverty&year=2023")
    page.wait_for_selector("#chart canvas")
    page.locator("#chart-data-table summary").click()
    cells = page.locator("#chart-sr-table tbody tr").first.locator("td").all_text_contents()
    assert all("%" in item and "₱" not in item for item in cells[1:3])
    rows = _download(page, "#csv")
    assert len(rows) == 18 and all(r["x_unit"] == r["y_unit"] == "%" for r in rows)


@pytest.mark.parametrize("view", ["bar", "line", "map"])
def test_y_only_views_do_not_drop_rows_without_awards(page, base_url, view):  # noqa: F811
    page.goto(
        base_url
        + f"#story=gdp-vs-poverty&x=dpwh_spend_per_capita&y=gdp_per_capita&year=2024&ct={view}"
    )
    page.wait_for_selector("#chart canvas")
    gdp = {r["psgc"] for r in _rows("gdp_per_capita") if r["year"] == 2024}
    assert page.locator("#chart-sr-table tbody tr").count() == len(gdp)
    rows = _download(page, "#csv")
    assert {r["psgc"] for r in rows} == gdp
    assert all(row["y_value"] for row in rows)
    assert any(row["x_value"] == "" for row in rows)


def test_projection_matches_rank_values_and_pre_cpi_rows_survive(page, base_url):  # noqa: F811
    page.goto(base_url + "#story=spend-vs-poverty&ct=bar&year=2014")
    page.wait_for_selector("#chart canvas")
    rows = _download(page, "#csv")
    assert len(rows) == 82
    assert all(r["x_value"] == "" and r["x_basis"] == "unavailable" for r in rows)
    page.goto(base_url + "#story=gdp-vs-poverty&ct=bar&year=2024&extrap=on")
    page.reload(wait_until="networkidle")
    ranks = page.evaluate("window.__datavizph_chartOption()")
    labels = ranks["yAxis"][0]["data"]
    values = ranks["series"][0]["data"]
    plotted = dict(zip(labels, (r["value"] for r in values), strict=True))
    rows = _download(page, "#csv")
    assert len(rows) == len(plotted)
    for row in rows:
        assert row["y_basis"] == "projected"
        assert float(row["y_value"]) == pytest.approx(plotted[row["province"]])


def test_panels_download_both_samples_and_preserve_zero_severity(page, base_url):  # noqa: F811
    page.goto(base_url + "#story=spend-vs-poverty&ct=panels&year=2023")
    page.wait_for_selector("#chart canvas")
    panels = page.evaluate(
        "window.__datavizph_chartOption().series.filter(s => s.id.startsWith('panel_'))"
    )
    rows = _download(page, "#csv")
    ids = ["dpwh_spend_per_capita", "gdp_per_capita"]
    assert {row["x_indicator"] for row in rows} == set(ids)
    for panel, indicator in zip(panels, ids, strict=True):
        plotted = {r["value"][3]: r["value"][:2] for r in panel["data"]}
        downloaded = {
            r["province"]: [float(r["x_value"]), float(r["y_value"])]
            for r in rows
            if r["x_indicator"] == indicator
        }
        assert plotted == downloaded
    assert page.locator("#chart-sr-table tbody tr").count() == len({r["psgc"] for r in rows})
    with page.expect_download() as result:
        page.click("#metadata-json")
    data = json.loads(result.value.path().read_text())
    assert set(data["artifact_ids"]) == {*ids, "poverty"}

    page.goto(base_url + "#story=spend-vs-poverty&x=poverty_severity&y=poverty&year=2023&log=x")
    page.reload(wait_until="networkidle")
    axis = page.evaluate("window.__datavizph_chartOption().xAxis[0]")
    assert axis["type"] == "value" and axis["min"] <= 0
    assert page.locator("#log-toggle").is_disabled()
    assert any(float(row["x_value"]) == 0 for row in _download(page, "#csv"))


def test_census_downloads_use_the_observation_year(page, base_url):  # noqa: F811
    page.goto(base_url + "#story=gdp-vs-poverty&x=gdp_per_capita&y=population&year=2024")
    page.wait_for_selector("#chart canvas")
    points = _download(page, "#csv")
    source = _rows("view_evidence")["sources"]
    assert points and all(
        r["y_source_table"] == source["psa:population_2024"]["snapshot_or_fetch_id"] for r in points
    )
    assert all(
        source[key]["snapshot_or_fetch_id"] in points[0]["x_source_table"]
        for key in ["psa:gdp_total", "psa:gdp_per_capita"]
    )
    page.goto(base_url + "compare/#measure=population&sel=141100000")
    page.wait_for_selector("#plot .series")
    rows = _download(page, "#download")
    assert {r["year"] for r in rows} == {"2020", "2024"}
    for r in rows:
        expected = source["psa:population_2024" if r["year"] == "2024" else "psa:population"]
        assert r["source_table"] == expected["snapshot_or_fetch_id"]
        assert r["source_url"] == expected["source_url"]
        assert r["revision"] == _rows("manifest")["sha256_per_file"]["population.json"]


def test_late_failure_does_not_hide_newer_comparison(page, base_url):  # noqa: F811
    page.goto(base_url + "compare/#sel=141100000")
    page.wait_for_selector("#plot .series")
    pending = []
    page.route("**/data/population.json", lambda route: pending.append(route))
    with page.expect_request("**/data/population.json"):
        page.select_option("#measure", "population")
    assert page.locator("#pins button").is_disabled()
    page.select_option("#measure", "gdp_per_capita")
    page.wait_for_function("document.querySelector('#to').value === '2025'")
    assert page.locator("#pins button").is_enabled()
    with page.expect_response("**/data/population.json"):
        pending[0].fulfill(status=503)
    assert _download(page, "#download")[0]["indicator"] == "gdp_per_capita"
    page.unroute("**/data/population.json")
    page.select_option("#measure", "population")
    page.wait_for_function("document.querySelector('#to').value === '2024'")
    assert _download(page, "#download")[0]["indicator"] == "population"
