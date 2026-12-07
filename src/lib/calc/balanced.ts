import { isNum } from "@/lib/utils";
import type { BalancedWithDp } from "./types";

/** Anchor ESD within this many ppg of the FIT EMW (or above it) counts as near FIT. */
export const NEAR_FIT_MARGIN_PPG = 0.2;

/** Anchor ESD under the target EMW (strictly, past float noise). */
export function isBelowTarget(anchorEsdPpg: number, targetEmwPpge: number): boolean {
  return isNum(anchorEsdPpg) && isNum(targetEmwPpge) && anchorEsdPpg < targetEmwPpge - 1e-9;
}

/**
 * Near FIT: anchor ESD >= FIT − 0.2 ppg, including when ESD is above the FIT.
 * Null when the FIT input is not provided.
 */
export function isNearFit(anchorEsdPpg: number, fitPpge: number): boolean | null {
  if (!isNum(fitPpge) || !isNum(anchorEsdPpg)) return null;
  return anchorEsdPpg >= fitPpge - NEAR_FIT_MARGIN_PPG - 1e-9;
}

export interface BalancedInput {
  /** Balanced pill column height with DP, ft (annulus and string at the same height). */
  heightFt: number;
  /** As-pumped pill height with no DP, ft. */
  heightPillNoDpFt: number;
  spotMdFt: number;
  anchorTvdFt: number;
  kmwPpg: number;
  currentMwPpg: number;
  desiredEmwPpge: number;
  /** FIT EMW input, ppge. NaN when not entered. */
  fitPpge: number;
  /** Volume of the column that sits in the annulus at heightFt (bbl) and at heightPillNoDpFt (bbl). */
  annulusVolAtBalancedBbl: number;
  annulusVolAsPumpedBbl: number;
  totalPillBbl: number;
}

/**
 * Balanced state with the string kept full from surface. Pure: no UI math.
 * ESD at the anchor = desired EMW + (KMW - MW) x added height / anchor TVD (vertical interval).
 */
export function balancedWithDp(i: BalancedInput): BalancedWithDp {
  const gain = i.heightFt - i.heightPillNoDpFt;
  const anchorEsdPpg =
    i.desiredEmwPpge + ((i.kmwPpg - i.currentMwPpg) * Math.max(0, gain)) / i.anchorTvdFt;
  const rawTop = i.spotMdFt - i.heightFt;
  const vsTargetPpg = anchorEsdPpg - i.desiredEmwPpge;
  return {
    label: "Balanced after U-tube (string open)",
    heightFt: i.heightFt,
    topMdFt: isNum(rawTop) ? Math.max(0, rawTop) : Number.NaN,
    reachesSurface: isNum(rawTop) ? rawTop <= 0 : false,
    anchorEsdPpg,
    vsTargetPpg,
    belowTarget: isBelowTarget(anchorEsdPpg, i.desiredEmwPpge),
    nearFit: isNearFit(anchorEsdPpg, i.fitPpge),
    dumpBbl: i.annulusVolAtBalancedBbl - i.annulusVolAsPumpedBbl,
    remainingKmwInDp: i.totalPillBbl - i.annulusVolAtBalancedBbl,
  };
}
