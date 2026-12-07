import { annularBblFt, asNum, capBblFt, isNum, safeDiv } from "@/lib/utils";
import type { WellInputs } from "./types";

/**
 * Tapered (liner + larger casing) annulus column, stacked UP from the spot depth.
 *
 * Units: depths in ft MD (TVD = MD is assumed for pill height, same as the rest of the
 * no-DP calc), diameters in inches, capacities in bbl/ft, volumes in bbl.
 *
 * Segments, bottom to top:
 *   openHole  spot -> liner shoe       (only when the spot is below the liner shoe)
 *   liner     min(spot, shoe) -> hanger (only the part between spot and hanger)
 *   casing    min(spot, hanger) -> surface (larger casing; last segment absorbs any overflow)
 * The liner below the spot is never part of the pill column.
 */
export interface TaperedGeometry {
  spotMd: number;
  linerShoeMd: number;
  linerHangerMd: number;
  openHoleDia: number;
  linerId: number;
  casingIdLarger: number;
  odDp: number;
}

export interface AnnulusSegment {
  kind: "openHole" | "liner" | "casing";
  /** Physical length of the segment, ft. The top (casing) segment also takes overflow. */
  lengthFt: number;
  /** Hole bore capacity, bbl/ft (no pipe). */
  boreBblFt: number;
  /** Annulus capacity with the DP in the hole, bbl/ft. */
  annulusBblFt: number;
}

export type CapKind = "bore" | "annulus" | "annulusPlusString";

/** Returns an error string when the geometry cannot be stacked, else null. */
export function taperedGeometryError(g: TaperedGeometry): string | null {
  const missing: string[] = [];
  const req: [number, string][] = [
    [g.spotMd, "spot depth MD"],
    [g.linerShoeMd, "liner shoe MD"],
    [g.linerHangerMd, "liner hanger MD"],
    [g.linerId, "liner ID"],
    [g.casingIdLarger, "larger casing ID"],
    [g.odDp, "DP OD"],
  ];
  for (const [v, label] of req) if (!isNum(v) || v <= 0) missing.push(label);
  if (missing.length) {
    return `Tapered mode needs: ${missing.join(", ")}.`;
  }
  if (g.linerHangerMd >= g.linerShoeMd) {
    return "Tapered mode: liner hanger MD must be shallower than the liner shoe MD.";
  }
  if (g.linerId >= g.casingIdLarger) {
    return "Tapered mode: liner ID must be smaller than the larger casing ID.";
  }
  if (g.odDp >= g.linerId) {
    return "Tapered mode: DP OD must be smaller than the liner ID.";
  }
  if (g.spotMd > g.linerShoeMd && (!isNum(g.openHoleDia) || g.openHoleDia <= g.odDp)) {
    return "Tapered mode: spot is below the liner shoe, so the open-hole diameter must be larger than the DP OD.";
  }
  return null;
}

/** Segments from the spot depth upward. Zero-length segments are dropped. */
export function taperedSegments(g: TaperedGeometry): AnnulusSegment[] {
  const out: AnnulusSegment[] = [];
  const push = (kind: AnnulusSegment["kind"], lengthFt: number, id: number) => {
    if (lengthFt > 0) {
      out.push({
        kind,
        lengthFt,
        boreBblFt: capBblFt(id),
        annulusBblFt: annularBblFt(id, g.odDp),
      });
    }
  };
  if (g.spotMd > g.linerShoeMd) push("openHole", g.spotMd - g.linerShoeMd, g.openHoleDia);
  push("liner", Math.min(g.spotMd, g.linerShoeMd) - g.linerHangerMd, g.linerId);
  push("casing", Math.min(g.spotMd, g.linerHangerMd), g.casingIdLarger);
  return out;
}

function capOf(seg: AnnulusSegment, kind: CapKind, stringBblFt: number): number {
  if (kind === "bore") return seg.boreBblFt;
  if (kind === "annulus") return seg.annulusBblFt;
  return seg.annulusBblFt + stringBblFt;
}

/** Volume (bbl) of a pill column of `heightFt`, stacked from the spot. Overflow uses the top segment. */
export function pillVolumeOfHeight(
  segs: AnnulusSegment[],
  heightFt: number,
  kind: CapKind,
  stringBblFt = 0,
): number {
  if (!isNum(heightFt) || segs.length === 0) return Number.NaN;
  let left = Math.max(0, heightFt);
  let vol = 0;
  segs.forEach((seg, i) => {
    const take = i === segs.length - 1 ? left : Math.min(left, seg.lengthFt);
    vol += take * capOf(seg, kind, stringBblFt);
    left -= take;
  });
  return vol;
}

/** Inverse of pillVolumeOfHeight: pill height (ft) holding `volumeBbl`. */
export function pillHeightOfVolume(
  segs: AnnulusSegment[],
  volumeBbl: number,
  kind: CapKind,
  stringBblFt = 0,
): number {
  if (!isNum(volumeBbl) || segs.length === 0) return Number.NaN;
  let left = Math.max(0, volumeBbl);
  let height = 0;
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    const cap = capOf(seg, kind, stringBblFt);
    if (!(cap > 1e-12)) return Number.NaN;
    const segVol = seg.lengthFt * cap;
    if (i === segs.length - 1 || left <= segVol) return height + left / cap;
    height += seg.lengthFt;
    left -= segVol;
  }
  return height;
}

/**
 * Annulus pill volume at a point in the schedule: what has left the bit so far, capped at
 * the annulus share of the pill. Nothing is in the annulus until the string volume is pumped.
 */
export function annulusPillVolumeAt(
  pumpedBbl: number,
  stringVolBbl: number,
  annulusPillBbl: number,
): number {
  return Math.min(Math.max(0, pumpedBbl - stringVolBbl), annulusPillBbl);
}


/** Annulus (or bore) capacity (bbl/ft) at the current pill top for `volumeBbl`. */
export function capAtAnnulusVolume(
  segs: AnnulusSegment[],
  volumeBbl: number,
  kind: CapKind = "annulus",
  stringBblFt = 0,
): number {
  if (!isNum(volumeBbl) || segs.length === 0) return Number.NaN;
  let left = Math.max(0, volumeBbl);
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    const cap = capOf(seg, kind, stringBblFt);
    if (!(cap > 1e-12)) return Number.NaN;
    const segVol = seg.lengthFt * cap;
    // Exactly at a boundary, the next increment is in the next segment.
    if (i === segs.length - 1 || left < segVol - 1e-12) return cap;
    left -= segVol;
  }
  return Number.NaN;
}

/**
 * Pressure and height of one `resolutionBbl` increment at the capacity of the current pill top
 * (not the piecewise drop of a step that crosses a taper).
 */
export function resolutionAtPillTop(
  segs: AnnulusSegment[],
  annulusBbl: number,
  resolutionBbl: number,
  gradientPsiPerFt: number,
  kind: CapKind = "annulus",
): { resolutionFt: number; resolutionPsi: number } {
  const cap = capAtAnnulusVolume(segs, annulusBbl, kind);
  const resolutionFt = safeDiv(resolutionBbl, cap);
  const resolutionPsi = isNum(gradientPsiPerFt) && isNum(resolutionFt) ? gradientPsiPerFt * resolutionFt : Number.NaN;
  return { resolutionFt, resolutionPsi };
}

/** Static SBP (psi) with `annulusPillBbl` of KMW in the annulus. Floored at 0. */
export function staticSbpAtAnnulusPill(
  segs: AnnulusSegment[],
  annulusPillBbl: number,
  startPsi: number,
  gradientPsiPerFt: number,
): number {
  const h = pillHeightOfVolume(segs, annulusPillBbl, "annulus");
  return Math.max(0, startPsi - gradientPsiPerFt * h);
}

export function taperedGeometryFromInputs(inputs: WellInputs): TaperedGeometry {
  const odDp1 = asNum(inputs.odDp1);
  return {
    spotMd: asNum(inputs.spotMd),
    linerShoeMd: asNum(inputs.linerShoeMd),
    linerHangerMd: asNum(inputs.linerHangerMd),
    openHoleDia: asNum(inputs.openHoleDia),
    linerId: asNum(inputs.linerId),
    casingIdLarger: asNum(inputs.casingIdLarger),
    odDp: isNum(odDp1) && odDp1 > 0 ? odDp1 : asNum(inputs.odDp),
  };
}

/** Segments for the loaded inputs, or null when tapered mode is off or the geometry is invalid. */
export function taperedColumnFromInputs(inputs: WellInputs): AnnulusSegment[] | null {
  if (inputs.taperedOn !== true) return null;
  const g = taperedGeometryFromInputs(inputs);
  return taperedGeometryError(g) ? null : taperedSegments(g);
}

/**
 * Plain (non-tapered) column stacked from the spot: open hole below the casing shoe (only when
 * the spot is there), then casing up to surface. Same capacities as the legacy no-DP math.
 */
export function uniformSegments(g: {
  spotMd: number;
  casingMd: number;
  openHoleDia: number;
  idCasing: number;
  odDp: number;
}): AnnulusSegment[] | null {
  const ok = [g.spotMd, g.idCasing, g.odDp].every((v) => isNum(v) && v > 0);
  if (!ok || g.idCasing <= g.odDp) return null;
  const out: AnnulusSegment[] = [];
  const push = (kind: AnnulusSegment["kind"], lengthFt: number, id: number) =>
    out.push({ kind, lengthFt, boreBblFt: capBblFt(id), annulusBblFt: annularBblFt(id, g.odDp) });
  if (isNum(g.casingMd) && g.spotMd > g.casingMd) {
    if (!isNum(g.openHoleDia) || g.openHoleDia <= g.odDp) return null;
    push("openHole", g.spotMd - g.casingMd, g.openHoleDia);
    push("casing", g.casingMd, g.idCasing);
  } else {
    push("casing", g.spotMd, g.idCasing);
  }
  return out;
}

/**
 * Annulus column for the loaded inputs, stacked from the spot: tapered geometry when the
 * trigger is on, else casing / open hole. Null when the inputs cannot describe a column.
 */
export function pillColumnFromInputs(inputs: WellInputs): AnnulusSegment[] | null {
  if (inputs.taperedOn === true) return taperedColumnFromInputs(inputs);
  return uniformSegments({
    spotMd: asNum(inputs.spotMd),
    casingMd: asNum(inputs.casingMd),
    openHoleDia: asNum(inputs.openHoleDia),
    idCasing: asNum(inputs.idCasing),
    odDp: asNum(inputs.odDp),
  });
}
