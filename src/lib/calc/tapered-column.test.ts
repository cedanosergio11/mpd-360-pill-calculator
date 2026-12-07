import { describe, expect, it } from "vitest";
import { APL_FLOW_EXPONENT, aplAtFlow } from "./apl-flow";
import { calculate, collectWarnings } from "./engine";
import { EMPTY_INPUTS } from "./examples";
import { buildSchedule, CHOKE_CONTROL_FLOOR_PSI } from "./schedule";
import { isBelowTarget, isNearFit } from "./balanced";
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
 * "Case A" (generic, no real names). Reference table 270.08 / 180.97 / 89.11 / 355 is the 8.54 in
 * larger casing run; 8.535 in is also exercised within 1 psi / 3 ft. Capacities always come
 * from the entered IDs (no capacity constants in src or tests).
 *
 * Larger casing to the hanger, 6.875 in liner to the shoe, pill spotted inside the liner. */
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
  wellName: "Case A",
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

describe("capacities come from the entered IDs", () => {
  it("annulus and string caps are (ID^2 - OD^2) / 1029.4 and ID^2 / 1029.4", () => {
    expect(LINER_ANN).toBeCloseTo((6.875 ** 2 - 4.5 ** 2) / 1029.4, 12);
    expect(CASING_ANN).toBeCloseTo((CASING_ID ** 2 - 4.5 ** 2) / 1029.4, 12);
    expect(STRING).toBeCloseTo(3.826 ** 2 / 1029.4, 12);
    const segs = taperedSegments(GEOM);
    expect(segs[0].annulusBblFt).toBe(LINER_ANN);
    expect(segs[1].annulusBblFt).toBe(CASING_ANN);
    // A different entered ID changes the capacity: nothing is hardcoded.
    const wider = taperedSegments({ ...GEOM, casingIdLarger: 9.625 });
    expect(wider[1].annulusBblFt).toBeCloseTo((9.625 ** 2 - 4.5 ** 2) / 1029.4, 12);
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

  it("required dynamic SBP is this row's static minus APL at this row's flow", () => {
    const n = r.assumptions.aplFlowExponent;
    expect(n).toBe(APL_FLOW_EXPONENT);
    for (const row of sched.rows) {
      const apl = aplAtFlow(r.initialApl, 300, row.flow, n);
      expect(row.aplPsi).toBeCloseTo(apl, 9);
      expect(row.dynamicSbpRequired).toBeCloseTo(row.staticSbp - apl, 9);
    }
    // Step 3 (60 bbl annulus, 300 gpm) is still just above the floor.
    expect(sched.rows[2].dynamicSbpRequired).toBeGreaterThan(50);
    // Step 4 is the 90 bbl / 268 psi static row: first overshoot at 300 gpm.
    const row4 = sched.rows[3];
    expect(row4.volume).toBeCloseTo(263, 2);
    expect(Math.round(row4.staticSbp)).toBe(268);
    expect(row4.flow).toBe(300);
    expect(row4.dynamicSbpRequired).toBeLessThan(0);
    expect(row4.targetExceeded?.psi).toBeCloseTo(-row4.dynamicSbpRequired, 9);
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
    // Volume check: liner (annulus + string) cap up to the hanger, casing above, holds the whole pill.
    const segs = taperedSegments(GEOM);
    expect(pillVolumeOfHeight(segs, r.minHeightPillWithDp, "annulusPlusString", STRING)).toBeCloseTo(
      r.totalPillVol,
      6,
    );
  });

  it("exposes balancedWithDp and drives the displayed with-DP fields from it", () => {
    const b = r.balancedWithDp;
    expect(b.label).toBe("Balanced after U-tube (string open)");
    expect(b.heightFt).toBe(r.minHeightWithDp);
    expect(b.heightFt).toBe(r.minHeightPillWithDp);
    expect(b.topMdFt).toBeCloseTo(12177 - b.heightFt, 9);
    expect(r.topOfPillWithDp).toBeCloseTo(b.topMdFt, 9);
    expect(b.anchorEsdPpg).toBe(r.anchorPointEsd);
    expect(b.anchorEsdPpg).toBeCloseTo(16.575, 2);
    expect(b.reachesSurface).toBe(false);
    expect(b.vsTargetPpg).toBeCloseTo(b.anchorEsdPpg - 16.5, 9);
  });

  it("belowTarget is only true when the anchor ESD is under the target", () => {
    expect(r.balancedWithDp.belowTarget).toBe(false);
    expect(isBelowTarget(16.49, 16.5)).toBe(true);
    expect(isBelowTarget(16.5, 16.5)).toBe(false);
    expect(isBelowTarget(16.58, 16.5)).toBe(false);
  });

  it("nearFit reads the FIT input: within 0.2 ppg of it (or above), null with no FIT", () => {
    // FIT 17.5 in the case: 16.575 is 0.925 below it.
    expect(r.balancedWithDp.nearFit).toBe(false);
    expect(calculate({ ...TAPERED, fit: 16.7 }).balancedWithDp.nearFit).toBe(true);
    expect(calculate({ ...TAPERED, fit: 16.9 }).balancedWithDp.nearFit).toBe(false);
    expect(calculate({ ...TAPERED, fit: "" }).balancedWithDp.nearFit).toBeNull();
    expect(isNearFit(17.3, 17.5)).toBe(true);
    expect(isNearFit(17.29, 17.5)).toBe(false);
    expect(isNearFit(17.6, 17.5)).toBe(true);
    expect(isNearFit(17.3, Number.NaN)).toBeNull();
  });

  it("the old uniform cap would have placed the same pill 1,700 ft too tall", () => {
    const uniform = r.totalPillVol / (LINER_ANN + STRING);
    expect(uniform).toBeGreaterThan(6600);
  });

  it("the dump is the annulus volume of the added height, at the casing cap where the pill top is", () => {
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

describe("annularAtSpot / kmwRoomWithPipe use the stacked column", () => {
  it("tapered: liner annulus between spot and hanger plus larger casing above", () => {
    const r = calculate(TAPERED);
    expect(r.annularAtSpot).toBeCloseTo(2040 * LINER_ANN + 10137 * CASING_ANN, 6);
    expect(r.kmwRoomWithPipe).toBe(Math.round(r.annularAtSpot + STRING * 12177));
  });

  it("plain: unchanged casing + open hole sum", () => {
    const r = calculate({ ...TAPERED, taperedOn: false, idCasing: CASING_ID });
    expect(r.annularAtSpot).toBeCloseTo(12177 * CASING_ANN, 6);
  });
});

/** Plain (non-tapered) Case A run for the step-down checks. */
const PLAIN: WellInputs = { ...TAPERED, taperedOn: false, idCasing: CASING_ID };

describe("volume-based step-down in plain and slug runs", () => {
  it("plain: every step drops by the height its own volume places; a short step drops less", () => {
    const r = calculate(PLAIN);
    const rows = buildSchedule(PLAIN, r, "noSlug").rows;
    const g = (18.5 - 15.6) * 0.052;
    rows.forEach((row) => {
      const ann = Math.min(Math.max(0, row.volume - r.drillStringVolAtSpot), Math.max(r.requiredVolAnnulus, r.correctedPillVol));
      expect(row.staticSbp).toBeCloseTo(Math.max(0, r.staticStrippingPressure - (g * ann) / CASING_ANN), 6);
    });
    const full = (30 / CASING_ANN) * g;
    const short = rows.findIndex((row, i) => i > 0 && row.volume - rows[i - 1].volume < 29.9 && row.staticSbp > 0);
    expect(short).toBeGreaterThan(0);
    const drop = rows[short - 1].staticSbp - rows[short].staticSbp;
    expect(drop).toBeLessThan(full - 1);
    expect(drop).toBeCloseTo(((rows[short].volume - rows[short - 1].volume) / CASING_ANN) * g, 6);
  });

  it("slug: no annulus drop until the string volume is pumped, then the same height logic", () => {
    const i: WellInputs = { ...PLAIN, pillMode: "withSlug" };
    const r = calculate(i);
    const rows = buildSchedule(i, r, "withSlug").rows;
    const g = (18.5 - 15.6) * 0.052;
    expect(r.slugPsiEquivalent).toBe(0);
    rows.forEach((row) => {
      const ann = Math.min(Math.max(0, row.volume - r.drillStringVolAtSpot), Math.max(r.requiredVolAnnulus, r.correctedPillVol));
      expect(row.staticSbp).toBeCloseTo(Math.max(0, r.staticStrippingPressure - (g * ann) / CASING_ANN), 6);
    });
    expect(rows[1].staticSbp).toBe(r.staticStrippingPressure);
  });
});

describe("dynamic overcapacity is returned, not clamped silently", () => {
  it("reports psi over target and the gpm of the step; Open Choke rows carry it", () => {
    const r = calculate(PLAIN);
    const sched = buildSchedule(PLAIN, r, "noSlug");
    const over = sched.rows.filter((row) => row.targetExceeded);
    expect(over.length).toBeGreaterThan(0);
    for (const row of over) {
      expect(row.dynamicSbpRequired).toBeLessThan(0);
      expect(row.targetExceeded?.psi).toBeCloseTo(-row.dynamicSbpRequired, 9);
      expect(row.targetExceeded?.gpm).toBe(row.flow);
      expect(row.sbp).toBe("Open Choke");
    }
    for (const row of sched.rows.filter((x) => !x.targetExceeded)) {
      expect(row.dynamicSbpRequired).toBeGreaterThanOrEqual(0);
    }
    const worst = Math.max(...over.map((row) => row.targetExceeded!.psi));
    expect(sched.targetExceeded?.psi).toBe(worst);
    expect(sched.targetExceeded?.gpm).toBeGreaterThan(0);
    expect(sched.firstTargetExceeded?.step).toBe(over[0].step);
    expect(sched.firstTargetExceeded?.psi).toBeCloseTo(over[0].targetExceeded!.psi, 9);
    expect(sched.firstTargetExceeded?.gpm).toBe(over[0].flow);
  });

  it("is null when the target is never exceeded", () => {
    // A larger initial differential (lower SafeVision ECD) leaves room for the whole pill.
    const i: WellInputs = { ...PLAIN, safevisionNoSlug: 15.5 };
    const sched = buildSchedule(i, calculate(i), "noSlug");
    expect(sched.targetExceeded).toBeNull();
    expect(sched.firstTargetExceeded).toBeNull();
    expect(sched.rows.every((row) => row.targetExceeded === null)).toBe(true);
  });
});

describe("belowChokeFloor: required SBP in [0, floor)", () => {
  it("flags a row when required SBP is below the control floor but not below 0", () => {
    const r = calculate(PLAIN);
    const sched = buildSchedule(PLAIN, r, "noSlug");
    const below = sched.rows.filter((row) => row.belowChokeFloor);
    const over = sched.rows.filter((row) => row.targetExceeded);
    expect(below.length).toBeGreaterThan(0);
    for (const row of below) {
      expect(row.dynamicSbpRequired).toBeGreaterThanOrEqual(0);
      expect(row.dynamicSbpRequired).toBeLessThan(row.belowChokeFloor!.floorPsi);
      expect(row.belowChokeFloor?.gpm).toBe(row.flow);
      expect(row.belowChokeFloor?.floorPsi).toBe(CHOKE_CONTROL_FLOOR_PSI);
      expect(row.targetExceeded).toBeNull();
    }
    for (const row of over) expect(row.belowChokeFloor).toBeNull();
    const lowest = Math.min(...below.map((row) => row.belowChokeFloor!.requiredPsi));
    expect(sched.belowChokeFloor?.requiredPsi).toBe(lowest);
    expect(sched.firstBelowChokeFloor?.step).toBe(below[0].step);
    expect(sched.firstBelowChokeFloor?.requiredPsi).toBe(below[0].belowChokeFloor!.requiredPsi);
    expect(sched.firstBelowChokeFloor?.gpm).toBe(below[0].flow);
  });
});

describe("production flow ladder uses each step's actual height", () => {
  it("Case A tapered: after the hanger the cut is gentler than the old liner-rate factor", () => {
    // Ladder cuts are chosen from pass-1 hidden SBP (required at the initial 300 gpm).
    // Required now uses this row's static, so hidden hits the 50 psi floor at the 90 bbl
    // row (step 4). The cut therefore starts at step 5. (5f02016 used the previous
    // row's volume, which delayed the floor by one step and gave 300×5 then 280/230/190.)
    const r = calculate(TAPERED);
    const flows = buildSchedule(TAPERED, r, "noSlug").rows.map((row) => row.flow);
    expect(flows).toEqual([300, 300, 300, 300, 250, 240, 200, 160]);
  });
});

describe("first vs worst over-target (Case A tapered)", () => {
  it("keeps targetExceeded as the worst row and firstTargetExceeded as the first step over", () => {
    const r = calculate(TAPERED);
    const sched = buildSchedule(TAPERED, r, "noSlug");
    // First overshoot is the 90 bbl / 268 psi static row: step 4, ~36 psi at 300 gpm.
    // Worst is the last row (static 0 at the ladder flow of 160 gpm): overshoot = APL(160) ≈ 98 psi.
    expect(sched.firstTargetExceeded?.step).toBe(4);
    expect(sched.firstTargetExceeded?.psi).toBeCloseTo(36, 0);
    expect(sched.firstTargetExceeded?.gpm).toBe(300);
    expect(sched.rows[3].volume).toBeCloseTo(263, 2); // 173 string + 90 annulus
    expect(Math.round(sched.rows[3].staticSbp)).toBe(268);
    expect(sched.targetExceeded?.step).toBe(8);
    expect(sched.targetExceeded?.psi).toBeCloseTo(sched.rows[7].aplPsi, 9);
    expect(sched.targetExceeded?.gpm).toBe(160);
    expect(Math.round(sched.rows[7].staticSbp)).toBe(0);
  });
});
