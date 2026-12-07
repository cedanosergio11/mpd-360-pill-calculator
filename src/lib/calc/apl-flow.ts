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

/** Required dynamic SBP (psi) = static SBP − APL at that row's flow. */
export function requiredDynamicSbp(staticSbpPsi: number, aplPsi: number): number {
  if (!isNum(staticSbpPsi) || !isNum(aplPsi)) return Number.NaN;
  return staticSbpPsi - aplPsi;
}
