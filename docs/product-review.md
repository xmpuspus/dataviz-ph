# Readers need to compare the same places and check the numbers

Review date 30 December 2026. The comparison started from `2f396d3`. The public page, application script, stories and manifest matched that commit. The older June checkout lacked the August changes to the source panel, static start, keyboard controls and downloads.

## The first useful comparison starts with a place

| Product | What a reader can do there | Decision for dataviz.ph |
| --- | --- | --- |
| [PhilAtlas](https://www.philatlas.com/) | Read a locality profile with maps, tables and history. | Carry selected places directly from the chart to a comparison. |
| [Census Reporter](https://censusreporter.org/) | Compare places and see statistics alongside context. | Put a matched-area median beside selected places. Show the sample and its limits. |
| [Our World in Data](https://ourworldindata.org/redesigning-our-interactive-data-visualizations) | Move from the graph to the table and inspect changes. | Keep the plotted units, dates, source identifiers and uncertainty fields in the download. |
| [Gapminder](https://www.gapminder.org/tools/assets/guide.pdf) | Follow selected places over time and change encodings. | Keep the motion optional and expose the timeline on a phone. |
| [PSA OpenSTAT](https://openstat.psa.gov.ph/Database/Demographic-and-Social-Statistics/Poverty) | Choose the survey table, population and year. | Keep the original reporting area. Let readers distinguish incidence, count and depth. |
| [PhilGEPS Open Data Portal](https://ps-philgeps.gov.ph/home/index.php/about-ps/news/8025-ps-dbm-enhances-open-data-portal-to-boost-transparency-and-participation-in-public-procurement) | Inspect procurement information including notices and awards. | Describe the scope of awards. Leave payment and completion questions to sources that measure them. |

## Charts and exports must agree

1. **Return the same observations in the chart and the download.** The 2014 poverty ranking lost every area in the export. The paired filter required unavailable constant-price awards. A single-measure chart needs its own coverage check. Projection must use the same calculation for bars, lines, maps and downloads.
2. **Show what the data measures.** The explorer used to label regional percentages in pesos. A percentage-point change needs a different label from a rate. DPWH-tagged awards cover more than road projects. Preview images now use actual data.
3. **Compare like with like.** The median uses areas present at both dates. Suppression stays distinct from a measured zero. Counts, gaps, severity and the PSA intervals come from the published series. The comparison omits filled years.
4. **Make the chart usable on a phone.** The original mobile controls could overlap. The desktop evidence text pushed much of the chart below the first screen. The revised layout puts the chart, place search and time controls together and keeps details reachable.
5. **Make results possible to check.** Packaging from published observations works offline. Source monitoring distinguishes metadata from reported observations. The release check compares hosted bytes against a checkout and exercises real downloads in Chromium.

## The review used four reader perspectives

| Perspective | Check | What changed |
| --- | --- | --- |
| First-time mobile reader | Open each story, step through years, select places, compare and return at 320 and 375 CSS pixels. | A visible story menu, year controls and place search replace hidden or overlapping actions. |
| Keyboard and assistive technology user | Operate pickers, change geography, restore focus, inspect the table and download with the keyboard. | Preserve focus on the triggering field. Fit the comparison rows on phones and announce uncertainty. |
| Data journalist | Recalculate matched medians, compare CSV values to marks, distinguish zero from suppression and inspect award windows. | Preserve unpaired Y values, state the comparison years and disclose partial coverage. |
| Teacher or editor | Share a named chart, copy an iframe and print a comparison. | Keep source and year context when the chart leaves the explorer. |

The review used [WCAG 2.2](https://www.w3.org/TR/WCAG22/) for focus, keyboard access, reflow and non-color cues, [Nielsen’s heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) for visibility and recovery, and [UK statistical guidance](https://analysisfunction.civilservice.gov.uk/policy-store/communicating-quality-uncertainty-and-change/) for uncertainty. These were agent walkthroughs, automated checks and rendered inspections. Accessibility conformance needs further checks and testing with people.

## The next data releases need different checks

The [source ledger](roadmap.md) records the date and geography of each series. Use the [PSA release](https://psa.gov.ph/statistics/poverty/node/1684084078) to find the 2025 workbook, then check its revision, precision and geography before adding estimates. A regional rate cannot stand in for a provincial observation. A new build date does not extend a survey.

A new PhilGEPS year needs a corrected snapshot with usable dates and a comparison against the preceding snapshot. A provincial award value cannot prove project completion. [Project DIME](https://www.dbm.gov.ph/index.php/management-2/3576-more-accurate-efficient-project-monitoring-sec-amenah-pangandaman-dbm-pbbm-administration-push-enhanced-project-dime-for-better-monitoring-of-infrastructure-projects) is a separate lead for monitoring. Linking it needs stable project identifiers, matched coverage and permission to republish.

For a follow-up user study, ask readers to find their area, explain a confidence interval, identify a missing year and share a comparison. Record task completion, interpretation errors and abandonment by device before adding more controls.
