import {
  asNum,
  capBblFt,
  ceilingMath,
  isNum,
  round,
  roundUp,
  safeDiv,
} from "@/lib/utils";
import { bbl, placedAnnulusBbl } from "./nodp-placement";
import { pillColumnFromInputs, pillHeightOfVolume, pillVolumeOfHeight, taperedColumnFromInputs } from "./tapered-column";
import { balancedWithDp } from "./balanced";
import { PSI_PER_PPG_FT } from "@/lib/pill/hydrostatic";
import type { BalancedWithDp, TaperedResults, WellInputs } from "./types";
import { calcTapered, type TripStatic, type WellCaps } from "./engine";

type NoDpPill = {
  heightPillNoDp: number;
  tapered: TaperedResults;
  useTapered: boolean;
  totalPillVol: number;
  requiredVolAnnulus: number;
  calculatedChase: number;
  correctedChase: number;
  minHeightPillWithDp: number;
  correctedPillVol: number;
  finalKwm: number;
  bblBackfill: number;
  pumpedAnnulus: number;
  spottedKmwVol: number;
};

/** No-DP pill volume, height, chase, and KMW backfill. */
export function calcNoDpPill(inputs: WellInputs, caps: WellCaps, pressures: TripStatic): NoDpPill {
  const { targetPressure, pressureGradient } = pressures;
  const {
    spotMd,
    casingMd,
    drillStringCap,
    drillStringVolAtSpot,
    casingCap,
    annularCap,
    annularBelowShoe,
    drillStringOpenHole,
    kmwRoomWithPipe,
  } = caps;
  const heightPillNoDp = ceilingMath(safeDiv(targetPressure, pressureGradient), 10);

  const tapered = calcTapered(inputs, heightPillNoDp);
  const useTapered = inputs.taperedOn === true;

  const openHoleFullCap = capBblFt(caps.openHoleDia);
  const heightInOh = drillStringOpenHole > 0 ? Math.min(heightPillNoDp, drillStringOpenHole) : 0;
  const heightInCsg = Math.max(0, heightPillNoDp - heightInOh);
  const totalPillVolRaw =
    drillStringOpenHole > 0
      ? heightInOh * openHoleFullCap + heightInCsg * casingCap
      : heightPillNoDp * casingCap;
  const totalPillVol = useTapered ? tapered.totalPillVol : roundUp(totalPillVolRaw, 0);
  const requiredVolAnnulus = useTapered
    ? tapered.pillNeededAnnulus
    : drillStringOpenHole > 0
      ? heightInOh * annularBelowShoe + heightInCsg * annularCap
      : heightPillNoDp * annularCap;
  const calculatedChase = useTapered
    ? tapered.additionalChase
    : drillStringCap * spotMd - (totalPillVol - requiredVolAnnulus);
  const correctedChase = calculatedChase <= 0 ? 0 : calculatedChase;
  const capPipeCsg = annularCap + drillStringCap;
  const capPipeOh = annularBelowShoe + drillStringCap;
  let minHeightPillWithDp = safeDiv(totalPillVol, capPipeCsg);
  if (spotMd > casingMd && isNum(capPipeOh) && capPipeOh > 1e-12 && isNum(totalPillVol)) {
    const volOhWithPipe = drillStringOpenHole * capPipeOh;
    minHeightPillWithDp =
      totalPillVol <= volOhWithPipe
        ? safeDiv(totalPillVol, capPipeOh)
        : drillStringOpenHole + (totalPillVol - volOhWithPipe) / capPipeCsg;
  }
  // Tapered: balanced height with the string in the hole, stacked from the spot with
  // liner (annulus + string) cap up to the hanger and casing (annulus + string) cap above.
  const taperedSegs = useTapered ? taperedColumnFromInputs(inputs) : null;
  if (taperedSegs && isNum(totalPillVol)) {
    minHeightPillWithDp = pillHeightOfVolume(taperedSegs, totalPillVol, "annulusPlusString", drillStringCap);
  }
  const correctedPillVol = useTapered
    ? round(requiredVolAnnulus, 0)
    : placedAnnulusBbl(bbl(requiredVolAnnulus), bbl(calculatedChase));
  const finalKwm = useTapered
    ? tapered.mudInDp
    : correctedChase === 0
      ? drillStringVolAtSpot
      : totalPillVol - requiredVolAnnulus;
  const bblBackfill = !isNum(kmwRoomWithPipe)
    ? 0
    : Math.max(0, round((isNum(totalPillVol) ? totalPillVol : 0) - kmwRoomWithPipe, 0));
  // Room cap plus the trip-out backfill departs from the sheet on purpose, because H20 volume can exceed annulus capacity.
  const pumpedAnnulus =
    bblBackfill > 0 ? Math.max(0, kmwRoomWithPipe - drillStringVolAtSpot) : correctedPillVol;
  const spottedKmwVol = bblBackfill > 0
    ? kmwRoomWithPipe
    : (isNum(correctedPillVol) ? correctedPillVol : 0) + (isNum(finalKwm) ? finalKwm : 0);

  return {
    heightPillNoDp,
    tapered,
    useTapered,
    totalPillVol,
    requiredVolAnnulus,
    calculatedChase,
    correctedChase,
    minHeightPillWithDp,
    correctedPillVol,
    finalKwm,
    bblBackfill,
    pumpedAnnulus,
    spottedKmwVol,
  };
}

type EqualizeExtra = {
  /** Balanced state (string open, columns equal height). */
  dumpBbl: number;
  remainingPipeKmw: number;
  airCapMd: number;
  minHeightWithDp: number;
  balancedAdditionalPsi: number;
  addPpgCsg: number;
  addPpgTarget: number;
  esdCasingNoDp: number;
  balancedEsdCasing: number;
  anchorPointEsd: number;
  balanced: BalancedWithDp;
};

/**
 * With-DP state: "Balanced after U-tube (string open)". The KMW column in annulus and string
 * settles to one height, volume conserved. The old float air-cap state (constant 14.7 psi at the
 * top of the fluid in the string) is not carried in the result: it is not a closed-string model
 * (no trapped-gas law), so it has no honest `stringClosedAtSurface` label. `equalizeFloatAirCap`
 * stays in equalize.ts for the simulator and the audit worked example.
 */
export function calcEqualizeExtraPpg(inputs: WellInputs, caps: WellCaps, pill: NoDpPill, pressures: TripStatic): EqualizeExtra {
  const { currentMw, kmw, desiredEmw, targetPressure, casingTvd, anchorTvd } = pressures;
  const { spotMd, spotTvd } = caps;
  const { heightPillNoDp } = pill;
  const column = pillColumnFromInputs(inputs);
  const annulusVolAt = (h: number) => (column ? pillVolumeOfHeight(column, h, "annulus") : Number.NaN);

  const balancedHeight = pill.minHeightPillWithDp;
  const balanced = balancedWithDp({
    heightFt: balancedHeight,
    heightPillNoDpFt: heightPillNoDp,
    spotMdFt: spotMd,
    anchorTvdFt: anchorTvd,
    kmwPpg: kmw,
    currentMwPpg: currentMw,
    desiredEmwPpge: desiredEmw,
    fitPpge: asNum(inputs.fit),
    annulusVolAtBalancedBbl: annulusVolAt(balancedHeight),
    annulusVolAsPumpedBbl: annulusVolAt(heightPillNoDp),
    totalPillBbl: pill.totalPillVol,
  });

  // Shoe sees only the KMW column standing above it. Pill heights here are vertical
  // (heightPillNoDp comes from psi / gradient), so pill top TVD = spotTvd - height.
  const spotBelowShoe = spotMd > caps.casingMd;
  const kmwAboveShoe = (height: number) =>
    Math.min(casingTvd, Math.max(0, height - spotTvd + casingTvd));
  const aboveShoeNoDp = spotBelowShoe ? kmwAboveShoe(heightPillNoDp) : Number.NaN;
  const esdCasingNoDp = spotBelowShoe
    ? (aboveShoeNoDp * (kmw - currentMw)) / casingTvd + currentMw
    : safeDiv(targetPressure, 0.052 * casingTvd) + currentMw;
  // Share of the added column that lands above the shoe: all of it when the as-pumped pill
  // already reaches the shoe (or spot is in casing), none when the new top is still below the
  // shoe, the crossing part otherwise.
  const extraPsi = (kmw - currentMw) * PSI_PER_PPG_FT * Math.max(0, balancedHeight - heightPillNoDp);
  const addHeight = balancedHeight - heightPillNoDp;
  const aboveShoeWithDp = spotBelowShoe ? kmwAboveShoe(balancedHeight) : Number.NaN;
  const shoeShare =
    !spotBelowShoe || aboveShoeNoDp > 0
      ? 1
      : addHeight > 0
        ? Math.min(1, Math.max(0, aboveShoeWithDp / addHeight))
        : 0;
  const addPpgCsg = safeDiv(extraPsi, 0.052 * casingTvd) * shoeShare;
  const addPpgTarget = safeDiv(extraPsi, 0.052 * anchorTvd);
  return {
    dumpBbl: balanced.dumpBbl,
    remainingPipeKmw: balanced.remainingKmwInDp,
    // The string is open and full, so there is no air cap.
    airCapMd: 0,
    minHeightWithDp: balancedHeight,
    balancedAdditionalPsi: extraPsi,
    addPpgCsg,
    addPpgTarget,
    esdCasingNoDp,
    balancedEsdCasing: esdCasingNoDp + addPpgCsg,
    anchorPointEsd: desiredEmw + addPpgTarget,
    balanced,
  };
}

type SlugAt200 = {
  slugPressure: number;
  slugPillVol: number;
  strokesToPumpSlug: number;
  pillVolAtSpot: number;
  slugFits: boolean;
  slugFallOut: number;
  slugFallHeight: number;
  chaseWithSlug: number;
  slugPpgEquivalent: number;
  slugPsiEquivalent: number;
  slugApl: number;
  safevisionSlug: number;
  pressureDifferentialSlug: number;
};

/** Slug volume at 200 ft/min swab (Excel lock — do not retune). */
export function calcSlugAt200FtMin(caps: WellCaps, pill: NoDpPill, pressures: TripStatic): SlugAt200 {
  const {
    tripPressures,
    maxDynamicSbp,
    pressureGradient,
    overbalanceSlug,
    pumpDisp,
    currentMw,
    desiredEmw,
    safevisionNoSlug,
    anchorTvd,
  } = pressures;
  const { drillStringCap, drillStringVolAtSpot, casingCap, idDp } = caps;
  const { useTapered, tapered, totalPillVol, correctedChase } = pill;
  const swab200 = tripPressures.find((t) => t.speed === 200)?.dynamicPressure ?? maxDynamicSbp;
  const slugPressure = swab200 + overbalanceSlug;
  const slugPillVol = useTapered
    ? tapered.dpVolume
      ? (slugPressure / pressureGradient) * capBblFt(idDp)
      : (slugPressure / pressureGradient) * drillStringCap
    : (slugPressure / pressureGradient) * drillStringCap;
  const strokesToPumpSlug = safeDiv(slugPillVol, pumpDisp);
  const pillVolAtSpot = totalPillVol - slugPillVol;
  const slugFits = drillStringVolAtSpot > slugPillVol;
  const slugFallOut = slugFits ? 0 : round(slugPillVol - drillStringVolAtSpot, 0);
  const slugFallHeight = safeDiv(slugFallOut, casingCap);
  const chaseWithSlug = pillVolAtSpot + correctedChase;
  const slugPpgEquivalent = safeDiv(slugFallHeight * pressureGradient, 0.052 * anchorTvd);
  const slugPsiEquivalent = slugPpgEquivalent * 0.052 * anchorTvd;
  const safevisionSlug = safevisionNoSlug + (isNum(slugPpgEquivalent) ? slugPpgEquivalent : 0);
  const pressureDifferentialSlug = (desiredEmw - safevisionSlug) * 0.052 * anchorTvd;
  const slugApl = (safevisionSlug - currentMw) * 0.052 * anchorTvd;
  return {
    slugPressure,
    slugPillVol,
    strokesToPumpSlug,
    pillVolAtSpot,
    slugFits,
    slugFallOut,
    slugFallHeight,
    chaseWithSlug,
    slugPpgEquivalent,
    slugPsiEquivalent,
    slugApl,
    safevisionSlug,
    pressureDifferentialSlug,
  };
}
