"""Verify the deployed files and reader journeys from a local checkout."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from io import StringIO
from pathlib import Path
from urllib.error import URLError
from urllib.parse import parse_qs, quote, urlsplit
from urllib.request import urlopen

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright

CHART_READY = """() => {
  const option = window.__datavizph_chartOption?.();
  return option?.series?.some(series => series.data?.length > 0);
}"""
STORY = "gdp-vs-poverty"
YEAR = 2023


class ReleaseCheckError(ValueError):
    """An unexpected response or state at the checked URL."""


def route_for(file: str) -> str:
    return quote(file.removesuffix("index.html") if file.endswith("/index.html") else file)


def download(url: str) -> bytes:
    with urlopen(url, timeout=25) as response:
        if response.status != 200:
            raise ReleaseCheckError(f"{url} returned HTTP {response.status}")
        return response.read()


def verify_assets(base: str, expected_public: Path | None) -> tuple[dict, int, int]:
    manifest_bytes = download(f"{base}/data/manifest.json")
    manifest = json.loads(manifest_bytes)
    hashes = manifest.get("sha256_per_file")
    if not isinstance(hashes, dict) or not hashes:
        raise ReleaseCheckError("Data manifest has no file digests")
    built_at = datetime.fromisoformat(manifest["built_at"])
    age_days = (datetime.now(UTC) - built_at).days

    expected = {f"data/{name}": digest for name, digest in hashes.items()}
    if any(Path(name).name != name or name in {"", ".", ".."} for name in hashes):
        raise ReleaseCheckError("Data manifest contains an invalid file name")
    if expected_public:
        local_hashes = {
            path.relative_to(expected_public).as_posix(): hashlib.sha256(
                path.read_bytes()
            ).hexdigest()
            for path in expected_public.rglob("*")
            if path.is_file()
            and all(not part.startswith(".") for part in path.relative_to(expected_public).parts)
        }
        if not {"index.html", "data/manifest.json"} <= local_hashes.keys():
            raise ReleaseCheckError("Expected directory must contain the built public site")
        for name, digest in expected.items():
            if local_hashes.get(name) != digest:
                raise ReleaseCheckError(f"Local {name} is missing or disagrees with the manifest")
        expected = local_hashes

    def check_file(item: tuple[str, str]) -> str | None:
        file, digest = item
        route = "" if file == "index.html" else route_for(file)
        try:
            content = (
                manifest_bytes if file == "data/manifest.json" else download(f"{base}/{route}")
            )
        except (URLError, OSError, ReleaseCheckError) as error:
            return f"{file}: {error}"
        if hashlib.sha256(content).hexdigest() != digest:
            return f"{file}: content digest differs"
        return None

    with ThreadPoolExecutor(max_workers=6) as workers:
        failures = [failure for failure in workers.map(check_file, expected.items()) if failure]
    if failures:
        raise ReleaseCheckError("\n".join(failures))
    return manifest, len(expected), age_days


def verify_browser(base: str, manifest: dict) -> None:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        errors: list[str] = []
        context = browser.new_context(
            viewport={"width": 1440, "height": 900}, reduced_motion="reduce"
        )
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(f"{base}/", wait_until="domcontentloaded")
        page.wait_for_function(CHART_READY, timeout=30000)

        view = f"story={STORY}&year={YEAR}"
        page.goto(f"{base}/#{view}", wait_until="domcontentloaded")
        page.wait_for_function(CHART_READY, timeout=30000)
        page.wait_for_function(
            "(year) => document.querySelector('#year-display')?.textContent.includes(year)",
            arg=str(YEAR),
        )
        with page.expect_download() as csv_info:
            page.locator("#csv").click()
        rows = list(csv.DictReader(StringIO(csv_info.value.path().read_text(encoding="utf-8-sig"))))
        if not rows or any(row.get("year") != str(YEAR) for row in rows):
            raise ReleaseCheckError(f"Downloaded CSV needs rows for {YEAR}")
        with page.expect_download() as metadata_info:
            page.locator("#metadata-json").click()
        metadata = json.loads(metadata_info.value.path().read_text())
        signature = manifest["sha256_per_file"]["view_evidence.json"]
        if metadata.get("build_id") != signature:
            raise ReleaseCheckError(
                "Downloaded view evidence digest differs from the site manifest"
            )
        if metadata.get("canonical_state", {}).get("year") != YEAR:
            raise ReleaseCheckError("Downloaded metadata year differs from the requested year")
        context.close()

        phone = browser.new_context(
            viewport={"width": 390, "height": 844}, has_touch=True, reduced_motion="reduce"
        )
        page = phone.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(f"{base}/#{view}&embed=1", wait_until="domcontentloaded")
        page.wait_for_function(CHART_READY, timeout=30000)
        chip = page.locator("#embed-chip")
        chip.wait_for()
        chip_url = urlsplit(chip.get_attribute("href") or "")
        chip_params = parse_qs(chip_url.fragment)
        if chip_params.get("story") != [STORY] or chip_params.get("year") != [str(YEAR)]:
            raise ReleaseCheckError("Mobile embed link lost the story or year")
        if "embed" in chip_params:
            raise ReleaseCheckError("Mobile embed link needs to open the full explorer")
        if page.evaluate("document.documentElement.scrollWidth > window.innerWidth"):
            raise ReleaseCheckError("The mobile embed overflows its viewport")
        page.goto(f"{base}/compare/#measure=poverty_severity", wait_until="domcontentloaded")
        page.locator("#plot .series").wait_for()
        page.select_option("#place", index=1)
        with page.expect_download() as comparison_info:
            page.locator("#download").click()
        with comparison_info.value.path().open(encoding="utf-8-sig") as source:
            comparison = list(csv.DictReader(source))
        if len(comparison) != 4 or any(
            row["indicator"] != "poverty_severity" or row["built_at"] != manifest["built_at"]
            for row in comparison
        ):
            raise ReleaseCheckError("Mobile comparison data or build date differs")
        if page.evaluate("document.documentElement.scrollWidth > window.innerWidth"):
            raise ReleaseCheckError("The comparison overflows its viewport")
        phone.close()
        if errors:
            raise ReleaseCheckError("\n".join(errors))
        browser.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", help="Site origin to check, such as http://localhost:8765")
    parser.add_argument("--expect-public", metavar="DIR", type=Path, help="Compare to a built site")
    args = parser.parse_args()
    base = args.url.rstrip("/")
    parsed = urlsplit(base)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.netloc
        or any((parsed.path, parsed.query, parsed.fragment, parsed.username, parsed.password))
    ):
        parser.error("URL must be an HTTP or HTTPS origin")
    try:
        manifest, count, age_days = verify_assets(base, args.expect_public)
        print(f"Verified {count} files at {base}", flush=True)
        print(f"Data build {manifest['built_at']} ({age_days} days ago)", flush=True)
        if age_days > 90:
            print("Review individual source vintages with python3 -m etl.source_monitor --live.")
        verify_browser(base, manifest)
    except (KeyError, OSError, PlaywrightError, TypeError, ValueError) as error:
        parser.exit(1, f"Release check failed at {base}\n{error}\n")
    print("Verified charts, year and comparison downloads, metadata and mobile embed attribution.")


if __name__ == "__main__":
    main()
