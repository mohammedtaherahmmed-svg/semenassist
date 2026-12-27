# Improved Neubauer support — implementation phase 1

## Scope delivered in this phase

- A pure TypeScript concentration-calculation core for Improved Neubauer manual counts.
- Independent replicate counts and explicitly entered counted grid area for each chamber.
- Explicit chamber depth and dilution factor; no hidden assumptions about which squares were counted.
- Pooled concentration in million/mL, per-replicate concentrations, total counted volume, and replicate relative difference.
- Unit tests for the calculation and invalid inputs.

## Calculation

For each replicate:

`volume (µL) = countedArea (mm²) × chamberDepth (mm)`

`concentration (million/mL) = count × dilutionFactor / (volume (µL) × 1000)`

The pooled result is calculated from the sum of counts divided by the sum of counted volumes, not by blindly averaging replicate concentrations.

## Operator workflow required before clinical use

1. Confirm the chamber is an Improved Neubauer chamber and verify its depth/certificate (commonly nominal 0.1 mm; do not assume a damaged or different chamber has this depth).
2. Enter the actual dilution ratio used (for example, 1:20 is entered as 20).
3. Record the exact grid squares counted in each chamber and calculate their total area from the chamber's verified grid geometry.
4. Count the required number of cells per the laboratory's validated WHO 6th edition procedure, with independent chamber replicates.
5. Review replicate agreement, chamber filling, mixing, settling, debris, and edge-counting rules before releasing a result.

## Deliberate limitations

- This phase does not add camera/YOLO automatic sperm detection or image-based grid recognition.
- This phase does not add an app screen or persist results into patient/sample records.
- No clinical replicate acceptance cutoff is hard-coded; it must be selected from the validated procedure and applicable WHO guidance.
- A mathematically correct concentration calculation does not establish analytical or clinical validation.
- Do not label output as WHO-compliant until the full specimen preparation, counting, QC, and reporting workflow is validated against the WHO 6th edition and expert reference counts.
