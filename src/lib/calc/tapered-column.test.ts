import { describe, expect, it } from "vitest";
import { calculate, collectWarnings } from "./engine";
import { EMPTY_INPUTS } from "./examples";
import { buildSchedule } from "./schedule";
import {
  annulusPillVolumeAt,
  pillHeightOfVolume,
  pillVolumeOfHeight,
  staticSbpAtAnnulusPill,
  taperedGeometryError,
  taperedSegments,
  type TaperedGeometry,
} from "./tapered-column";
import type { WellInputs } from "./types";
import { annularBblFt, capBblFt } from "@/lib/utils";

/**
 * Reference table (270.08 / 180.97 / 89.11 / 355) is the 8.54 in casing run. The spec's
 * 0.05109 annulus cap is 8.535 in and its 0.07085 open-hole cap is 8.54 in, so both are
 * exercised: CASING_ID drives the main case, 8.535 is checked within 1 psi / 1 bbl.
 *
 * Generic EXAMPLE well: larger casing to the hanger, 6.875 in liner to the shoe, pill spotted inside the liner. */
const CASING_ID = 8.54;
const GEOM: TaperedGeometry = {
  spotMd: 12177,
  linerShoeMd: 14145,
  linerHangerMd: 10137,
  openHoleDia: 6.75,
  linerId: 6.875,
  casingIdLarger: CASING_ID,
  odDp: 4.5,
};

const TAPERED: WellInputs = {
  ...EMPTY_INPUTS,
  wellName: "EXAMPLE",
  client: "",
  date: "",
  producedBy: "",
  sectionType: "Production",
  pillMode: "noSlug",
  currentDepthMd: 20000,
  tdDepth: 20000,
  anchorMd: 14830,
  anchorTvd: 14595,
  casingMd: 14145,
  casingTvd: 14134,
  spotMd: 12177,
  spotTvd: 12177,
  openHoleDia: 6.75,
  odDp: 4.5,
  idDp: 3.826,
  idCasing: 6.875,
  desiredEmw: 16.5,
  currentMw: 15.6,
  kmw: 18.5,
  pumpDisp: 0.0635,
  sbpConnection: 683,
  fit: 17.5,
  maxFlowRate: 300,
  desiredResolution: 30,
  initialFlowRate: 300,
  overbalanceSlug: 300,
  safevisionNoSlug: 16,
  taperedOn: true,
  casingIdLarger: CASING_ID,
  linerId: 6.875,
  linerHangerMd: 10137,
  linerShoeMd: 14145,
  odDp1: 4.5,
  idDp1: 3.826,
  lengthDp1: 12177,
  odDp2: 4.5,
  idDp2: 3.826,
};

const LINER_ANN = annularBblFt(6.875, 4.5);
const CASING_ANN = annularBblFt(CASING_ID, 4.5);
const STRING = capBblFt(3.826);

describe("tapered capacities (test case)", () => {
  it("matches the rounded caps used in the spec", () => {
    expect(LINER_ANN).toBeCloseTo(0.02624, 5);
    expect(annularBblFt(8.535, 4.5)).toBeCloseTo(0.05109, 5);
    expect(CASING_ANN).toBeCloseTo(0.05118, 5);
    expect(capBblFt(6.875)).toBeCloseTo(0.04592, 5);
    expect(capBblFt(8.54)).toBeCloseTo(0.07085, 5);
    expect(LINER_ANN + STRING).toBeCloseTo(0.04046, 5);
    expect(annularBblFt(8.535, 4.5) + STRING).toBeCloseTo(0.06532, 4);
  });
});

describe("taperedSegments: stacked from the spot, not the liner shoe", () => {
  it("uses only the liner between spot and hanger, then casing", () => {
    const segs = taperedSegments(GEOM);
    expect(segs.map((s) => [s.kind, s.lengthFt])).toEqual([
      ["liner", 2040],
      ["casing", 10137],
    ]);
  });

  it("adds open hole when the spot is below the liner shoe", () => {
    const segs = taperedSegments({ ...GEOM, spotMd: 15000 });
    expect(segs.map((s) => [s.kind, s.lengthFt])).toEqual([
      ["openHole", 855],
      ["liner", 4008],
      ["casing", 10137],
    ]);
  });

  it("uses casing only when the spot is above the hanger", () => {
    const segs = taperedSegments({ ...GEOM, spotMd: 9000 });
    expect(segs.map((s) => [s.kind, s.lengthFt])).toEqual([["casing", 9000]]);
  });

  it("height <-> volume round-trips across the hanger", () => {
    const segs = taperedSegments(GEOM);
    for (const kind of ["bore", "annulus"] as const) {
      for (const h of [100, 2040, 2500, 4530]) {
        const v = pillVolumeOfHeight(segs, h, kind);
        expect(pillHeightOfVolume(segs, v, kind)).toBeCloseTo(h, 6);
      }
    }
  });
});

describe("taperedGeometryError (hard refusal)", () => {
  it("accepts the test case", () => {
    expect(taperedGeometryError(GEOM)).toBeNull();
  });
  it("refuses a hanger at or below the shoe", () => {
    expect(taperedGeometryError({ ...GEOM, linerHangerMd: 14145 })).toMatch(/hanger/);
  });
  it("refuses a liner ID that is not smaller than the casing", () => {
    expect(taperedGeometryError({ ...GEOM, linerId: 8.6 })).toMatch(/liner ID/);
  });
  it("refuses missing fields", () => {
    expect(taperedGeometryError({ ...GEOM, linerId: Number.NaN })).toMatch(/liner ID/);
  });
  it("needs a usable open hole when the spot is below the shoe", () => {
    expect(taperedGeometryError({ ...GEOM, spotMd: 15000, openHoleDia: 4 })).toMatch(/open-hole/);
  });
});

describe("calculate: tapered pill volume", () => {
  const r = calculate(TAPERED);

  it("gives the same pill whether the shoe is entered at 14,145 ft or at the spot depth", () => {
    const atSpot = calculate({ ...TAPERED, linerShoeMd: 12177 });
    expect(r.heightPillNoDp).toBe(4530);
    expect(r.totalPillVol).toBeCloseTo(270.08, 1);
    expect(r.requiredVolAnnulus).toBeCloseTo(180.97, 1);
    expect(r.finalKwm).toBeCloseTo(89.11, 1);
    expect(r.calculatedChase).toBeCloseTo(84.05, 1);
    expect(r.kwmPlusChase).toBe(355);
    expect(r.totalPillVol).toBeCloseTo(atSpot.totalPillVol, 9);
    expect(r.requiredVolAnnulus).toBeCloseTo(atSpot.requiredVolAnnulus, 9);
    expect(r.tapered.linerLength).toBe(2040);
  });

  it("is not a procedure error on the valid geometry", () => {
    expect(r.procedurePossible).toBe(true);
    expect(r.errorReason).toBeNull();
  });

  it("refuses with an error (not an info note) on a bad geometry", () => {
    const bad = calculate({ ...TAPERED, linerHangerMd: 14145 });
    expect(bad.procedurePossible).toBe(false);
    expect(bad.errorReason).toMatch(/hanger/);
    const w = collectWarnings({ ...TAPERED, linerHangerMd: 14145 }, bad);
    expect(w.some((x) => x.level === "error")).toBe(true);
  });

  it("keeps MASP on the shoe TVD", () => {
    expect(r.masp).toBeCloseTo((17.5 - 15.6) * 0.052 * 14134, 6);
  });
});

describe("static SBP step-down follows pill height", () => {
  const r = calculate(TAPERED);
  const sched = buildSchedule(TAPERED, r, "noSlug");

  it("matches 683 / 511 / 356 / 268 / 247 / 159 / 70 / 0", () => {
    expect(sched.rows.map((row) => Math.round(row.staticSbp))).toEqual([683, 511, 356, 268, 247, 159, 70, 0]);
  });

  it("with the 8.535 in casing the steps move by less than 1 psi", () => {
    const i = { ...TAPERED, casingIdLarger: 8.535 };
    const rows = buildSchedule(i, calculate(i), "noSlug").rows.map((row) => row.staticSbp);
    [683, 511, 356, 268, 247, 159, 70, 0].forEach((v, k) => expect(Math.abs(rows[k] - v)).toBeLessThan(1.1));
  });

  it("drops by the volume placed in each step (step 5 adds ~7 bbl so it drops ~21 psi, not 88)", () => {
    const st = sched.rows.map((row) => row.staticSbp);
    expect(st[3] - st[4]).toBeGreaterThan(15);
    expect(st[3] - st[4]).toBeLessThan(25);
  });

  it("uses the liner rate only up to the hanger (53.5 bbl)", () => {
    const segs = taperedSegments(GEOM);
    expect(pillHeightOfVolume(segs, 2040 * LINER_ANN, "annulus")).toBeCloseTo(2040, 6);
    expect(annulusPillVolumeAt(173, 173.16, 181)).toBe(0);
    expect(annulusPillVolumeAt(500, 173, 181)).toBe(181);
    expect(staticSbpAtAnnulusPill(segs, 30, 683, 0.1508)).toBeCloseTo(683 - 0.1508 * (30 / LINER_ANN), 6);
    expect(staticSbpAtAnnulusPill(segs, 1000, 683, 0.1508)).toBe(0);
  });

  it("dynamic SBP column uses the same height logic and never undershoots the old early drop", () => {
    const row3 = sched.rows[2];
    const row4 = sched.rows[3];
    const segs = taperedSegments(GEOM);
    const g = (18.5 - 15.6) * 0.052;
    const h30 = pillHeightOfVolume(segs, 30, "annulus");
    const h60 = pillHeightOfVolume(segs, 60, "annulus");
    expect(row3.sbp).toBeCloseTo(r.pressureDifferential - g * h30, 0);
    // Old code dropped the liner rate again on step 4 and hit the 50 psi floor (50.0).
    expect(typeof row4.sbp === "number" ? row4.sbp : 0).toBeCloseTo(Math.max(50, r.pressureDifferential - g * h60), 0);
    expect(typeof row4.sbp === "number" ? row4.sbp : 0).toBeGreaterThan(50);
  });
});

describe("balanced state with DP", () => {
  const r = calculate(TAPERED);

  it("balanced minimum height with DP stacks liner then casing: ~4,911 ft, top ~7,266 ft, ~16.58 ppge", () => {
    expect(r.minHeightPillWithDp).toBeGreaterThan(4900);
    expect(r.minHeightPillWithDp).toBeLessThan(4920);
    const top = 12177 - r.minHeightPillWithDp;
    expect(top).toBeGreaterThan(7255);
    expect(top).toBeLessThan(7280);
    const r535 = calculate({ ...TAPERED, casingIdLarger: 8.535 });
    expect(Math.abs(r535.minHeightPillWithDp - 4911)).toBeLessThan(3);
    const ppge = 16.5 + ((18.5 - 15.6) * (r.minHeightPillWithDp - r.heightPillNoDp)) / 14595;
    expect(ppge).toBeCloseTo(16.58, 2);
    // Volume check: 2,040 ft at 0.04046 + the rest at 0.06532 holds the whole pill.
    const segs = taperedSegments(GEOM);
    expect(pillVolumeOfHeight(segs, r.minHeightPillWithDp, "annulusPlusString", STRING)).toBeCloseTo(
      r.totalPillVol,
      6,
    );
  });

  it("the old uniform cap would have placed the same pill 1,700 ft too tall", () => {
    const uniform = r.totalPillVol / (LINER_ANN + STRING);
    expect(uniform).toBeGreaterThan(6600);
  });

  it("equalize converts the dump to height at the casing cap where the pill top is", () => {
    const gain = r.minHeightWithDp - r.heightPillNoDp;
    expect(gain).toBeGreaterThan(0);
    expect(gain * CASING_ANN).toBeCloseTo(r.equalizeDumpBbl, 3);
  });

  it("keeps every barrel: annulus (piecewise) + string KMW = total pill", () => {
    const segs = taperedSegments(GEOM);
    const annulus = pillVolumeOfHeight(segs, r.minHeightWithDp, "annulus");
    expect(annulus + r.remainingKmwInDp).toBeCloseTo(r.totalPillVol, 3);
  });
});
