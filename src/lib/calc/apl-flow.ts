import { isNum } from "@/lib/utils";

/**
 * Power-law exponent n in APL(q) = APL_anchor × (q / q_anchor)^n.
 *
 * The spotting schedule has no annular-friction model vs flow rate (RP13D rheology
 * is swab/surge only). This n is an assumption, not a well measurement. The UI
 * should show it (see CalcResults.assumptions.aplFlowExponent).
 */
export const APL_FLOW_EXPONENT = 1.8;

/**
 * Default minimum flow (gpm). There is no minimum or last-step flow in the v1 Excel
 * ladder or in this repo — only a 10 gpm snap on the old factor ladder, which was
 * rounding, not a pump minimum. 0 means no clamp: a row that can meet the choke
 * floor keeps its solved rate (Case A step 7 is about 67 gpm).
 */
export const DEFAULT_MIN_FLOW_GPM = 0;

export const PILL_IN_PLACE_NOTE =
  "Pill in place, SBP 0. Any circulation puts the anchor over target by APL(q).";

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
