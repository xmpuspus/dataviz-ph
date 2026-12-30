"""Offline tests for the source-monitor report shape and drift gates."""

from __future__ import annotations

import json

from etl import philgeps, psa_openstat, source_monitor
from etl.source_monitor import assess_source_state


def test_monitor_reports_source_and_shipped_freshness_without_network():
    report = assess_source_state(
        contracts={
            "poverty": {
                "latest_catalog_year": 2025,
                "latest_comparable_catalog_year": 2025,
                "coverage": {
                    "analysis_areas": {
                        "expected": 82,
                        "observed": 82,
                        "missing": [],
                        "status": "complete",
                    }
                },
            }
        },
        shipped_years={"poverty": 2023},
        snapshot_inventory={
            "fetched_at": "2026-08-01T00:00:00Z",
            "supported_date_range": {"start": 2014, "end": 2024},
        },
        geography_version={"shipped": "2024-01", "official": "2025-01"},
        now="2026-08-31T00:00:00Z",
    )

    assert report["sources"]["poverty"]["status"] == "reachable"
    assert report["sources"]["poverty"]["shipped_lag_years"] == 2
    assert report["snapshot"]["age_days"] == 30
    assert report["snapshot"]["correction_attestation_status"] == "invalid"
    assert report["geography"]["status"] == "drift"


def test_monitor_flags_short_unit_coverage():
    report = assess_source_state(
        contracts={
            "poverty": {
                "latest_catalog_year": 2023,
                "latest_comparable_catalog_year": 2023,
                "coverage": {
                    "analysis_areas": {
                        "expected": 82,
                        "observed": 81,
                        "missing": ["last-area"],
                        "status": "short",
                    }
                },
            }
        },
        shipped_years={"poverty": 2023},
        snapshot_inventory=None,
        geography_version=None,
        now="2026-08-31T00:00:00Z",
    )

    assert report["sources"]["poverty"]["coverage_status"] == "short"


def test_monitor_reports_philgeps_gate_and_snapshot_age():
    report = assess_source_state(
        contracts={},
        shipped_years={},
        snapshot_inventory={
            "fetched_at": "2026-05-26T13:17:16.561587Z",
            "snapshot_id": "current",
            "supported_date_range": {"start": "1920-01-08", "end": "2034-10-04"},
            "anomalies": {"invalid_award_date_count": 1, "future_award_date_count": 11},
            "correction_attestation": {
                "prior_snapshot_id": philgeps.PENDING_PRIOR_SNAPSHOT_ID,
                "current_snapshot_id": "current",
                "reviewed_at": None,
                "status": "pending",
                "result": "not_compared",
            },
            "year_candidates": {
                "2025": {
                    "unique_award_id_count": 506831,
                    "date_range": {"start": "2025-01-01", "end": "2025-12-27"},
                    "month_counts": {str(month): 1 for month in range(1, 13)},
                    "candidate_series_coverage": {"all_spend": 82},
                }
            },
        },
        geography_version=None,
        now="2026-08-31T00:00:00Z",
    )

    snapshot = report["snapshot"]
    assert snapshot["age_days"] == 96
    assert snapshot["latest_complete_philgeps_year"] == 2024
    assert snapshot["candidate_year"] == 2025
    assert snapshot["correction_attestation_status"] == "pending"
    assert snapshot["candidate_year_status"]["status"] == "unavailable"
    assert snapshot["candidate_year_status"]["failed_gates"] == [
        "date_range_incomplete",
        "invalid_award_dates",
        "future_award_dates",
        "correction_comparison_pending",
    ]


def test_monitor_uses_reviewed_candidate_year_and_attestation(monkeypatch):
    monkeypatch.setattr(philgeps, "PANEL_END", 2030)
    report = assess_source_state(
        contracts={},
        shipped_years={},
        snapshot_inventory={
            "fetched_at": "2026-08-01T00:00:00Z",
            "snapshot_id": "current",
            "anomalies": {"invalid_award_date_count": 0, "future_award_date_count": 0},
            "correction_attestation": {
                "prior_snapshot_id": "prior",
                "current_snapshot_id": "current",
                "reviewed_at": "2026-08-01T00:00:00Z",
                "status": "reviewed",
                "result": "no_material_corrections",
            },
            "year_candidates": {
                "2025": {
                    "unique_award_id_count": 1,
                    "date_range": {"start": "2025-01-01", "end": "2025-12-31"},
                    "month_counts": {str(month): 1 for month in range(1, 13)},
                }
            },
        },
        geography_version=None,
        now="2026-08-31T00:00:00Z",
    )

    snapshot = report["snapshot"]
    assert snapshot["latest_complete_philgeps_year"] == 2024
    assert snapshot["candidate_year"] == 2025
    assert snapshot["candidate_year_status"]["status"] == "available"
    assert snapshot["correction_attestation_status"] == "reviewed"


def test_live_monitor_normalizes_shipped_cpi_object_shape(monkeypatch):
    current_year = source_monitor.datetime.now(source_monitor.UTC).year
    metadata = {
        "variables": [
            {"code": "Geolocation", "values": ["A"] * 82},
            {
                "code": "Year",
                "values": ["2023", "2024", "9999"],
                "valueTexts": [str(current_year - 2), str(current_year - 1), str(current_year)],
            },
        ]
    }

    def discover(name, *, use_cache):
        assert use_cache is False
        return f"path/{name}", metadata

    monkeypatch.setattr(psa_openstat, "discover_table", discover)
    monkeypatch.setattr(philgeps, "load_snapshot_inventory", lambda **_: None)
    monkeypatch.setattr(
        source_monitor, "_live_geography_version", lambda: {"shipped": "x", "official": "x"}
    )

    report = source_monitor.run_live_checks()

    cpi = report["sources"]["cpi"]
    assert cpi["shipped_year"] == 2025
    assert cpi["latest_catalog_year"] == current_year
    assert cpi["latest_comparable_catalog_year"] == current_year - 1
    assert cpi["coverage"]["regions"]["expected"] == 18
    assert cpi["coverage_scope"] == "catalog_geography_labels"
    assert report["sources"]["population"]["latest_catalog_year"] == 2020
    assert report["sources"]["gdp_industry"]["shipped_year"] is None
    assert report["sources"]["gdp_total"]["shipped_basis"] == "derived_indicator"


def test_failed_probe_retains_error_and_unknown_coverage(monkeypatch):
    def fail(_name, *, use_cache):
        del use_cache
        raise ValueError("No matching table")

    monkeypatch.setattr(psa_openstat, "discover_table", fail)
    monkeypatch.setattr(source_monitor, "_live_geography_version", lambda: {})

    sources = source_monitor.run_live_checks()["sources"]
    assert sources["poverty"]["status"] == "unreachable"
    assert sources["poverty"]["coverage_status"] == "unknown"
    assert sources["poverty"]["error"] == "ValueError: No matching table"


def test_metadata_coverage_uses_contract_grain_instead_of_raw_label_count():
    province_labels = [item["name"] for item in source_monitor.geography.current_province_records()]
    metadata = {
        "variables": [
            {
                "code": "Geolocation",
                "values": [str(index) for index in range(142)],
                "valueTexts": [*province_labels, *[f"Other level {i}" for i in range(60)]],
            }
        ]
    }
    coverage = source_monitor.probe_metadata_coverage(
        source_monitor.PSA_TABLES["poverty"], metadata
    )

    assert coverage["analysis_areas"]["observed"] == 80
    assert coverage["analysis_areas"]["expected"] == 82
    assert coverage["analysis_areas"]["status"] == "short"
    assert coverage["analysis_areas"]["raw_label_count"] == 142


def test_cpi_coverage_uses_national_and_regional_targets():
    labels = ["Philippines", *[item["pattern"] for item in source_monitor.psa_inflation.REGIONS]]
    metadata = {
        "variables": [
            {"code": "Geolocation", "values": labels, "valueTexts": labels},
        ]
    }
    coverage = source_monitor.probe_metadata_coverage(source_monitor.PSA_TABLES["cpi"], metadata)

    assert coverage["national"]["observed"] == coverage["national"]["expected"] == 1
    assert coverage["regions"]["observed"] == coverage["regions"]["expected"] == 18


def test_live_geography_flags_identity_and_release_drift(monkeypatch):
    records = source_monitor.geography.current_province_records()
    province_rows = "\n".join(
        f"{item['name']} | {item['source_psgc']} | {item['correspondence_code'] or ''} | info"
        for item in records
    )
    pages = {
        source_monitor.PSGC_RELEASE_URL: (
            "Second Quarter 2026 PSGC Updates\n"
            "Philippine Standard Geographic Code as of 30 June 2026"
        ),
        source_monitor.PSGC_PROVINCES_URL: province_rows,
    }
    monkeypatch.setattr(source_monitor, "_get_text", pages.__getitem__)
    current = source_monitor._live_geography_version()
    assert current["status"] == "current"
    assert current["observed_province_count"] == 82

    pages[source_monitor.PSGC_RELEASE_URL] = (
        "Third Quarter 2026 PSGC Updates\n"
        "Philippine Standard Geographic Code as of 30 September 2026"
    )
    pages[source_monitor.PSGC_PROVINCES_URL] += "\nNew Province | 2099900000 | 209900000 | info"
    drift = source_monitor._live_geography_version()
    assert drift["status"] == "drift"
    assert drift["added_source_psgcs"] == ["2099900000"]


def test_shipped_years_use_source_anchors_and_population_vintage(tmp_path, monkeypatch):
    monkeypatch.setattr(source_monitor, "PUBLIC_DATA", tmp_path)
    (tmp_path / "poverty.json").write_text(
        json.dumps(
            [
                {"year": 2023, "interp": False, "extrap": False, "value": 2.1},
                {"year": 2024, "interp": False, "extrap": True, "value": 2.1},
            ]
        )
    )
    (tmp_path / "subsistence.json").write_text(
        json.dumps(
            [
                {"year": 2023, "interp": False, "extrap": False, "value": 1.1},
                {"year": 2024, "interp": True, "extrap": False, "value": 1.0},
                {"year": 2025, "value": None},
            ]
        )
    )
    (tmp_path / "population.json").write_text(
        json.dumps([{"year": 2020, "official": True, "value": 3000}, {"year": 2024, "value": 3040}])
    )
    (tmp_path / "gdp_per_capita.json").write_text(json.dumps([{"year": 2024, "value": 5050}]))
    (tmp_path / "poverty_depth.json").write_text(
        json.dumps(
            [
                {"measure": "poverty_poor_families", "year": 2023, "value": 2},
                {"measure": "poverty_income_gap", "year": 2023, "value": 3},
                {"measure": "poverty_poverty_gap", "year": 2023, "value": 4},
                {"measure": "poverty_severity", "year": 2023, "value": 5},
            ]
        )
    )
    (tmp_path / "manifest.json").write_text(
        json.dumps({"inputs": {"psa_openstat": {"ppa_industry_contract": {"years": [2018, 2025]}}}})
    )
    (tmp_path / "cpi.json").write_text(json.dumps({"2018": 100.0, "2025": 128.2}))

    years = source_monitor._shipped_years()

    assert years == {
        "poverty": 2023,
        "subsistence": 2023,
        "population": 2020,
        "gdp_total": 2024,
        "gdp_per_capita": 2024,
        "poverty_poor_families": 2023,
        "poverty_income_gap": 2023,
        "poverty_poverty_gap": 2023,
        "poverty_severity": 2023,
        "cpi": 2025,
    }


def test_release_blockers_names_every_unreachable_or_short_psa_source():
    """A scheduled monitor that cannot fail is not a monitor."""
    report = {
        "sources": {
            "cpi": {"status": "reachable", "coverage_status": "complete"},
            "poverty": {"status": "unreachable", "coverage_status": "short"},
            "gdp_total": {"status": "reachable", "coverage_status": "short"},
        },
        "geography": {"status": "unreachable"},
    }
    blockers = source_monitor.release_blockers(report)
    assert "poverty is unreachable" in blockers
    assert "gdp_total coverage is short" in blockers
    assert not any("cpi" in b for b in blockers)
    # The official PSGC page answers an unattended request with a WAF 403, so an
    # unreachable geography page is reported and never fails the scheduled run.
    assert not any("geography" in b for b in blockers)


def test_release_blockers_is_empty_when_every_source_holds():
    report = {
        "sources": {"cpi": {"status": "reachable", "coverage_status": "complete"}},
        "geography": {"status": "current"},
    }
    assert source_monitor.release_blockers(report) == []
