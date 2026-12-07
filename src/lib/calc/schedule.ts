import { asNum, isNum, nonNegative, safeDiv } from "@/lib/utils";
import {
  APL_FLOW_EXPONENT,
  PILL_IN_PLACE_NOTE,
  anchorEmwAtOvershoot,
  pumpsOffNote,
  staticAnchorEmwPpg,
  aplAtFlow,
  applyMinFlow,
  flowToHoldFloor,
  overshootPsi,
  requiredDynamicSbp,
} from "./apl-flow";
import {
  annulusPillVolumeAt,
  pillColumnFromInputs,
  pillHeightOfVolume,
  resolutionAtPillTop,
  staticSbpAtAnnulusPill,
} from "./tapered-column";
import type { CalcResults, PillMode, ScheduleResult, ScheduleRow, WellInputs } from "./types";

/**
 * Excel lock: the choke stays at a displayed 50 psi until a later row opens it.
 * There is no input or config for this floor; this named constant is the only source.
 */
export const CHOKE_CONTROL_FLOOR_PSI = 50;

export function buildSchedule(inputs: WellInputs, results: CalcResults, mode?: PillMode): ScheduleResult {
  const activeMode: PillMode = mode ?? inputs.pillMode;
  if (results.depthBlock) {
    return {
      rows: [],
      targetExceeded: null,
      firstTargetExceeded: null,
      belowChokeFloor: null,
      firstBelowChokeFloor: null,
      mode: activeMode,
      heavyVolume: Number.NaN,
      finalVolume: Number.NaN,
      finalStrokes: Number.NaN,
    };
  }
  const withSlug = activeMode === "withSlug";
  const floorPsi = CHOKE_CONTROL_FLOOR_PSI;
  const resolution = asNum(inputs.desiredResolution);
  const initialFlow = asNum(inputs.initialFlowRate);
  const pumpDisp = asNum(inputs.pumpDisp);
  const currentMw = asNum(inputs.currentMw);
  const kmw = asNum(inputs.kmw);
  const odDp = asNum(inputs.odDp);
  const section = inputs.sectionType;
  const desiredEmw = asNum(inputs.desiredEmw);
  const anchorTvd = asNum(inputs.anchorTvd);
  const fit = asNum(inputs.fit);
  const minFlowRaw = asNum(inputs.minFlowGpm);
  const minFlow = isNum(minFlowRaw) && minFlowRaw > 0 ? minFlowRaw : 0;

  const spotted = isNum(results.spottedKmwVol) && results.spottedKmwVol > 0
    ? results.spottedKmwVol
    : results.totalPillVol;
  const heavyVolume = nonNegative(withSlug ? results.pillVolAtSpot : spotted);
  const fullPillAtSpot =
    !withSlug ||
    !isNum(results.minHeightWithDp) ||
    !isNum(asNum(inputs.spotMd)) ||
    asNum(inputs.spotMd) > results.minHeightWithDp;
  const normalFinal = nonNegative(withSlug ? results.chaseWithSlug : results.kwmPlusChase);
  const correctedFinal = nonNegative(results.correctedSlugPill);
  const finalVolume =
    withSlug && !fullPillAtSpot && isNum(correctedFinal) ? correctedFinal : normalFinal;

  const empty: ScheduleResult = {
    rows: [],
    targetExceeded: null,
    firstTargetExceeded: null,
    belowChokeFloor: null,
    firstBelowChokeFloor: null,
    mode: activeMode,
    heavyVolume,
    finalVolume,
    finalStrokes: Number.NaN,
  };

  const required = [
    resolution,
    initialFlow,
    pumpDisp,
    currentMw,
    kmw,
    odDp,
    results.drillStringVolAtSpot,
    results.spottedKmwVol,
    heavyVolume,
    finalVolume,
    results.staticStrippingPressure,
    results.resolutionPressureGain,
    results.pressureDifferential,
  ];
  if (withSlug) {
    required.push(results.pressureDifferentialSlug, results.slugFallOut, results.slugPsiEquivalent);
  }
  if (
    required.some((v) => !isNum(v)) ||
    resolution <= 0 ||
    pumpDisp <= 0 ||
    heavyVolume <= 0 ||
    finalVolume <= 0
  ) {
    return empty;
  }

  const noSlugInitial = Math.min(heavyVolume, nonNegative(results.drillStringVolAtSpot));
  const slugInitial =
    results.totalPillVol < results.drillStringVolAtSpot
      ? heavyVolume
      : Math.min(resolution, finalVolume);
  let volume = Math.min(withSlug ? slugInitial : noSlugInitial, finalVolume);

  // SBP follows the pill HEIGHT in the annulus. Each row converts its cumulative annulus volume
  // (volume pumped less the string volume, capped at the annulus share of the pill) to height with
  // the capacity at the pill top: liner / casing / open hole stacked from the spot, never one flat
  // psi-per-step. A short last step therefore drops only what it actually places. The slug only
  // changes the string side (string volume, start value), so the annulus logic is the same.
  const column = pillColumnFromInputs(inputs);
  const gradientPsiPerFt = (kmw - currentMw) * 0.052;
  const stringVolBbl = nonNegative(results.drillStringVolAtSpot);
  const annulusPillBbl = nonNegative(
    results.bblBackfill > 0
      ? results.correctedPillVol
      : Math.max(results.requiredVolAnnulus, isNum(results.correctedPillVol) ? results.correctedPillVol : 0),
  );
  const useVolumeSbp =
    column !== null && isNum(gradientPsiPerFt) && isNum(stringVolBbl) && isNum(annulusPillBbl);
  const placedHeightAt = (pumpedBbl: number): number =>
    useVolumeSbp && column
      ? pillHeightOfVolume(column, annulusPillVolumeAt(pumpedBbl, stringVolBbl, annulusPillBbl), "annulus")
      : Number.NaN;
  /**
   * Production flow is solved per row from that row's static SBP, not from a
   * two-pass hidden series: q = q0 × ((static − floor) / APL0)^(1/n), capped at q0.
   * Then APL, required SBP, displayed SBP and flags are computed at that flow.
   * A row that cannot meet the floor (static <= floor) uses the user minimum, or
   * the previous row's flow when the minimum is 0.
   */
  const anchorApl = isNum(results.initialAplAnchor) ? results.initialAplAnchor : results.initialApl;
  const aplExponent = results.assumptions?.aplFlowExponent ?? APL_FLOW_EXPONENT;
  const aplAt = (qGpm: number) => aplAtFlow(anchorApl, initialFlow, qGpm, aplExponent);

  const rows: ScheduleRow[] = [];
  let priorStatic = Number.NaN;

  for (let step = 1; step <= 80; step += 1) {
    const prevVolume = rows.length ? rows[rows.length - 1].volume : 0;
    const slugOffset = withSlug && results.slugPsiEquivalent > 0 ? results.slugPsiEquivalent : 0;
    let staticSbp: number;
    if (slugOffset > 0) {
      if (step === 1) staticSbp = Math.max(0, results.staticStrippingPressure - slugOffset);
      else if (step === 2) staticSbp = Math.max(0, results.staticStrippingPressure - slugOffset * 2);
      else {
        const dropPsi = useVolumeSbp
          ? gradientPsiPerFt * (placedHeightAt(volume) - placedHeightAt(prevVolume))
          : results.resolutionPressureGain;
        staticSbp = Math.max(0, priorStatic - dropPsi - slugOffset);
      }
    } else if (useVolumeSbp && column) {
      staticSbp = staticSbpAtAnnulusPill(
        column,
        annulusPillVolumeAt(volume, stringVolBbl, annulusPillBbl),
        results.staticStrippingPressure,
        gradientPsiPerFt,
      );
    } else {
      staticSbp = Math.max(
        0,
        results.staticStrippingPressure - (step - 1) * results.resolutionPressureGain,
      );
    }
    priorStatic = staticSbp;

    // Pass 1: required at the initial flow, from THIS row's static (not the previous volume).
    const apl0 = aplAt(initialFlow);
    const requiredAtQ0 = requiredDynamicSbp(staticSbp, apl0);
    const hidden = isNum(requiredAtQ0) && requiredAtQ0 > floorPsi ? requiredAtQ0 : floorPsi;

    let notes = "";
    if (withSlug && step === 1) notes = `Remaining KMW after ${Math.round(results.slugPillVol)} bbl slug`;
    if (!withSlug && step === 1) notes = "KMW into drill string";
    if (volume >= heavyVolume - 1e-6 && rows.every((r) => r.volume < heavyVolume - 1e-6)) {
      notes = notes || "KMW displaced — swap to chase";
    }

    rows.push({
      step,
      sbp: hidden,
      dynamicSbpRequired: requiredAtQ0,
      aplPsi: apl0,
      targetExceeded: null,
      belowChokeFloor: null,
      flow: initialFlow,
      volume,
      strokes: safeDiv(volume, pumpDisp),
      density: volume <= heavyVolume + 1e-6 ? kmw : currentMw,
      staticSbp,
      activityNotes: notes,
      hiddenSbp: hidden,
      anchorEmwPpg: Number.NaN,
      fitMarginPpg: null,
      pillInPlace: false,
      note: null,
      heldAtMinFlow: false,
      resolutionPsi: Number.NaN,
      resolutionFt: Number.NaN,
      pumpsOffAnchorEmwPpg: null,
      pumpsOffNote: null,
    });

    if (volume >= finalVolume - 1e-9) break;

    let nextVolume = volume + resolution;
    const remainingPill = heavyVolume - volume;
    if (remainingPill > 0 && remainingPill < resolution) nextVolume = heavyVolume;
    nextVolume = Math.min(nextVolume, finalVolume);
    if (nextVolume <= volume + 1e-9) break;
    volume = nextVolume;
  }

  // Production: solve each row's flow from its own static so required SBP holds the floor.
  // Intermediate keeps the initial flow. Then APL / required / flags are evaluated at that flow.
  if (section === "Production") {
    let prevFlow = initialFlow;
    rows.forEach((row) => {
      const solved = flowToHoldFloor(row.staticSbp, floorPsi, anchorApl, initialFlow, aplExponent);
      const cannotMeet = !isNum(solved) || solved <= 0 || row.staticSbp <= floorPsi;
      if (cannotMeet) {
        if (minFlow > 0) {
          row.flow = minFlow;
          row.heldAtMinFlow = true;
        } else {
          // No user minimum: circulate at the last rate that could still hold the floor.
          row.flow = prevFlow;
          row.heldAtMinFlow = false;
        }
      } else {
        const applied = applyMinFlow(solved, minFlow);
        row.flow = applied.flowGpm;
        row.heldAtMinFlow = applied.heldAtMinFlow;
      }
      prevFlow = row.flow;
    });
  } else {
    rows.forEach((row) => {
      row.flow = initialFlow;
      row.heldAtMinFlow = false;
    });
  }

  rows.forEach((row) => {
    const ann = useVolumeSbp
      ? annulusPillVolumeAt(row.volume, stringVolBbl, annulusPillBbl)
      : Number.NaN;
    if (useVolumeSbp && column) {
      const atTop = resolutionAtPillTop(column, ann, resolution, gradientPsiPerFt);
      row.resolutionFt = atTop.resolutionFt;
      row.resolutionPsi = atTop.resolutionPsi;
    } else {
      row.resolutionFt = results.resolutionHeightGain;
      row.resolutionPsi = results.resolutionPressureGain;
    }

    const apl = aplAt(row.flow);
    let required = requiredDynamicSbp(row.staticSbp, apl);
    // Snap float error so a solved-to-floor row is exactly 50, not 49.99999999999997.
    if (isNum(required) && Math.abs(required - floorPsi) <= 1e-9) required = floorPsi;
    row.aplPsi = apl;
    row.dynamicSbpRequired = required;

    const pillInPlace = isNum(row.staticSbp) && row.staticSbp <= 1e-9;
    row.pillInPlace = pillInPlace;
    row.note = pillInPlace ? PILL_IN_PLACE_NOTE : null;
    if (pillInPlace) {
      const staticEmw = staticAnchorEmwPpg(currentMw, results.staticStrippingPressure, anchorTvd);
      row.pumpsOffAnchorEmwPpg = isNum(staticEmw) ? staticEmw : null;
      row.pumpsOffNote = pumpsOffNote(staticEmw);
    } else {
      row.pumpsOffAnchorEmwPpg = null;
      row.pumpsOffNote = null;
    }

    const over = overshootPsi(required);
    row.anchorEmwPpg = anchorEmwAtOvershoot(desiredEmw, isNum(over) ? over : 0, anchorTvd);
    row.fitMarginPpg = isNum(fit) && isNum(row.anchorEmwPpg) ? fit - row.anchorEmwPpg : null;

    if (pillInPlace) {
      row.sbp = 0;
    } else if (!isNum(required)) {
      row.sbp = "Open Choke";
    } else if (required > floorPsi + 1e-9) {
      row.sbp = required;
    } else if (required >= 0) {
      row.sbp = floorPsi;
    } else {
      row.sbp = "Open Choke";
    }
  });

  // Target exceeded: required dynamic SBP below 0 means the target is over even with the choke open.
  // Below choke floor: 0 <= required < floor — the choke is out of its control range but not fully open.
  rows.forEach((row) => {
    row.targetExceeded =
      isNum(row.dynamicSbpRequired) && row.dynamicSbpRequired < 0
        ? { psi: -row.dynamicSbpRequired, gpm: row.flow }
        : null;
    row.belowChokeFloor =
      isNum(row.dynamicSbpRequired) && row.dynamicSbpRequired >= 0 && row.dynamicSbpRequired < floorPsi - 1e-9
        ? { requiredPsi: row.dynamicSbpRequired, floorPsi, gpm: row.flow }
        : null;
  });

  // Trim trailing rows that repeat the final volume (Excel "hide red cells")
  const lastIdx = rows.findIndex((r, i) => i > 0 && r.volume >= finalVolume - 1e-9);
  const trimmed = lastIdx >= 0 ? rows.slice(0, lastIdx + 1) : rows;

  // Annotate density swap
  trimmed.forEach((row, i) => {
    if (i > 0 && trimmed[i - 1].density !== row.density) {
      row.activityNotes = row.activityNotes
        ? `${row.activityNotes}; density swap to ${row.density} ppg`
        : `Density swap to ${row.density} ppg chase`;
    }
  });

  const last = trimmed.at(-1);
  let worst: ScheduleResult["targetExceeded"] = null;
  let first: ScheduleResult["firstTargetExceeded"] = null;
  let worstFloor: ScheduleResult["belowChokeFloor"] = null;
  let firstFloor: ScheduleResult["firstBelowChokeFloor"] = null;
  for (const row of trimmed) {
    if (row.targetExceeded) {
      const item = { ...row.targetExceeded, step: row.step };
      if (!first) first = item;
      if (!worst || row.targetExceeded.psi > worst.psi) worst = item;
    }
    if (row.belowChokeFloor) {
      const item = { ...row.belowChokeFloor, step: row.step };
      if (!firstFloor) firstFloor = item;
      if (!worstFloor || row.belowChokeFloor.requiredPsi < worstFloor.requiredPsi) worstFloor = item;
    }
  }
  return {
    rows: trimmed,
    targetExceeded: worst,
    firstTargetExceeded: first,
    belowChokeFloor: worstFloor,
    firstBelowChokeFloor: firstFloor,
    mode: activeMode,
    heavyVolume,
    finalVolume,
    finalStrokes: last ? last.strokes : Number.NaN,
  };
}

export function scheduleToCsv(rows: ScheduleRow[]): string {
  const header = [
    "Step",
    "SBP psi",
    "Flow Rate gpm",
    "Volume bbls",
    "Total Strokes stks",
    "Density In ppg",
    "Static SBP psi",
    "Activity Notes",
  ];
  const body = rows.map((r) =>
    [
      r.step,
      typeof r.sbp === "number" ? r.sbp.toFixed(1) : r.sbp,
      r.flow,
      r.volume.toFixed(2),
      r.strokes.toFixed(1),
      r.density.toFixed(2),
      r.staticSbp.toFixed(1),
      r.activityNotes,
    ]
      .map((c) => `"${String(c).replaceAll('"', '""')}"`)
      .join(","),
  );
  return [header.join(","), ...body].join("\n");
}
