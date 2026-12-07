import { asNum, floorTo, isNum, nonNegative, safeDiv } from "@/lib/utils";
import { APL_FLOW_EXPONENT, aplAtFlow, requiredDynamicSbp } from "./apl-flow";
import { annulusPillVolumeAt, pillColumnFromInputs, pillHeightOfVolume, staticSbpAtAnnulusPill } from "./tapered-column";
import type { CalcResults, PillMode, ScheduleResult, ScheduleRow, WellInputs } from "./types";

/**
 * Excel lock: the choke stays at a displayed 50 psi until a later row opens it.
 * There is no input or config for this floor; this named constant is the only source.
 */
export const CHOKE_CONTROL_FLOOR_PSI = 50;

function productionFlowLadder(
  initialFlow: number,
  apl: number,
  /** Per-step pressure drop (psi) from that row's actual annulus volume increment. */
  stepPressureGains: number[],
  hiddenSbpSeries: number[],
  floorPsi: number,
): number[] {
  const base = floorTo(initialFlow, 10);
  const factorAt = (i: number) => {
    const gain = stepPressureGains[i] ?? stepPressureGains.at(-1) ?? 0;
    const ratio = apl > 1e-9 ? Math.max(0, (apl - Math.max(0, gain)) / apl) : 0;
    return Math.sqrt(ratio);
  };
  const b: number[] = [];
  const c: number[] = [];
  b[0] = base;
  c[0] = base * factorAt(0);
  for (let i = 1; i < 40; i += 1) {
    const prevHidden = hiddenSbpSeries[i - 1] ?? 0;
    b[i] = floorTo(prevHidden > floorPsi ? base : c[i - 1], 10);
    c[i] = b[i] * factorAt(i);
  }
  return b;
}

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
   * Two-pass flow / APL rule (no iteration, no circular solve):
   *   Pass 1 — compute static SBP from this row's volume. Required SBP and the
   *   hidden series for the production ladder use APL at the *initial* flow (q0).
   *   That answers: "would we lose choke control if we stayed at q0?"
   *   Pass 2 — assign ladder flows from the pass-1 hidden series, then recompute
   *   APL and required SBP at each row's assigned flow. Displayed SBP, Open Choke,
   *   targetExceeded and belowChokeFloor all use the pass-2 numbers.
   * The ladder never sees the flow-adjusted APL, so the cut cannot chase itself.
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
    });

    if (volume >= finalVolume - 1e-9) break;

    let nextVolume = volume + resolution;
    const remainingPill = heavyVolume - volume;
    if (remainingPill > 0 && remainingPill < resolution) nextVolume = heavyVolume;
    nextVolume = Math.min(nextVolume, finalVolume);
    if (nextVolume <= volume + 1e-9) break;
    volume = nextVolume;
  }

  // Pass 1 display: floor, then Open Choke on a later floored row. The ladder reads this series.
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (i >= 2 && typeof row.sbp === "number" && row.sbp <= floorPsi) {
      const prev = rows[i - 1];
      if (typeof prev.sbp === "number" && prev.sbp <= floorPsi) {
        row.sbp = "Open Choke";
      }
    }
  }

  if (section === "Production") {
    const hiddenForLadder = rows.map((r) =>
      typeof r.sbp === "number" ? r.sbp : r.hiddenSbp || floorPsi,
    );
    const stepPressureGains = rows.map((row, i) => {
      const prevVol = i === 0 ? 0 : rows[i - 1].volume;
      if (useVolumeSbp) {
        return gradientPsiPerFt * Math.max(0, placedHeightAt(row.volume) - placedHeightAt(prevVol));
      }
      return results.resolutionPressureGain;
    });
    const ladder = productionFlowLadder(initialFlow, anchorApl, stepPressureGains, hiddenForLadder, floorPsi);
    rows.forEach((row, i) => {
      if (i === 0 || i === 1) {
        row.flow = initialFlow;
      } else {
        // J26 uses B80 which is ladder index 2
        row.flow = ladder[i] ?? floorTo(initialFlow, 10);
      }
    });
  }

  // Pass 2: APL and required SBP at the assigned flow. Display and flags follow these numbers.
  rows.forEach((row) => {
    const apl = aplAt(row.flow);
    const required = requiredDynamicSbp(row.staticSbp, apl);
    row.aplPsi = apl;
    row.dynamicSbpRequired = required;
    if (!isNum(required)) {
      row.sbp = "Open Choke";
    } else if (required > floorPsi) {
      row.sbp = required;
    } else if (required >= 0) {
      row.sbp = floorPsi;
    } else {
      row.sbp = floorPsi;
    }
  });
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (i >= 2 && typeof row.sbp === "number" && row.sbp <= floorPsi) {
      const prev = rows[i - 1];
      if (typeof prev.sbp === "number" && prev.sbp <= floorPsi || prev.sbp === "Open Choke") {
        row.sbp = "Open Choke";
      }
    }
  }

  // Target exceeded: required dynamic SBP below 0 means the target is over even with the choke open.
  // Below choke floor: 0 <= required < floor — the choke is out of its control range but not fully open.
  rows.forEach((row) => {
    row.targetExceeded =
      isNum(row.dynamicSbpRequired) && row.dynamicSbpRequired < 0
        ? { psi: -row.dynamicSbpRequired, gpm: row.flow }
        : null;
    row.belowChokeFloor =
      isNum(row.dynamicSbpRequired) && row.dynamicSbpRequired >= 0 && row.dynamicSbpRequired < floorPsi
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
