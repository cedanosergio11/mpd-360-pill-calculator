import { describe, expect, it } from "vitest";
import { APL_FLOW_EXPONENT, aplAtFlow, requiredDynamicSbp } from "./apl-flow";

describe("aplAtFlow", () => {
  const apl0 = (16 - 15.6) * 0.052 * 14595; // Case A anchor APL, 303.576 psi at 300 gpm

  it("is a named assumption of 1.8", () => {
    expect(APL_FLOW_EXPONENT).toBe(1.8);
  });

  it("returns the anchor APL at the anchor rate", () => {
    expect(aplAtFlow(apl0, 300, 300)).toBeCloseTo(apl0, 12);
    expect(aplAtFlow(apl0, 300, 300, 1.8)).toBeCloseTo(apl0, 12);
  });

  it("scales as (q/q0)^n", () => {
    expect(aplAtFlow(apl0, 300, 190, 1.8)).toBeCloseTo(apl0 * (190 / 300) ** 1.8, 12);
    expect(aplAtFlow(apl0, 300, 70, 1.8)).toBeCloseTo(apl0 * (70 / 300) ** 1.8, 12);
    // Case A ballpark: ~133 psi at 190 gpm, ~22 psi at 70 gpm (these are APL, not overshoot).
    expect(aplAtFlow(apl0, 300, 190, 1.8)).toBeCloseTo(133, 0);
    expect(aplAtFlow(apl0, 300, 70, 1.8)).toBeCloseTo(22, 0);
  });

  it("is 0 at zero or negative flow and NaN on bad input", () => {
    expect(aplAtFlow(apl0, 300, 0)).toBe(0);
    expect(aplAtFlow(apl0, 300, -10)).toBe(0);
    expect(aplAtFlow(apl0, 0, 190)).toBeNaN();
    expect(aplAtFlow(Number.NaN, 300, 190)).toBeNaN();
  });
});

describe("requiredDynamicSbp", () => {
  it("is static minus APL; a 70 psi static at 133 psi APL overshoots by 63", () => {
    expect(requiredDynamicSbp(70, 133)).toBe(-63);
    expect(requiredDynamicSbp(0, 133)).toBe(-133);
    expect(requiredDynamicSbp(70, 22)).toBe(48);
  });
});
