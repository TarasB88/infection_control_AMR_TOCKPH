# WHONET-style AMR reports

The dashboard provides a WHONET-style cumulative antibiogram view based on the existing 16-column `AST_Data` sheet. It is not a native WHONET export format and does not claim full parity with WHONET's complete analysis rules.

## Filters

- Facility (one facility or Ternopil oblast aggregate)
- Calendar year (all years are rendered as separate annual reports)
- Specimen matrix
- Bacterial species
- Antimicrobial agent

## Report fields

For each organism and antimicrobial agent, the report shows:
- `N`: number of selected first isolates for that organism
- `n`: number of isolates with a valid S/I/R result for that agent
- `S %`, `I %`, and `R %`: category percentages using valid S+I+R results as the denominator

The `I` category is shown separately and is not added to `S`. The sensitivity colour bands are descriptive display aids only; they are not EUCAST or CLSI clinical interpretation categories.

## Deduplication and quality controls

- First isolate of each bacterial species per patient per calendar year.
- In the regional report, patient deduplication is scoped to the facility because patient identifiers may be local to each facility.
- If multiple distinct first Sample_ID values share the same first sampling date for a patient/species/facility group, the ambiguous group is excluded.
- More than one AST result for the same isolate/agent pair is excluded from that cell and counted as a duplicate.
- Rows without Patient_ID, Sample_ID, Bacterial_Species, or the single consistent Interpretation_Standard for that year are excluded.
- Different interpretation standards are never combined in a single annual table.
- Rows without a valid Sampling_Date cannot be assigned to a calendar year and are excluded.
- Regional rows require Hospital_ID so that patient identifiers from different facilities are not conflated.

## Exports

- Excel: one worksheet per year, detailed S/I/R worksheet, quality-control worksheet, and metadata/methodology worksheet.
- CSV: visible table for the first year in the current report.
- Print/PDF: use the browser print dialog and select Save as PDF.

## Important limitations

The current AST schema does not include a separate Isolate_ID, specimen source/indication, result status, or a complete organism-agent testing rule dictionary. `Sample_ID` is therefore used as the operational isolate key alongside organism. Data should contain only final, verified human diagnostic AST results. Validate the report with the microbiology laboratory and the applicable current EUCAST/CLSI standard before official or clinical use. Small denominators (N or n below 30) should be interpreted descriptively and cautiously.
