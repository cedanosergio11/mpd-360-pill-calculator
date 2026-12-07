import { formatExact, isNum } from "@/lib/utils";

/**
 * Power-law exponent n in APL(q) = APL_anchor × (q / q_anchor)^n.
 *
 * The spotting schedule has no annular-friction model vs flow rate (RP13D rheology
 * is swab/surge only). This n is an assumption, not a well measurement. The UI
 * should show it (see CalcResults.assumptions.aplFlowExponent).
 */
export const APL_FLOW_EXPONENT = 1.8;

export const PILL_IN_PLACE_NOTE =
  "Pill in place, SBP 0. Any circulation puts the anchor over target by APL(q).";

/** Amber warning when minFlowGpm is blank or 0. The ladder stays unclamped and the calc still runs. */
export const MIN_FLOW_UNSET_WARNING = "Minimum flow not set, ladder unclamped";

/** True only when a pumping minimum was entered (greater than 0). Blank and 0 are unset. */
export function minFlowIsSet(minFlowGpm: number): boolean {
  return isNum(minFlowGpm) && minFlowGpm > 0;
}


/**
 * Static anchor EMW (ppg) with pumps off and SBP 0: current MW plus the full
 * static stripping pressure at the anchor TVD. For Case A this is 16.50, not the
 * circulating (dynamic) EMW and not the balanced U-tube ESD.
 */
export function staticAnchorEmwPpg(
  currentMwPpg: number,
  staticStrippingPsi: number,
  anchorTvdFt: number,
): number {
  if (!isNum(currentMwPpg) || !isNum(staticStrippingPsi) || !isNum(anchorTvdFt) || anchorTvdFt <= 0) {
    return Number.NaN;
  }
  return currentMwPpg + staticStrippingPsi / (0.052 * anchorTvdFt);
}

/** Second line on the pill-in-place row, e.g. "Pumps off: SBP 0, anchor 16.50 static". */
export function pumpsOffNote(staticAnchorEmw: number): string | null {
  if (!isNum(staticAnchorEmw)) return null;
  return `Pumps off: SBP 0, anchor ${formatExact(staticAnchorEmw, 2)} static`;
}

/**
 * Annular pressure loss at flow `qGpm`, scaled from the anchor-rate APL.
 * Units: psi in, psi out; flows in gpm. Returns 0 at q <= 0. NaN on bad input.
 */
export function aplAtFlow(
  aplAnchorPsi: number,
  anchorGpm: number,
  qGpm: number,
  n: number = APL_FLOW_EXPONENT,
): number {
  if (!isNum(aplAnchorPsi) || !isNum(anchorGpm) || !isNum(qGpm) || !isNum(n)) return Number.NaN;
  if (qGpm <= 0) return 0;
  if (anchorGpm <= 0) return Number.NaN;
  return aplAnchorPsi * (qGpm / anchorGpm) ** n;
}

/**
 * Flow (gpm) that holds required SBP at the choke floor:
 *   q = q0 × ((static − floor) / APL0)^(1/n), capped at q0.
 * Returns 0 when static <= floor (no flow can meet the floor). NaN on bad input.
 */
export function flowToHoldFloor(
  staticSbpPsi: number,
  floorPsi: number,
  aplAnchorPsi: number,
  anchorGpm: number,
  n: number = APL_FLOW_EXPONENT,
): number {
  if (
    !isNum(staticSbpPsi) ||
    !isNum(floorPsi) ||
    !isNum(aplAnchorPsi) ||
    !isNum(anchorGpm) ||
    !isNum(n) ||
    n === 0 ||
    anchorGpm <= 0 ||
    aplAnchorPsi <= 0
  ) {
    return Number.NaN;
  }
  if (staticSbpPsi <= floorPsi) return 0;
  const ratio = (staticSbpPsi - floorPsi) / aplAnchorPsi;
  if (ratio >= 1) return anchorGpm;
  return anchorGpm * ratio ** (1 / n);
}

/**
 * Clamp a solved flow to the user minimum. minFlow <= 0 or empty means no clamp.
 */
export function applyMinFlow(
  solvedGpm: number,
  minFlowGpm: number,
): { flowGpm: number; heldAtMinFlow: boolean } {
  if (!isNum(solvedGpm)) return { flowGpm: Number.NaN, heldAtMinFlow: false };
  const min = isNum(minFlowGpm) && minFlowGpm > 0 ? minFlowGpm : 0;
  if (solvedGpm < min) return { flowGpm: min, heldAtMinFlow: true };
  return { flowGpm: solvedGpm, heldAtMinFlow: false };
}

/** Required dynamic SBP (psi) = static SBP − APL at that row's flow. */
export function requiredDynamicSbp(staticSbpPsi: number, aplPsi: number): number {
  if (!isNum(staticSbpPsi) || !isNum(aplPsi)) return Number.NaN;
  return staticSbpPsi - aplPsi;
}

/** Overshoot (psi) when required SBP is negative; otherwise 0. */
export function overshootPsi(requiredSbpPsi: number): number {
  if (!isNum(requiredSbpPsi)) return Number.NaN;
  return requiredSbpPsi < 0 ? -requiredSbpPsi : 0;
}

/**
 * Dynamic anchor EMW (ppg) = target + overshoot / (0.052 × anchor TVD).
 * When required SBP is at or above 0, overshoot is 0 and this returns the target.
 */
export function anchorEmwAtOvershoot(
  targetEmwPpg: number,
  overshootPsiVal: number,
  anchorTvdFt: number,
): number {
  if (!isNum(targetEmwPpg) || !isNum(overshootPsiVal) || !isNum(anchorTvdFt) || anchorTvdFt <= 0) {
    return Number.NaN;
  }
  return targetEmwPpg + overshootPsiVal / (0.052 * anchorTvdFt);
}
