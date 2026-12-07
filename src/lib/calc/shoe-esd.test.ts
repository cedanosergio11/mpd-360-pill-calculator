import { describe, expect, it } from "vitest";
import { calculate, esdCasingWithDp, esdTargetWithDp, pillHeightWithDp } from "./engine";
import { EXAMPLE_1, EMPTY_INPUTS } from "./examples";
import { buildSteelSchedule } from "./steel";
import type { WellInputs } from "./types";
import { round } from "../utils";

/** EXAMPLE sheet inputs (12.25 in intermediate, shoe 3199 MD / 3187 TVD). */
const EXAMPLE_5: WellInputs = {
  ...EMPTY_INPUTS,
  wellName: "EXAMPLE",
  client: "",
  date: "2026-10-05",
  sectionType: "Intermediate",
  pillMode: "noSlug",
  currentDepthMd: 10530,
  anchorMd: 10480,
  anchorTvd: 10466,
  casingMd: 3199,
  casingTvd: 3187,
  spotMd: 10480,
  spotTvd: 10466,
  openHoleDia: 12.25,
  odDp: 5.5,
  idDp: 4.778,
  idCasing: 12.515,
  currentMw: 11.4,
  kmw: 14,
  desiredEmw: 12,
  sbpConnection: 325,
  fit: 12.6,
  maxFlowRate: 300,
  initialFlowRate: 300,
  safevisionNoSlug: 11.5,
  pumpDisp: 0.0914,
  desiredResolution: 30,
  overbalanceSlug: 300,
  taperedOn: false,
  odDp1: 5.5,
  idDp1: 4.778,
};

describe("shoe ESD — EXAMPLE (pill top far below the shoe)", () => {
  const r = calculate(EXAMPLE_5);

  it("keeps pill sizing and MASP", () => {
    expect(r.heightPillNoDp).toBe(2420);
    expect(round(r.masp, 0)).toBe(199);
    expect(r.totalPillVol).toBe(353);
    expect(r.correctedPillVol).toBe(282);
    expect(round(r.minHeightPillWithDp, 0)).toBe(2547);
    // With DP reports the balanced state (string open): same as the sheet's min height. It was
    // the float air-cap height, 2446 ft.
    expect(round(pillHeightWithDp(r), 0)).toBe(2547);
  });

  it("shoe ESD is current MW with and without DP, never below it", () => {
    // Pill top 10466 - 2420 = 8046 TVD, ~4860 ft below the 3187 TVD shoe.
    expect(r.esdCasingNoDp).toBe(11.4);
    expect(r.balancedEsdCasing).toBe(11.4);
    expect(esdCasingWithDp(r)).toBe(11.4);
    expect(r.addPpgCsg).toBe(0);
  });

  it("anchor still gets the balanced extra", () => {
    expect(round(esdTargetWithDp(r, 12), 3)).toBe(12.032);
    expect(r.addPpgTarget).toBeGreaterThan(0);
  });
});

describe("shoe ESD — pill reaches into casing (hand calc)", () => {
  // Same well, shoe moved to 9000 MD / 8990 TVD.
  const w: WellInputs = { ...EXAMPLE_5, wellName: "Deep shoe", casingMd: 9000, casingTvd: 8990 };
  const r = calculate(w);

  it("no DP: 11.4 + (2420 - 10466 + 8990) x 2.6 / 8990", () => {
    // 944 ft of KMW above the shoe -> 11.4 + 944 * 2.6 / 8990 = 11.6730
    expect(r.heightPillNoDp).toBe(2420);
    expect(r.esdCasingNoDp).toBeCloseTo(11.4 + (944 * 2.6) / 8990, 9);
    expect(round(r.esdCasingNoDp, 4)).toBe(11.673);
  });

  it("with DP: full balanced extra lands above the shoe (same shoe formula)", () => {
    // Balanced state: 2542 ft with the string open. (Was the float U-tube, dump 3.155 bbl at
    // 2445.70 ft; that bisection is no longer in the result.)
    expect(round(r.minHeightWithDp, 0)).toBe(2542);
    expect(r.balancedEsdCasing).toBe(r.esdCasingNoDp + r.balancedAdditionalPsi / (0.052 * 8990));
    const above = r.minHeightWithDp - (10466 - 8990);
    expect(r.balancedEsdCasing).toBeCloseTo(11.4 + (above * 2.6) / 8990, 9);
    expect(round(esdCasingWithDp(r), 4)).toBe(round(11.4 + (above * 2.6) / 8990, 4));
  });
});

describe("shoe ESD — only the equalized pill crosses the shoe", () => {
  // Shoe at 8033 TVD: 10466 - 8033 = 2433 ft, between 2420 (no DP) and ~2446 (with DP).
  const r = calculate({ ...EXAMPLE_5, wellName: "Crossing shoe", casingMd: 8045, casingTvd: 8033 });

  it("no DP stays at MW, with DP counts only the part above the shoe", () => {
    expect(r.esdCasingNoDp).toBe(11.4);
    const above = r.minHeightWithDp - 2433;
    expect(above).toBeGreaterThan(0);
    expect(above).toBeLessThan(r.minHeightWithDp - r.heightPillNoDp);
    expect(r.balancedEsdCasing).toBeCloseTo(11.4 + (above * 2.6) / 8033, 9);
    expect(r.balancedEsdCasing).toBeLessThan(11.4 + r.balancedAdditionalPsi / (0.052 * 8033));
  });
});

describe("steel displacement — shoe EMW follows each row's pill", () => {
  it("EXAMPLE: pill stays below the shoe on every row -> 11.40", () => {
    const steel = buildSteelSchedule(EXAMPLE_5, calculate(EXAMPLE_5));
    expect(steel.rows.map((row) => row.bitDepth)).toEqual([0, 8060, 10480]);
    for (const row of steel.rows) expect(row.emwShoeStatic).toBe(11.4);
  });

  it("EXAMPLE 1: pill crosses the shoe (hand calc)", () => {
    const steel = buildSteelSchedule(EXAMPLE_1, calculate(EXAMPLE_1));
    const at = (bit: number) => steel.rows.find((row) => row.bitDepth === bit)!;
    const casingCap = 6.875 ** 2 / 1029.4;
    const annularCap = (6.875 ** 2 - 4.5 ** 2) / 1029.4;
    const pillWithPipe = (3730 * casingCap) / annularCap; // 6525.9 ft of no-DP pill around pipe
    const shoe = (topMd: number) => 15.3 + (3.2 * (10426 - (topMd * 10426) / 10785)) / 10426;

    // Before steel: pill 7951..11681 MD, top 7686 TVD -> 2740 ft of KMW above the 10426 TVD shoe.
    expect(at(0).emwShoeStatic).toBeCloseTo(shoe(7951), 9);
    expect(round(at(0).emwShoeStatic, 4)).toBe(16.1409);
    // Bit at spot: pill top rises to 11681 - 6525.9 = 5155 MD.
    expect(at(11681).emwShoeStatic).toBeCloseTo(shoe(11681 - pillWithPipe), 9);
    expect(round(at(11681).emwShoeStatic, 4)).toBe(16.9704);
    // Bit 12500: base pushed up to the interface, top = interface - 6525.9.
    const row = at(12500);
    expect(row.emwShoeStatic).toBeCloseTo(shoe(row.interfaceDepth - pillWithPipe), 9);
    expect(round(row.emwShoeStatic, 4)).toBe(17.1526);
    // Never above KMW (old formula gave 18.89 > 18.5).
    for (const r of steel.rows) expect(r.emwShoeStatic).toBeLessThanOrEqual(18.5 + 1e-9);
  });
});
