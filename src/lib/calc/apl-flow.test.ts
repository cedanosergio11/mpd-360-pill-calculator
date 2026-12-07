import { describe, expect, it } from "vitest";
import {
  APL_FLOW_EXPONENT,
  aplAtFlow,
  applyMinFlow,
  anchorEmwAtOvershoot,
  flowToHoldFloor,
  overshootPsi,
  pumpsOffNote,
  requiredDynamicSbp,
  staticAnchorEmwPpg,
} from "./apl-flow";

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


describe("flowToHoldFloor", () => {
  const apl0 = (16 - 15.6) * 0.052 * 14595; // 303.576
  const q0 = 300;
  const floor = 50;

  it("caps at q0 when static − floor exceeds the anchor APL", () => {
    expect(flowToHoldFloor(683, floor, apl0, q0, 1.8)).toBe(300);
    expect(flowToHoldFloor(511, floor, apl0, q0, 1.8)).toBe(300);
    expect(flowToHoldFloor(356, floor, apl0, q0, 1.8)).toBe(300);
  });

  it("solves q = q0 × ((static − floor) / APL0)^(1/n) on Case A mid rows", () => {
    // MPGenie ballpark: 250 / 236 / 170 / 67 on the rows that can still meet the floor.
    expect(flowToHoldFloor(267.97, floor, apl0, q0, 1.8)).toBeCloseTo(250, 0);
    expect(flowToHoldFloor(247.02, floor, apl0, q0, 1.8)).toBeCloseTo(236, 0);
    expect(flowToHoldFloor(158.62, floor, apl0, q0, 1.8)).toBeCloseTo(169.5, 0);
    expect(flowToHoldFloor(70.22, floor, apl0, q0, 1.8)).toBeCloseTo(67, 0);
  });

  it("returns 0 when static cannot meet the floor at any flow", () => {
    expect(flowToHoldFloor(50, floor, apl0, q0, 1.8)).toBe(0);
    expect(flowToHoldFloor(0, floor, apl0, q0, 1.8)).toBe(0);
    expect(flowToHoldFloor(20, floor, apl0, q0, 1.8)).toBe(0);
  });
});

describe("applyMinFlow", () => {
  it("does not clamp when the minimum is 0 or unused", () => {
    expect(applyMinFlow(67, 0)).toEqual({ flowGpm: 67, heldAtMinFlow: false });
    expect(applyMinFlow(67, Number.NaN)).toEqual({ flowGpm: 67, heldAtMinFlow: false });
  });

  it("runs at the minimum and flags when the solved rate is below it", () => {
    expect(applyMinFlow(67, 80)).toEqual({ flowGpm: 80, heldAtMinFlow: true });
    expect(applyMinFlow(0, 80)).toEqual({ flowGpm: 80, heldAtMinFlow: true });
    expect(applyMinFlow(250, 80)).toEqual({ flowGpm: 250, heldAtMinFlow: false });
  });
});

describe("anchorEmwAtOvershoot", () => {
  it("matches the 98 psi / 16.63 ppge worked example", () => {
    const over = overshootPsi(-97.92);
    expect(over).toBeCloseTo(97.92, 6);
    const emw = anchorEmwAtOvershoot(16.5, over, 14595);
    expect(emw).toBeCloseTo(16.63, 2);
    expect(emw).toBeCloseTo(16.5 + 97.92 / (0.052 * 14595), 12);
  });
});

describe("staticAnchorEmwPpg and pumpsOffNote", () => {
  it("is 16.50 for Case A and formats to 2 decimals", () => {
    const emw = staticAnchorEmwPpg(15.6, (16.5 - 15.6) * 0.052 * 14595, 14595);
    expect(emw).toBeCloseTo(16.5, 12);
    expect(pumpsOffNote(emw)).toBe("Pumps off: SBP 0, anchor 16.50 static");
  });
});
