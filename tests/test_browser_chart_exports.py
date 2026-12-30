"""Keep off-site chart exports readable and sourced."""

from __future__ import annotations

import struct
from pathlib import Path
from xml.etree import ElementTree

from tests.test_browser_explorer_upgrades import _goto, base_url, browser, page  # noqa: F401


def test_phone_exports_include_observations_and_source_context(page, base_url):  # noqa: F811
    page.set_viewport_size({"width": 375, "height": 812})
    # The production deployment allows data: image URLs but excludes blob: images.
    page.route(
        base_url,
        lambda route: route.fulfill(
            response=route.fetch(),
            headers={"content-security-policy": "img-src 'self' data:"},
        ),
    )
    _goto(page, base_url, "#story=spend-vs-poverty&year=2024")
    page.click("#mobile-controls-toggle")
    with page.expect_download() as pending:
        page.click("#svg")
    svg = ElementTree.parse(pending.value.path()).getroot()
    ns = {"svg": "http://www.w3.org/2000/svg"}
    labels = " ".join(svg.findtext("svg:desc", namespaces=ns).split())
    for expected in (
        "2024",
        "DPWH awards per capita",
        "Poverty incidence among families",
        "PHP per person",
        "PhilGEPS",
        "BARMM province values are lower bounds",
        "Includes estimated values (held)",
    ):
        assert expected in labels
    visible_labels = " ".join(n.text or "" for n in svg.findall("svg:text", ns))
    assert "dataviz.ph" in visible_labels
    assert "PhilGEPS" in visible_labels
    assert len(svg.findall(".//svg:path", ns)) > 60

    with page.expect_download() as pending:
        page.click("#png")
    png = Path(pending.value.path()).read_bytes()
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    assert struct.unpack(">II", png[16:24]) == (
        int(svg.attrib["width"]) * 2,
        int(svg.attrib["height"]) * 2,
    )
