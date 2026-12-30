# Check a release from a checkout

Install the committed dependencies with Python 3.12.4. Run the full suite, including Chromium, before publishing.

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install --requirement requirements.lock
python3 -m pip install --no-deps -e "."
python3 -m pip check
python3 -m playwright install chromium
python3 -m ruff check .
python3 -m ruff format --check .
python3 -m pytest -q
git diff --check
git rev-parse HEAD
```

Use the published commit's checkout for production verification. Run against a local server first to check the same reader journeys before publishing.

```sh
# Run the server in a separate terminal.
python3 -m http.server --bind 127.0.0.1 --directory public 8765

python3 scripts/verify_release.py http://127.0.0.1:8765 --expect-public public
python3 scripts/verify_release.py https://dataviz.ph --expect-public public
```

The command compares each served public file with the checkout and checks every dataset listed in the served manifest. Chromium renders the explorer, opens a shared view, and downloads its CSV and metadata. At phone width, it checks the embed attribution link and a comparison download. The command exits with a failure if a file differs or a reader journey fails. A difference after publishing can show that production still serves the earlier release. Recheck after the deployment reaches production.

The scheduled smoke uses the same command without `--expect-public` to check the production site's internal consistency. Both commands run locally without GitHub Actions. Record the checkout revision and command output separately from hosted check results.

## Check each source's publication period

```sh
python3 -m etl.source_monitor --live
```

The source monitor reports PSA catalog reachability, table paths and geographic labels. Catalog coverage counts labels even when specific area-year estimates may be unavailable. A newer catalog year is a prompt to inspect the actual records and release notes. The CPI comparison skips the current calendar year because the annual series uses full-year values. The shipped year comes from a public artifact with a value, using official census anchors and survey years where applicable.

The build timestamp records when the pipeline generated the bundle. Use the monitor and the explorer's coverage table to check the published observations. The monitor reads the reviewed PhilGEPS inventory on disk. A new PhilGEPS snapshot needs its own review and documented acceptance.
