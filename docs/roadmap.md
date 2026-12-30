# Source status ledger

Reviewed 2026-12-30. The packaging date can be newer than the last observation.

## Shipped

| Dataset | Grain | Years | Status | Update check | Failed gate |
| --- | --- | --- | --- | --- | --- |
| PSA GDP | Province and virtual NCR | 2018 to 2025 | Shipped | Review each official release | None |
| PSA population | Province and virtual NCR | 2020 and 2024 anchors | Shipped | Review each census release | None |
| PSA poverty depth | Published source-native area | Through 2023 | Shipped | Review each official release | None |
| PSA family poverty and subsistence | Survey reporting area | 2018, 2021, 2023 | Shipped | Review published tables | None |
| PSA annual inflation | Regional and national | 2019 to 2025 | Shipped | Check completed annual averages | None |
| PhilGEPS awards | Province and virtual NCR | 2014 to 2024 | Shipped | Review each new snapshot | None |

Population estimates use the 2020 value through 2020, interpolate 2021 through 2023, and use the official 2024 POPCEN value. The product never averages rates across areas. It recomputes rates from additive components when the source contract permits that operation.

PhilGEPS records contract awards. Cash disbursement and project completion are outside this data. BARMM province figures are lower bounds. The cumulative series records usable years per area, since the filter can drop an annual value. Population denominators for awards remain fixed at 2020.

The four additional PSA series use Tables 5a, 10a, 11a and 12a. In 2023, the count and income gap cover 82 of 82 analysis areas, the poverty gap covers 81 and severity covers 79. See the [coverage file](../public/data/poverty_depth_coverage.json) for missing entries, source warnings and revision flags.

## Unavailable

| Dataset | Grain | Years | Status | Update check | Failed gate |
| --- | --- | --- | --- | --- | --- |
| PhilGEPS 2025 | Award record | 2025 | Unavailable | Review corrected snapshot | Date coverage, invalid and future dates, correction comparison |
| PSA 2025 poverty workbook | Source-native area | 2025 | Unavailable | Check official release | Source, precision, crosswalk, weights, revision policy |
| PSA 2025 FIES workbook | Source-native area | 2025 | Unavailable | Check official release | Source, precision, crosswalk, weights, revision policy |

The [PSA update](https://psa.gov.ph/statistics/poverty/node/1684084078) includes regional, provincial and highly urbanized city estimates based on preliminary FIES results. The revised workbook returned HTTP 403 during the December review. The [OpenSTAT Table 1a metadata](https://openstat.psa.gov.ph/PXWeb/api/v1/en/DB/1F/FY/0021F3DF01A.px) returned HTTP 200 with 142 geographic labels and only 2018, 2021 and 2023. The workbook and the reviewed OpenSTAT series are distinct releases.

Before adding another wave, record the workbook digest and revision, verify cells and precision against published tables, retain suppressed cells and source flags, and check the historical crosswalk. Recompute only from valid additive components. Publish the native geography separately if a valid aggregate cannot be made. Label preliminary figures until the publisher gives a final revision status.

## Adoption-gated

| Dataset | Grain | Years | Status | Update check | Failed gate |
| --- | --- | --- | --- | --- | --- |
| DBM COMPASS | Not accepted | Not accepted | Adoption-gated | Review before adoption | Credentials, grain, coverage, and reproducible source contract |
| CBMS | Not accepted | Not accepted | Adoption-gated | Review before adoption | Access, grain, coverage, suppression rules, and reproducible source contract |

## Future work stays outside the shipped product

Future work can add a source only after its contract and tests pass. The product keeps source-native grain and does not force gated data into province-year comparisons.
