# AMR field mapping — MVP

## AST import: one row per isolate × antimicrobial agent

| Excel / source column | Google Sheets column | Rule |
|---|---|---|
| Hospital_ID | hospital_id | Link to facility registry when matched; verify whether the value is the facility EDRPOU before using it as such |
| Hospital_Name | hospital_name | Preserve source value |
| Region_Oblast | region_oblast | Context field; no oblast aggregate in MVP |
| Territorial_Hromada | territorial_hromada | Facility location |
| Settlement | settlement | Facility location |
| Patient_ID | patient_id | Must be pseudonymized before import; stable within the reporting population |
| Sample_ID | sample_id | Specimen identifier; used with Bacterial_Species as the operational isolate key in this 16-field schema |
| Sampling_Date | sampling_date | ISO date preferred; date of specimen collection |
| Sample_Matrix_Type | sample_matrix_type | Controlled dictionary required for urine/blood subreports |
| Bacterial_Species | bacterial_species | Preserve scientific name |
| Antimicrobial_Agent | antimicrobial_agent | Controlled dictionary required; preserve the tested agent and formulation |
| MIC_Operator | mic_operator | Preserve <, <=, =, >=, > |
| MIC_Value | mic_value | Store as text to preserve ranges and precision |
| Zone_Diameter | zone_diameter | Numeric when available |
| SIR_Category | sir_category | S, I, R separately |
| Interpretation_Standard | interpretation_standard | Preserve standard and exact version used for interpretation |

The AST template follows the agreed 16-field structure. Sample_ID is used with Bacterial_Species as the operational isolate key; all antimicrobial-agent result rows for the same sample and species must share the same Sample_ID. This assumes one isolate of a given species per sample. If multiple isolates of the same species are recovered from one sample, the current schema cannot distinguish them and those records must be resolved before reporting. Because Sample_Source and Sample_Indication are not included, the source workbook must be restricted to human diagnostic specimens before calculation; the component cannot independently exclude environmental, animal, screening or surveillance specimens.

**Facility identifier mapping is not yet confirmed against the live workbook.** The application currently attempts to match Hospital_ID to the selected facility EDRPOU. Before operational use, verify this against actual AST_Data and Facilities records, including whether EDRPOU values are stored as text and preserve leading zeroes.

## WGS import: one row per isolate analysis

Sample_ID, Isolate_ID, Sequencing_Date, Sequencing_Platform, MLST_ST, Serotype_K_O_Antigen, AMR_Genotype_Genes, Point_Mutations, Virulence_Genes, Plasmid_Replicon_Type, FASTA_FASTQ_File_Link.

Optional provenance fields: Assembly_Accession, BioSample_ID, SRA_Accession, Analysis_Pipeline, Analysis_Version, Quality_Control_Status, Analysis_Date.

## Counting and interpretation safeguards

- Keep sample, isolate, patient, and AST-result counts separate.
- Do not label isolate counts as prevalence.
- Cumulative antibiograms use the first isolate of each organism per patient in the reporting period; retain all antimicrobial-agent results belonging to that selected isolate.
- For specimen-specific reports, define the specimen subgroup first, then apply the first-isolate rule within that subgroup.
- Include only human diagnostic specimens; screening, surveillance and environmental specimens must be excluded upstream because the agreed 16-field schema has no Sample_Source or Sample_Indication columns.
- Report %S using category S only; retain category I separately and never merge it into S.
- For each organism–antimicrobial pair, retain the tested-isolate denominator; do not infer missing AST results.
- Do not display %S as a stable estimate when fewer than 30 isolates were tested for that organism–antimicrobial pair.
- Do not calculate resistance percentages until the denominator, organism/drug pair, deduplication rule, and time window are explicitly approved.
- Preserve the interpretation standard/version for every AST result. Do not aggregate mixed breakpoint versions without reinterpreting raw MIC/zone data under one selected version.
- EUCAST I remains distinct from S and R.
- Confirm that agents included in a routine antibiogram are routinely tested for the relevant organism and are not selectively tested only after suspected resistance.
- Do not infer genotype-phenotype concordance solely from co-occurrence of a gene and phenotype.
- Keep WGS file links private; no public exposure of raw FASTA/FASTQ or patient-linked metadata.

## Validation status

The cumulative-antibiogram component and synthetic fixture are software-development artifacts. Actual source-column mapping, local dictionaries, laboratory workflows and report outputs still require verification with the facility workbook and laboratory specialists. An automated data-quality pass is not equivalent to laboratory or clinical approval.
