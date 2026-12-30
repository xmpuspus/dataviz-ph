"""Detect a stale or mixed release even when the server returns HTTP 200."""

import hashlib
import json
from datetime import UTC, datetime

import pytest

from scripts import verify_release

ORIGIN = "https://example.org"


@pytest.fixture
def published_files(monkeypatch):
    dataset = b'[{"value":1}]'
    manifest = {
        "built_at": datetime.now(UTC).isoformat(),
        "sha256_per_file": {"data.json": hashlib.sha256(dataset).hexdigest()},
    }
    files = {
        "": b"<title>Published site</title>",
        "data/manifest.json": json.dumps(manifest).encode(),
        "data/data.json": dataset,
        "app.js": b"// Current release",
        "methodology/": b"<title>Methodology</title>",
    }
    monkeypatch.setattr(
        verify_release, "download", lambda url: files[url.removeprefix(ORIGIN + "/")]
    )
    return files


def test_rejects_dataset_that_differs_from_manifest(published_files):
    published_files["data/data.json"] = b'[{"value":2}]'

    with pytest.raises(verify_release.ReleaseCheckError, match="data/data.json.*digest differs"):
        verify_release.verify_assets(ORIGIN, None)


def test_checks_clean_html_route_and_rejects_older_script(published_files, tmp_path):
    for path, content in published_files.items():
        local = tmp_path / (f"{path}index.html" if not path or path.endswith("/") else path)
        local.parent.mkdir(parents=True, exist_ok=True)
        local.write_bytes(content)
    _, checked, _ = verify_release.verify_assets(ORIGIN, tmp_path)
    assert checked == len(published_files)

    published_files["app.js"] = b"// Older release"
    with pytest.raises(verify_release.ReleaseCheckError, match="app.js.*digest differs"):
        verify_release.verify_assets(ORIGIN, tmp_path)
