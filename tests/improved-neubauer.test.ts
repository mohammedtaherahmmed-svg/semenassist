import { describe, expect, it } from "vitest";
import { calculateImprovedNeubauerConcentration } from "../shared/improved-neubauer";

describe("Improved Neubauer concentration calculation", () => {
  it("calculates pooled concentration from two chambers using explicit counted areas", () => {
    const result = calculateImprovedNeubauerConcentration({
      chamberDepthMm: 0.1,
      dilutionFactor: 20,
      replicates: [
        { count: 100, countedAreaMm2: 0.2 },
        { count: 110, countedAreaMm2: 0.2 },
      ],
    });

    expect(result.concentrationMillionPerMl).toBeCloseTo(105, 8);
    expect(result.replicateConcentrationsMillionPerMl).toHaveLength(2);
    expect(result.replicateConcentrationsMillionPerMl[0]).toBeCloseTo(100, 10);
    expect(result.replicateConcentrationsMillionPerMl[1]).toBeCloseTo(110, 10);
    expect(result.totalCount).toBe(210);
    expect(result.totalCountedVolumeUl).toBeCloseTo(0.04, 10);
    expect(result.replicateRelativeDifferencePercent).toBeCloseTo(9.5238095, 6);
  });

  it("rejects fewer than two chamber replicates", () => {
    expect(() => calculateImprovedNeubauerConcentration({
      chamberDepthMm: 0.1,
      dilutionFactor: 20,
      replicates: [{ count: 10, countedAreaMm2: 0.2 }],
    })).toThrow(/two independent/);
  });

  it("rejects invalid geometry, dilution, and counts", () => {
    const base = {
      chamberDepthMm: 0.1,
      dilutionFactor: 20,
      replicates: [
        { count: 10, countedAreaMm2: 0.2 },
        { count: 12, countedAreaMm2: 0.2 },
      ],
    };
    expect(() => calculateImprovedNeubauerConcentration({ ...base, chamberDepthMm: 0 })).toThrow();
    expect(() => calculateImprovedNeubauerConcentration({ ...base, dilutionFactor: -1 })).toThrow();
    expect(() => calculateImprovedNeubauerConcentration({
      ...base,
      replicates: [{ count: 1.5, countedAreaMm2: 0.2 }, base.replicates[1]],
    })).toThrow(/non-negative safe integer/);
    expect(() => calculateImprovedNeubauerConcentration({
      ...base,
      replicates: [base.replicates[0], { count: 1, countedAreaMm2: 0 }],
    })).toThrow(/greater than zero/);
  });

  it("does not invent a replicate agreement threshold", () => {
    const result = calculateImprovedNeubauerConcentration({
      chamberDepthMm: 0.1,
      dilutionFactor: 20,
      replicates: [
        { count: 20, countedAreaMm2: 0.2 },
        { count: 100, countedAreaMm2: 0.2 },
      ],
    });
    expect(result.replicateRelativeDifferencePercent).toBeGreaterThan(100);
    expect(result.warnings).toEqual([]);
  });

  it("flags zero-count replicates for operator review", () => {
    const result = calculateImprovedNeubauerConcentration({
      chamberDepthMm: 0.1,
      dilutionFactor: 20,
      replicates: [
        { count: 0, countedAreaMm2: 0.2 },
        { count: 10, countedAreaMm2: 0.2 },
      ],
    });
    expect(result.warnings.length).toBeGreaterThan(0);
  });
});
