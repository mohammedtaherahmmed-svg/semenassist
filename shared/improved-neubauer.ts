/**
 * Improved Neubauer manual-count calculation core.
 *
 * Geometry is supplied explicitly for every replicate. Do not assume that a
 * particular square pattern was counted: countedAreaMm2 must represent the
 * actual, verified area included by the operator/protocol.
 *
 * concentration (million/mL) = count × dilutionFactor /
 *   (countedAreaMm2 × chamberDepthMm × 1000)
 *
 * because mm³ = µL and 1 mL = 1000 µL.
 */
export type NeubauerReplicateInput = {
  /** Number of spermatozoa counted in this chamber/replicate. */
  count: number;
  /** Sum of the actual grid area counted, in mm². */
  countedAreaMm2: number;
};

export type ImprovedNeubauerInput = {
  replicates: NeubauerReplicateInput[];
  /** Improved Neubauer nominal depth is commonly 0.1 mm; verify the chamber. */
  chamberDepthMm: number;
  /** Actual dilution ratio, e.g. 1:20 is entered as 20. */
  dilutionFactor: number;
};

export type ImprovedNeubauerResult = {
  method: "improved-neubauer-manual-count";
  unit: "million/mL";
  replicateConcentrationsMillionPerMl: number[];
  totalCount: number;
  totalCountedVolumeUl: number;
  concentrationMillionPerMl: number;
  replicateRelativeDifferencePercent: number | null;
  replicateCount: number;
  warnings: string[];
};

function assertPositiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be a finite number greater than zero.`);
  }
}

function assertCount(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("Each replicate count must be a non-negative safe integer.");
  }
}

/** Calculate concentration from two or more independently counted chambers. */
export function calculateImprovedNeubauerConcentration(
  input: ImprovedNeubauerInput,
): ImprovedNeubauerResult {
  if (!Array.isArray(input.replicates) || input.replicates.length < 2) {
    throw new Error("At least two independent chamber replicates are required.");
  }
  assertPositiveFinite(input.chamberDepthMm, "Chamber depth");
  assertPositiveFinite(input.dilutionFactor, "Dilution factor");

  let totalCount = 0;
  let totalCountedVolumeUl = 0;
  const replicateConcentrationsMillionPerMl = input.replicates.map((replicate) => {
    assertCount(replicate.count);
    assertPositiveFinite(replicate.countedAreaMm2, "Counted area");
    const volumeUl = replicate.countedAreaMm2 * input.chamberDepthMm;
    totalCount += replicate.count;
    totalCountedVolumeUl += volumeUl;
    return (replicate.count * input.dilutionFactor) / (volumeUl * 1000);
  });

  const concentrationMillionPerMl =
    (totalCount * input.dilutionFactor) / (totalCountedVolumeUl * 1000);

  const first = replicateConcentrationsMillionPerMl[0];
  const second = replicateConcentrationsMillionPerMl[1];
  const mean = (first + second) / 2;
  const replicateRelativeDifferencePercent =
    mean === 0 ? (first === second ? 0 : null) : (Math.abs(first - second) / mean) * 100;

  const warnings: string[] = [];
  if (input.replicates.some((replicate) => replicate.count === 0)) {
    warnings.push("At least one replicate has a zero count; verify loading, chamber filling, and counted area.");
  }
  if (input.replicates.length > 2) {
    warnings.push("More than two replicates were pooled; review each replicate separately before reporting.");
  }

  return {
    method: "improved-neubauer-manual-count",
    unit: "million/mL",
    replicateConcentrationsMillionPerMl,
    totalCount,
    totalCountedVolumeUl,
    concentrationMillionPerMl,
    replicateRelativeDifferencePercent,
    replicateCount: input.replicates.length,
    warnings,
  };
}
