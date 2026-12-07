import {
  isNum,
  round,
  roundUp,
  safeDiv,
} from "@/lib/utils";
import type { CalcResults, CementResults, TaperedResults, WarningItem, WellInputs } from "./types";
import {
  calcCapacitiesAndRoom,
  calcCement,
  calcTripAndStatic,
  n,
} from "./engine";
import { calcEqualizeExtraPpg, calcNoDpPill, calcSlugAt200FtMin } from "./engine-nodp";
import { APL_FLOW_EXPONENT, minFlowIsSet } from "./apl-flow";
import { pillColumnFromInputs, pillHeightOfVolume, taperedGeometryError, taperedGeometryFromInputs } from "./tapered-column";
import { DEPTH_BEYOND_TD, depthBeyondFields, depthBlockMessage } from "./depth";

function nanRecord<T extends object>(keys: (keyof T)[]): T {
  const out = {} as T;
  for (const key of keys) out[key] = Number.NaN as T[keyof T];
  return out;
}

function blockedResults(inputs: WellInputs): CalcResults | null {
  const fields = depthBeyondFields(inputs);
  if (!fields.length) return null;
  const code = DEPTH_BEYOND_TD;
  const cement = nanRecord<CementResults>([
    "staticPressure",
    "annularCapacity",
    "openHoleCapacity",
    "casingStringCapacity",
    "openHoleToBoc",
    "bocToShoe",
    "requiredPillHeight",
    "requiredCementPillVol",
    "totalCasingStringVol",
    "chaseToTd",
    "chaseExitCasing",
    "chaseBocToShoe",
    "chaseBocShoePlusPill",
    "totalChase",
    "topOfPill",
  ]);
  const tapered = nanRecord<TaperedResults>([
    "lengthDp2",
    "openHoleLength",
    "linerLength",
    "totalPillVol",
    "pillNeededAnnulus",
    "dpVolume",
    "mudInAnnulusAfterPumping",
    "additionalChase",
    "mudInDp",
  ]);
  return {
    masp: Number.NaN,
    assumptions: { aplFlowExponent: APL_FLOW_EXPONENT },
    minFlowSet: minFlowIsSet(n(inputs, "minFlowGpm")),
    initialApl: Number.NaN,
    initialAplAnchor: Number.NaN,
    drillStringCap: Number.NaN,
    drillStringVolAtSpot: Number.NaN,
    casingCap: Number.NaN,
    casingVolAtSpot: Number.NaN,
    annularCap: Number.NaN,
    annularBelowShoe: Number.NaN,
    annularAtSpot: Number.NaN,
    openHoleCap: Number.NaN,
    heightPillNoDp: Number.NaN,
    totalPillVol: Number.NaN,
    drillStringOpenHole: Number.NaN,
    volumeBelowShoe: Number.NaN,
    requiredVolAnnulus: Number.NaN,
    correctedPillVol: Number.NaN,
    calculatedChase: Number.NaN,
    correctedChase: Number.NaN,
    finalKwm: Number.NaN,
    spottedKmwVol: Number.NaN,
    kmwRoomWithPipe: Number.NaN,
    minHeightPillWithDp: Number.NaN,
    minHeightWithDp: Number.NaN,
    balancedAdditionalPsi: Number.NaN,
    balancedWithDp: {
      label: "Balanced after U-tube (string open)",
      heightFt: Number.NaN,
      topMdFt: Number.NaN,
      reachesSurface: false,
      anchorEsdPpg: Number.NaN,
      vsTargetPpg: Number.NaN,
      belowTarget: false,
      nearFit: null,
      dumpBbl: Number.NaN,
      remainingKmwInDp: Number.NaN,
    },
    addPpgCsg: Number.NaN,
    addPpgTarget: Number.NaN,
    balancedEsdCasing: Number.NaN,
    esdCasingNoDp: Number.NaN,
    anchorPointEsd: Number.NaN,
    equalizeDumpBbl: Number.NaN,
    remainingKmwInDp: Number.NaN,
    airCapTopMd: Number.NaN,
    resolutionHeightGain: Number.NaN,
    resolutionPressureGain: Number.NaN,
    pressureDifferential: Number.NaN,
    pressureDifferentialSlug: Number.NaN,
    staticStrippingPressure: Number.NaN,
    maxDynamicSbp: Number.NaN,
    maxSwabPressure: Number.NaN,
    selectedTripTable: "other",
    tripPressures: [],
    slugPressure: Number.NaN,
    slugPillVol: Number.NaN,
    strokesToPumpSlug: Number.NaN,
    pillVolAtSpot: Number.NaN,
    slugFits: false,
    slugFallOut: Number.NaN,
    slugFallHeight: Number.NaN,
    chaseWithSlug: Number.NaN,
    slugPpgEquivalent: Number.NaN,
    slugPsiEquivalent: Number.NaN,
    slugApl: Number.NaN,
    correctedSlugPill: Number.NaN,
    totalPillVolAtSpotNoSlug: Number.NaN,
    totalPillVolAtSpotWithSlug: Number.NaN,
    topOfPillWithDp: Number.NaN,
    topOfPillNoDp: Number.NaN,
    drillStringPillHeight: Number.NaN,
    topOfPillInsideDp: Number.NaN,
    kwmPlusChase: Number.NaN,
    deltaSpotBackfill: Number.NaN,
    bblBackfill: Number.NaN,
    safevisionSlug: Number.NaN,
    cement,
    tapered,
    procedurePossible: false,
    errorReason: depthBlockMessage(fields),
    depthBlock: { code, fields },
  };
}

export function calculate(inputs: WellInputs): CalcResults {
  const blocked = blockedResults(inputs);
  if (blocked) return blocked;
  const pressures = calcTripAndStatic(inputs);
  const caps = calcCapacitiesAndRoom(inputs);
  const pill = calcNoDpPill(inputs, caps, pressures);
  const eqx = calcEqualizeExtraPpg(inputs, caps, pill, pressures);
  const {
    desiredEmw,
    desiredResolution,
    currentMw,
    safevisionNoSlug,
    anchorTvd,
  } = pressures;
  // First-row / start-of-column value: one desired-resolution increment at the first-segment
  // capacity (liner at the spot for Case A). Per-row rates live on ScheduleRow.resolutionPsi /
  // resolutionFt at the current pill top.
  const column = pillColumnFromInputs(inputs);
  const resolutionHeightGain = column
    ? pillHeightOfVolume(column, desiredResolution, "annulus")
    : safeDiv(desiredResolution, caps.annularCap);
  const resolutionPressureGain = (pressures.kmw - currentMw) * resolutionHeightGain * 0.052;
  const pressureDifferential = (desiredEmw - safevisionNoSlug) * 0.052 * anchorTvd;

  const slug = calcSlugAt200FtMin(caps, pill, pressures);

  const pillHeightPosition =
    eqx.minHeightWithDp < caps.spotMd && caps.spotMd > pill.heightPillNoDp
      ? eqx.minHeightWithDp - caps.spotMd
      : 0;
  const correctedTotalPillAtSpot = pill.totalPillVol - round(pillHeightPosition * caps.annularCap, 0);
  const totalPillVolAtSpotNoSlug =
    caps.spotMd > eqx.minHeightWithDp ? pill.totalPillVol : correctedTotalPillAtSpot;
  const totalPillVolAtSpotWithSlug =
    slug.pillVolAtSpot < caps.annularAtSpot ? pill.totalPillVol : correctedTotalPillAtSpot;

  const topOfPillWithDp: number | "Surface" =
    isNum(caps.spotMd) && isNum(eqx.minHeightWithDp)
      ? caps.spotMd > eqx.minHeightWithDp
        ? caps.spotMd - eqx.minHeightWithDp
        : "Surface"
      : Number.NaN;
  const topOfPillNoDp = caps.spotMd - pill.heightPillNoDp;
  const drillStringPillHeight = safeDiv(pill.finalKwm, caps.drillStringCap);
  const topOfPillInsideDp =
    isNum(caps.spotMd) && isNum(drillStringPillHeight)
      ? Math.max(0, caps.spotMd - drillStringPillHeight)
      : Number.NaN;
  const kwmPlusChase = roundUp(
    pill.bblBackfill > 0
      ? pill.spottedKmwVol + (isNum(pill.correctedChase) ? pill.correctedChase : 0)
      : pill.totalPillVol + (isNum(pill.correctedChase) ? pill.correctedChase : 0),
    0,
  );

  const deltaSpotBackfill =
    eqx.minHeightWithDp < caps.spotMd && caps.spotMd > pill.heightPillNoDp
      ? eqx.minHeightWithDp - caps.spotMd
      : 0;

  const taperedError =
    inputs.taperedOn === true ? taperedGeometryError(taperedGeometryFromInputs(inputs)) : null;
  const procedurePossible =
    !taperedError && !(isNum(pill.heightPillNoDp) && isNum(caps.spotMd) && pill.heightPillNoDp > caps.spotMd);
  const errorReason = taperedError
    ? taperedError
    : !procedurePossible
    ? "ERROR — PROCEDURE NOT POSSIBLE. Pill height without drill pipe exceeds spot depth. Increase spot depth or change parameters."
    : null;

  const correctedSlugPill =
    slug.pillVolAtSpot < caps.annularAtSpot ? slug.pillVolAtSpot : slug.pillVolAtSpot - pill.bblBackfill;

  return {
    masp: pressures.masp,
    assumptions: { aplFlowExponent: APL_FLOW_EXPONENT },
    minFlowSet: minFlowIsSet(n(inputs, "minFlowGpm")),
    initialApl: pressures.initialApl,
    initialAplAnchor: pressures.initialAplAnchor,
    drillStringCap: caps.drillStringCap,
    drillStringVolAtSpot: caps.drillStringVolAtSpot,
    casingCap: caps.casingCap,
    casingVolAtSpot: caps.casingVolAtSpot,
    annularCap: caps.annularCap,
    annularBelowShoe: caps.annularBelowShoe,
    annularAtSpot: caps.annularAtSpot,
    openHoleCap: caps.openHoleCap,
    heightPillNoDp: pill.heightPillNoDp,
    totalPillVol: pill.totalPillVol,
    drillStringOpenHole: caps.drillStringOpenHole,
    volumeBelowShoe: caps.volumeBelowShoe,
    requiredVolAnnulus: pill.requiredVolAnnulus,
    correctedPillVol: pill.pumpedAnnulus,
    calculatedChase: pill.calculatedChase,
    correctedChase: pill.correctedChase,
    finalKwm: pill.finalKwm,
    spottedKmwVol: pill.spottedKmwVol,
    kmwRoomWithPipe: caps.kmwRoomWithPipe,
    minHeightPillWithDp: pill.minHeightPillWithDp,
    minHeightWithDp: eqx.minHeightWithDp,
    balancedAdditionalPsi: eqx.balancedAdditionalPsi,
    balancedWithDp: eqx.balanced,
    addPpgCsg: eqx.addPpgCsg,
    addPpgTarget: eqx.addPpgTarget,
    balancedEsdCasing: eqx.balancedEsdCasing,
    esdCasingNoDp: eqx.esdCasingNoDp,
    anchorPointEsd: eqx.anchorPointEsd,
    equalizeDumpBbl: eqx.dumpBbl,
    remainingKmwInDp: eqx.remainingPipeKmw,
    airCapTopMd: eqx.airCapMd,
    resolutionHeightGain,
    resolutionPressureGain,
    pressureDifferential,
    pressureDifferentialSlug: slug.pressureDifferentialSlug,
    staticStrippingPressure: pressures.staticStrippingPressure,
    maxDynamicSbp: pressures.maxDynamicSbp,
    maxSwabPressure: pressures.maxSwabPressure,
    selectedTripTable: pressures.selectedTripTable,
    tripPressures: pressures.tripPressures,
    slugPressure: slug.slugPressure,
    slugPillVol: slug.slugPillVol,
    strokesToPumpSlug: slug.strokesToPumpSlug,
    pillVolAtSpot: slug.pillVolAtSpot,
    slugFits: slug.slugFits,
    slugFallOut: slug.slugFallOut,
    slugFallHeight: slug.slugFallHeight,
    chaseWithSlug: slug.chaseWithSlug,
    slugPpgEquivalent: slug.slugPpgEquivalent,
    slugPsiEquivalent: slug.slugPsiEquivalent,
    slugApl: slug.slugApl,
    correctedSlugPill,
    totalPillVolAtSpotNoSlug,
    totalPillVolAtSpotWithSlug,
    topOfPillWithDp,
    topOfPillNoDp,
    drillStringPillHeight,
    topOfPillInsideDp,
    kwmPlusChase,
    deltaSpotBackfill,
    bblBackfill: pill.bblBackfill,
    safevisionSlug: slug.safevisionSlug,
    cement: calcCement(inputs),
    tapered: pill.tapered,
    procedurePossible,
    errorReason,
    depthBlock: null,
  };
}

export function collectWarnings(inputs: WellInputs, results: CalcResults): WarningItem[] {
  if (results.depthBlock) {
    return [
      {
        level: "error",
        text: results.errorReason ?? "A depth is past TD or the pill or anchor is past the bit.",
      },
    ];
  }
  const warnings: WarningItem[] = [];
  const required: [keyof WellInputs, string][] = [
    ["anchorTvd", "Anchor point TVD"],
    ["casingTvd", "Casing depth TVD"],
    ["spotMd", "Spot depth MD"],
    ["openHoleDia", "Open hole diameter"],
    ["desiredEmw", "Desired EMW"],
    ["currentMw", "Current MW"],
    ["kmw", "KMW"],
    ["idDp", "ID drill pipe"],
    ["odDp", "OD drill pipe"],
    ["idCasing", "ID casing"],
    ["pumpDisp", "Pump displacement"],
    ["desiredResolution", "Desired resolution"],
    ["initialFlowRate", "Initial flow rate"],
    ["safevisionNoSlug", "SafeVision AP ECD (no slug)"],
  ];
  if (inputs.pillMode === "withSlug") {
    required.push(["overbalanceSlug", "Overbalance pressure for slug"]);
  }
  const missing = required.filter(([key]) => !isNum(n(inputs, key))).map(([, l]) => l);
  if (missing.length) {
    warnings.push({ level: "error", text: `Missing required values: ${missing.join(", ")}.` });
  }
  if (isNum(n(inputs, "kmw")) && isNum(n(inputs, "currentMw")) && n(inputs, "kmw") <= n(inputs, "currentMw")) {
    warnings.push({ level: "error", text: "KMW must be greater than current MW." });
  }
  if (!results.procedurePossible && results.errorReason) {
    warnings.push({ level: "error", text: results.errorReason });
  }
  if (isNum(results.pressureDifferential) && isNum(results.masp) && results.pressureDifferential > results.masp) {
    warnings.push({ level: "error", text: "Initial pressure differential exceeds MASP." });
  }
  if (isNum(n(inputs, "desiredEmw")) && isNum(n(inputs, "fit")) && n(inputs, "desiredEmw") > n(inputs, "fit")) {
    warnings.push({
      level: "warn",
      text: `Desired EMW (${n(inputs, "desiredEmw")} ppge) is above FIT (${n(inputs, "fit")} ppge).`,
    });
  }
  if (isNum(results.maxDynamicSbp) && isNum(results.masp) && results.maxDynamicSbp > results.masp) {
    warnings.push({
      level: "warn",
      text: `Max dynamic SBP (${round(results.maxDynamicSbp, 0)} psi) is above MASP (${round(results.masp, 0)} psi).`,
    });
  }
  if (
    inputs.pillMode === "withSlug" &&
    isNum(results.slugPillVol) &&
    isNum(results.totalPillVol) &&
    results.slugPillVol >= results.totalPillVol
  ) {
    warnings.push({
      level: "error",
      text: "Slug volume is greater than or equal to total pill volume. Reduce overbalance or increase EMW window.",
    });
  }
  if (inputs.pillMode === "withSlug" && results.slugFits === false && isNum(results.slugFallOut)) {
    warnings.push({
      level: "warn",
      text: `Slug exceeds drill-string volume at spot depth; ${round(results.slugFallOut, 1)} bbl of fallout compensation is applied.`,
    });
  }
  if (isNum(results.bblBackfill) && results.bblBackfill > 0) {
    warnings.push({
      level: "warn",
      text: `Only ${round(results.spottedKmwVol, 0)} bbl of KMW fits with pipe in the hole; ${round(results.totalPillVol, 0)} bbl is needed for the anchor EMW. Backfill ${round(results.bblBackfill, 0)} bbl of KMW while tripping out.`,
    });
  }
  if (results.selectedTripTable === "other") {
    warnings.push({
      level: "info",
      text: "Open-hole size is not 6.75 / 7.875 / 8.5 in. Using the custom swab table — verify values in SafeVision.",
    });
  }
  if (isNum(n(inputs, "initialFlowRate")) && isNum(n(inputs, "maxFlowRate")) && n(inputs, "initialFlowRate") > n(inputs, "maxFlowRate")) {
    warnings.push({
      level: "warn",
      text: "Initial flow rate exceeds the stated max flow rate.",
    });
  }
  if (isNum(n(inputs, "minFlowGpm")) && n(inputs, "minFlowGpm") < 0) {
    warnings.push({ level: "error", text: "Minimum flow must be 0 or greater." });
  } else if (!minFlowIsSet(n(inputs, "minFlowGpm"))) {
    warnings.push({ level: "warn", text: "Minimum flow not set, ladder unclamped" });
  }
  if (isNum(n(inputs, "minFlowGpm")) && isNum(n(inputs, "initialFlowRate")) && n(inputs, "minFlowGpm") > n(inputs, "initialFlowRate")) {
    warnings.push({
      level: "error",
      text: "Minimum flow exceeds the initial flow rate.",
    });
  }
  if (isNum(n(inputs, "minFlowGpm")) && isNum(n(inputs, "maxFlowRate")) && n(inputs, "minFlowGpm") > n(inputs, "maxFlowRate")) {
    warnings.push({
      level: "warn",
      text: "Minimum flow exceeds the stated max flow rate.",
    });
  }
  if (isNum(n(inputs, "fit")) && isNum(n(inputs, "desiredEmw")) && n(inputs, "fit") - n(inputs, "desiredEmw") < 0.6) {
    warnings.push({
      level: "warn",
      text: "FIT − target EMW window is under 0.6 ppge. Steel-displacement automations are not valid — model surge in SafeVision.",
    });
  }
  if (inputs.taperedOn) {
    warnings.push({
      level: "info",
      text: "Tapered casing/string trigger is ON. The pill is stacked up from the spot depth: liner only between spot and hanger, larger casing above.",
    });
  }
  if (results.balancedWithDp.reachesSurface) {
    warnings.push({
      level: "error",
      text: "The balanced pill (string open) reaches surface. Confirm the pill volume and the plan before issuing.",
    });
  }
  if (!warnings.some((w) => w.level === "error")) {
    warnings.unshift({
      level: "ok",
      text: "Primary calculations are complete. Trust the sheet — then verify the spotting schedule in SafeVision.",
    });
  }
  return warnings;
}

export function atSurface(results: CalcResults): boolean {
  return results.topOfPillWithDp === "Surface";
}

/** Balanced shoe ESD with DP. Always the computed value, including when the pill reaches surface. */
export function esdCasingWithDp(results: CalcResults): number {
  return results.balancedEsdCasing;
}

/** Balanced annular height with DP. Always the computed value, including when the pill reaches surface. */
export function pillHeightWithDp(results: CalcResults): number {
  return results.minHeightWithDp;
}
