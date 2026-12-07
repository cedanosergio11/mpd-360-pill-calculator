import { describe, expect, it } from "vitest";
import { APL_FLOW_EXPONENT, MIN_FLOW_UNSET_WARNING, PILL_IN_PLACE_NOTE, aplAtFlow } from "./apl-flow";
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
    // Steps 1–3 stay at 300 gpm with required above the floor. Step 4 (90 bbl / 268 psi)
    // is solved down so required holds the 50 psi floor; it is not an overshoot.
    expect(sched.rows[2].flow).toBe(300);
    expect(sched.rows[2].dynamicSbpRequired).toBeGreaterThan(50);
    const row4 = sched.rows[3];
    expect(row4.volume).toBeCloseTo(263, 2);
    expect(Math.round(row4.staticSbp)).toBe(268);
    expect(row4.flow).toBeCloseTo(250, 0);
    expect(row4.dynamicSbpRequired).toBeCloseTo(50, 6);
    expect(row4.targetExceeded).toBeNull();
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
    // With the solved ladder, rows that can meet the floor sit at 50 psi. A below-floor
    // row appears when the solved rate is below the user minimum (Case A step 7 at 80 gpm).
    const i: WellInputs = { ...TAPERED, minFlowGpm: 80 };
    const r = calculate(i);
    const sched = buildSchedule(i, r, "noSlug");
    const over = sched.rows.filter((row) => row.targetExceeded);
    expect(over.length).toBeGreaterThan(0);
    for (const row of over) {
      expect(row.dynamicSbpRequired).toBeLessThan(0);
      expect(row.targetExceeded?.psi).toBeCloseTo(-row.dynamicSbpRequired, 9);
      expect(row.targetExceeded?.gpm).toBe(row.flow);
      if (row.pillInPlace) expect(row.sbp).toBe(0);
      else expect(row.sbp).toBe("Open Choke");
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
    // With the solved ladder, rows that can meet the floor sit at 50 psi. A below-floor
    // row appears when the solved rate is below the user minimum (Case A step 7 at 80 gpm).
    const i: WellInputs = { ...TAPERED, minFlowGpm: 80 };
    const r = calculate(i);
    const sched = buildSchedule(i, r, "noSlug");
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
    // Each row is solved from its own static: q = 300 × ((static − 50) / APL0)^(1/1.8),
    // capped at 300. The last row (static 0) cannot meet the floor; with the default
    // min flow of 0 it keeps the previous row's rate.
    const r = calculate(TAPERED);
    const sched = buildSchedule(TAPERED, r, "noSlug");
    const flows = sched.rows.map((row) => row.flow);
    expect(flows[0]).toBe(300);
    expect(flows[1]).toBe(300);
    expect(flows[2]).toBe(300);
    expect(flows[3]).toBeCloseTo(250, 0);
    expect(flows[4]).toBeCloseTo(236, 0);
    expect(flows[5]).toBeCloseTo(169.5, 0);
    expect(flows[6]).toBeCloseTo(67, 0);
    expect(flows[7]).toBeCloseTo(flows[6], 9);
    expect(sched.rows[7].pillInPlace).toBe(true);
    expect(sched.rows.slice(0, 7).every((row) => !row.pillInPlace)).toBe(true);
    expect(sched.rows.every((row) => !row.heldAtMinFlow)).toBe(true);
  });
});

describe("first vs worst over-target (Case A tapered)", () => {
  it("keeps targetExceeded as the worst row and firstTargetExceeded as the first step over", () => {
    const r = calculate(TAPERED);
    const sched = buildSchedule(TAPERED, r, "noSlug");
    // Rows that can meet the floor are solved to required = 50, so they are not over.
    // The only overshoot is the pill-in-place row (static 0): overshoot = APL at the
    // last controllable flow. It stays in targetExceeded so the UI can word it via pillInPlace.
    expect(sched.rows[3].volume).toBeCloseTo(263, 2); // 173 string + 90 annulus
    expect(Math.round(sched.rows[3].staticSbp)).toBe(268);
    expect(sched.rows[3].targetExceeded).toBeNull();
    expect(sched.firstTargetExceeded?.step).toBe(8);
    expect(sched.targetExceeded?.step).toBe(8);
    expect(sched.targetExceeded?.psi).toBeCloseTo(sched.rows[7].aplPsi, 9);
    expect(sched.targetExceeded?.gpm).toBeCloseTo(sched.rows[6].flow, 9);
    expect(sched.rows[7].pillInPlace).toBe(true);
    expect(sched.rows[7].note).toBe(PILL_IN_PLACE_NOTE);
    expect(sched.rows[7].pumpsOffAnchorEmwPpg).toBeCloseTo(16.5, 9);
    expect(sched.rows[7].pumpsOffNote).toBe("Pumps off: SBP 0, anchor 16.50 static");
    expect(sched.rows.slice(0, 7).every((row) => row.pumpsOffNote === null && row.pumpsOffAnchorEmwPpg === null)).toBe(true);
    expect(Math.round(sched.rows[7].staticSbp)).toBe(0);
  });
});

describe("solved ladder, pill-in-place, resolution, and min flow (Case A tapered)", () => {
  const r = calculate(TAPERED);
  const sched = buildSchedule(TAPERED, r, "noSlug");

  it("returns 172 psi in the liner and about 88 psi above the hanger for a 30 bbl step", () => {
    // Annulus 0 and 30 bbl: top still in the liner. 60 bbl is already past the hanger (~53.5 bbl).
    expect(sched.rows[0].resolutionPsi).toBeCloseTo(172, 0);
    expect(sched.rows[1].resolutionPsi).toBeCloseTo(172, 0);
    expect(sched.rows[0].resolutionFt).toBeCloseTo(1143, 0);
    expect(sched.rows[2].resolutionPsi).toBeCloseTo(88, 0);
    expect(sched.rows[7].resolutionPsi).toBeCloseTo(88, 0);
    // Engine-level fields stay the first-row (start-of-column) value.
    expect(r.resolutionPressureGain).toBeCloseTo(sched.rows[0].resolutionPsi, 9);
    expect(r.resolutionHeightGain).toBeCloseTo(sched.rows[0].resolutionFt, 9);
  });

  it("reports anchor EMW and FIT margin on every row; only the last row is over", () => {
    for (const row of sched.rows) {
      expect(row.anchorEmwPpg).toBeGreaterThan(16);
      expect(row.fitMarginPpg).not.toBeNull();
    }
    // Rows holding the floor sit at the target.
    for (const row of sched.rows.filter((x) => !x.pillInPlace)) {
      if (row.dynamicSbpRequired >= 0) {
        expect(row.anchorEmwPpg).toBeCloseTo(16.5, 6);
        expect(row.fitMarginPpg).toBeCloseTo(17.5 - 16.5, 6);
      }
    }
    const last = sched.rows[7];
    const overshoot = last.aplPsi; // static 0
    expect(last.anchorEmwPpg).toBeCloseTo(16.5 + overshoot / (0.052 * 14595), 9);
    expect(last.fitMarginPpg).toBeCloseTo(17.5 - last.anchorEmwPpg, 9);
    expect(last.fitMarginPpg).toBeGreaterThan(0.2);
  });

  it("is null for FIT margin when FIT is blank", () => {
    const i = { ...TAPERED, fit: "" as const };
    const s = buildSchedule(i, calculate(i), "noSlug");
    expect(s.rows.every((row) => row.fitMarginPpg === null)).toBe(true);
  });

  it("treats blank minFlowGpm as unset: minFlowSet is false and an amber warning is raised, but the ladder still runs", () => {
    expect(r.minFlowSet).toBe(false);
    const warnings = collectWarnings(TAPERED, r);
    expect(warnings.some((w) => w.level === "warn" && w.text === MIN_FLOW_UNSET_WARNING)).toBe(true);
    expect(MIN_FLOW_UNSET_WARNING).toBe("Minimum flow not set, ladder unclamped");
    // Ladder is unclamped: step 7 keeps the solved ~67 gpm.
    expect(sched.rows[6].heldAtMinFlow).toBe(false);
    expect(sched.rows[6].flow).toBeCloseTo(67, 0);
  });

  it("treats an entered 0 the same as blank: minFlowSet is false, ladder unclamped, same amber warning", () => {
    const i = { ...TAPERED, minFlowGpm: 0 };
    const res = calculate(i);
    const s = buildSchedule(i, res, "noSlug");
    expect(res.minFlowSet).toBe(false);
    const warnings = collectWarnings(i, res);
    expect(warnings.some((w) => w.level === "warn" && w.text === MIN_FLOW_UNSET_WARNING)).toBe(true);
    expect(warnings.some((w) => w.level === "error" && /minimum flow/i.test(w.text))).toBe(false);
    expect(s.rows[6].heldAtMinFlow).toBe(false);
    expect(s.rows[6].flow).toBeCloseTo(67, 0);
  });

  it("keeps a negative minFlowGpm as a validation error", () => {
    const i = { ...TAPERED, minFlowGpm: -10 };
    const res = calculate(i);
    expect(res.minFlowSet).toBe(false);
    const warnings = collectWarnings(i, res);
    expect(warnings.some((w) => w.level === "error" && w.text === "Minimum flow must be 0 or greater.")).toBe(true);
  });

  it("sets minFlowSet and drops the unset warning when minFlowGpm is entered", () => {
    const i = { ...TAPERED, minFlowGpm: 80 };
    const res = calculate(i);
    expect(res.minFlowSet).toBe(true);
    const warnings = collectWarnings(i, res);
    expect(warnings.some((w) => w.text === MIN_FLOW_UNSET_WARNING)).toBe(false);
  });

  it("clamps to minFlowGpm, flags heldAtMinFlow, and marks the row over when required goes negative", () => {
    const i = { ...TAPERED, minFlowGpm: 80 };
    const s = buildSchedule(i, calculate(i), "noSlug");
    const step7 = s.rows[6];
    const last = s.rows[7];
    expect(step7.heldAtMinFlow).toBe(true);
    expect(step7.flow).toBe(80);
    // At 80 gpm, required is still positive (~42 psi) — below the 50 psi floor, not over target.
    expect(step7.dynamicSbpRequired).toBeGreaterThan(0);
    expect(step7.dynamicSbpRequired).toBeLessThan(50);
    expect(step7.belowChokeFloor).not.toBeNull();
    expect(step7.targetExceeded).toBeNull();
    expect(last.heldAtMinFlow).toBe(true);
    expect(last.flow).toBe(80);
    expect(last.pillInPlace).toBe(true);
    expect(last.dynamicSbpRequired).toBeLessThan(0);
    expect(last.targetExceeded).not.toBeNull();
    expect(s.firstTargetExceeded?.step).toBe(last.step);
    expect(s.targetExceeded?.step).toBe(last.step);
    expect(s.firstBelowChokeFloor?.step).toBe(step7.step);
  });

  it("pins the Case A pill-in-place row: lowest allowed flow when a minimum is set, last floor-holding flow when unset", () => {
    const pill = (min: number | "") => {
      const i: WellInputs = { ...TAPERED, minFlowGpm: min };
      const last = buildSchedule(i, calculate(i), "noSlug").rows[7];
      return last;
    };
    const blank = pill("");
    const zero = pill(0);
    const at50 = pill(50);

    // Blank: last floor-holding flow (~66.60 gpm), EMW rounds to 16.53.
    expect(blank.pillInPlace).toBe(true);
    expect(blank.flow).toBeCloseTo(66.60107031988306, 9);
    expect(Number(blank.flow.toFixed(2))).toBe(66.6);
    expect(blank.anchorEmwPpg).toBeCloseTo(16.526638386037053, 9);
    expect(Number(blank.anchorEmwPpg.toFixed(2))).toBe(16.53);
    expect(blank.heldAtMinFlow).toBe(false);

    // Entered 0 is the same as blank.
    expect(zero.flow).toBe(blank.flow);
    expect(zero.anchorEmwPpg).toBe(blank.anchorEmwPpg);
    expect(zero.heldAtMinFlow).toBe(false);
    expect(Number(zero.anchorEmwPpg.toFixed(2))).toBe(16.53);

    // A 50 gpm minimum runs the pill row at 50 gpm (lowest allowed), EMW rounds to 16.52.
    expect(at50.flow).toBe(50);
    expect(at50.heldAtMinFlow).toBe(true);
    expect(at50.anchorEmwPpg).toBeCloseTo(16.515899656456725, 9);
    expect(Number(at50.anchorEmwPpg.toFixed(2))).toBe(16.52);
  });

  it("pins the Case A pill-in-place row at an 80 gpm minimum and leaves earlier solved flows unchanged", () => {
    const blank = buildSchedule(TAPERED, calculate(TAPERED), "noSlug").rows;
    const i: WellInputs = { ...TAPERED, minFlowGpm: 80 };
    const rows = buildSchedule(i, calculate(i), "noSlug").rows;
    const last = rows[7];

    expect(last.pillInPlace).toBe(true);
    expect(last.flow).toBe(80);
    expect(last.heldAtMinFlow).toBe(true);
    expect(last.aplPsi).toBeCloseTo(28.11973038962076, 9);
    expect(last.dynamicSbpRequired).toBeCloseTo(-28.11973038962076, 9);
    expect(last.anchorEmwPpg).toBeCloseTo(16.537051322093472, 9);
    expect(last.fitMarginPpg).toBeCloseTo(0.9629486779065282, 9);
    expect(Number(last.anchorEmwPpg.toFixed(2))).toBe(16.54);

    // Steps 1–6 already sit above 80 gpm unclamped, so the minimum must not change them.
    for (let step = 0; step < 6; step += 1) {
      expect(rows[step].flow).toBe(blank[step].flow);
      expect(rows[step].heldAtMinFlow).toBe(false);
      expect(rows[step].dynamicSbpRequired).toBe(blank[step].dynamicSbpRequired);
      expect(rows[step].anchorEmwPpg).toBe(blank[step].anchorEmwPpg);
    }
    // Step 7 is raised from the solved ~66.60 to 80 and goes below the choke floor, not over target.
    expect(rows[6].flow).toBe(80);
    expect(rows[6].heldAtMinFlow).toBe(true);
    expect(rows[6].dynamicSbpRequired).toBeGreaterThan(0);
    expect(rows[6].dynamicSbpRequired).toBeLessThan(50);
    expect(rows[6].belowChokeFloor).not.toBeNull();
    expect(rows[6].targetExceeded).toBeNull();
  });
});
