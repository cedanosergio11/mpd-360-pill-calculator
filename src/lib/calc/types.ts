export type SectionType = "Production" | "Intermediate";
export type PillMode = "noSlug" | "withSlug";
export type ProcedureKind =
  | "standard"
  | "tapered"
  | "cement"
  | "steel"
  | "stage1";

export interface WellInputs {
  wellName: string;
  client: string;
  date: string;
  producedBy: string;
  sectionType: SectionType;
  pillMode: PillMode;

  currentDepthMd: number | "";
  anchorMd: number | "";
  anchorTvd: number | "";
  casingMd: number | "";
  casingTvd: number | "";
  spotMd: number | "";
  spotTvd: number | "";
  openHoleDia: number | "";
  odDp: number | "";
  idDp: number | "";
  idCasing: number | "";

  desiredEmw: number | "";
  currentMw: number | "";
  kmw: number | "";
  pumpDisp: number | "";
  sbpConnection: number | "";
  fit: number | "";
  maxFlowRate: number | "";

  desiredResolution: number | "";
  initialFlowRate: number | "";
  /** Minimum circulation rate (gpm). Empty or 0 means no clamp. */
  minFlowGpm: number | "";
  overbalanceSlug: number | "";
  safevisionNoSlug: number | "";
  topSlugBbl: number | "";

  taperedOn: boolean;
  casingIdLarger: number | "";
  casingShoeMdLarger: number | "";
  linerId: number | "";
  linerHangerMd: number | "";
  linerShoeMd: number | "";
  odDp1: number | "";
  idDp1: number | "";
  lengthDp1: number | "";
  odDp2: number | "";
  idDp2: number | "";

  cementDesiredEsd: number | "";
  newCasingOd: number | "";
  newCasingId: number | "";
  cementMw: number | "";
  tdDepth: number | "";

  customSwab: number[];
}

export interface TripPressure {
  speed: number;
  ppge: number;
  swabPressure: number;
  dynamicPressure: number;
}

export interface CementResults {
  staticPressure: number;
  annularCapacity: number;
  openHoleCapacity: number;
  casingStringCapacity: number;
  openHoleToBoc: number;
  bocToShoe: number;
  requiredPillHeight: number;
  requiredCementPillVol: number;
  totalCasingStringVol: number;
  chaseToTd: number;
  chaseExitCasing: number;
  chaseBocToShoe: number;
  chaseBocShoePlusPill: number;
  totalChase: number;
  topOfPill: number;
}

export interface TaperedResults {
  lengthDp2: number;
  openHoleLength: number;
  linerLength: number;
  totalPillVol: number;
  pillNeededAnnulus: number;
  dpVolume: number;
  mudInAnnulusAfterPumping: number;
  additionalChase: number;
  mudInDp: number;
}

/**
 * Balanced state with DP in the hole: "Balanced after U-tube (string open)". Condition: the
 * string is open, so the KMW column in the string and in the annulus settle to the same height
 * and the pill volume is conserved. Pill interval assumed vertical (TVD = MD).
 */
export interface BalancedWithDp {
  /** UI label for this state. */
  label: "Balanced after U-tube (string open)";
  /** Pill column height, ft (same in annulus and string). */
  heightFt: number;
  /** Top of the pill, ft MD (spot depth minus height; 0 when it reaches surface). */
  topMdFt: number;
  /** True when the balanced pill reaches surface (topMdFt clamped to 0). */
  reachesSurface: boolean;
  /** ESD at the anchor with the pill balanced, ppge. */
  anchorEsdPpg: number;
  /** anchorEsdPpg minus desired EMW, ppge. Over target alone is not a warning. */
  vsTargetPpg: number;
  /** Anchor ESD is under the target EMW (underbalanced direction): tint red. */
  belowTarget: boolean;
  /**
   * True when anchor ESD >= FIT − 0.2 ppg, including when ESD is above the FIT.
   * Null when no FIT is entered. The FIT is the `fit` input, never a constant.
   * Tint amber (being over FIT is still nearFit; reachesSurface is a separate hard warning).
   */
  nearFit: boolean | null;
  /** KMW that moves from the string into the annulus to reach this state, bbl. */
  dumpBbl: number;
  /** KMW left in the string in this state, bbl. */
  remainingKmwInDp: number;
}

export interface CalcAssumptions {
  /**
   * Exponent n in APL(q) = APL_anchor × (q / q_anchor)^n.
   * Used because the spotting engine has no annular-friction model vs flow.
   * Not measured on this well. Show it on screen.
   */
  aplFlowExponent: number;
}

export interface CalcResults {
  assumptions: CalcAssumptions;
  /** True when minFlowGpm is a number (including 0). False when blank. */
  minFlowSet: boolean;

  masp: number;
  initialApl: number;
  initialAplAnchor: number;
  drillStringCap: number;
  drillStringVolAtSpot: number;
  casingCap: number;
  casingVolAtSpot: number;
  annularCap: number;
  annularBelowShoe: number;
  annularAtSpot: number;
  openHoleCap: number;
  heightPillNoDp: number;
  totalPillVol: number;
  drillStringOpenHole: number;
  volumeBelowShoe: number;
  requiredVolAnnulus: number;
  correctedPillVol: number;
  calculatedChase: number;
  correctedChase: number;
  finalKwm: number;
  spottedKmwVol: number;
  kmwRoomWithPipe: number;
  minHeightPillWithDp: number;
  minHeightWithDp: number;
  balancedAdditionalPsi: number;
  addPpgCsg: number;
  addPpgTarget: number;
  balancedEsdCasing: number;
  esdCasingNoDp: number;
  anchorPointEsd: number;
  equalizeDumpBbl: number;
  remainingKmwInDp: number;
  airCapTopMd: number;
  resolutionHeightGain: number;
  resolutionPressureGain: number;
  pressureDifferential: number;
  pressureDifferentialSlug: number;
  staticStrippingPressure: number;
  maxDynamicSbp: number;
  maxSwabPressure: number;
  selectedTripTable: "6.75" | "7.875" | "8.5" | "other";
  tripPressures: TripPressure[];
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
  correctedSlugPill: number;
  totalPillVolAtSpotNoSlug: number;
  totalPillVolAtSpotWithSlug: number;
  topOfPillWithDp: number | "Surface";
  /** Primary with-DP result. `topOfPillWithDp`, `minHeightWithDp`, `anchorPointEsd` etc. come from this. */
  balancedWithDp: BalancedWithDp;
  topOfPillNoDp: number;
  drillStringPillHeight: number;
  topOfPillInsideDp: number;
  kwmPlusChase: number;
  deltaSpotBackfill: number;
  bblBackfill: number;
  safevisionSlug: number;
  cement: CementResults;
  tapered: TaperedResults;
  procedurePossible: boolean;
  errorReason: string | null;
  /** Set when a depth is past TD or the pill/anchor is past the bit. Null on a normal calc. */
  depthBlock: DepthBlock | null;
}

/** Dynamic SBP cannot hold the target even with the choke open. */
export interface TargetExceeded {
  /** psi above target with the choke fully open (required SBP below 0). */
  psi: number;
  /** Flow rate of that step, gpm. */
  gpm: number;
}

/** Required dynamic SBP is still positive but below the choke control floor. */
export interface BelowChokeFloor {
  /** Required dynamic SBP, psi, in [0, floorPsi). */
  requiredPsi: number;
  /** Choke control floor, psi (`CHOKE_CONTROL_FLOOR_PSI`). */
  floorPsi: number;
  /** Flow rate of that step, gpm. */
  gpm: number;
}

export interface ScheduleRow {
  step: number;
  /** Required dynamic SBP = static SBP − APL at this row's flow, psi. Negative means target exceeded. */
  dynamicSbpRequired: number;
  /** Annular pressure loss at this row's flow, psi. */
  aplPsi: number;
  /** Set when dynamicSbpRequired < 0: "target exceeded by psi at gpm". */
  targetExceeded: TargetExceeded | null;
  /** Set when 0 <= dynamicSbpRequired < floor: choke is out of its control range but not fully open. */
  belowChokeFloor: BelowChokeFloor | null;
  sbp: number | "Open Choke";
  flow: number;
  volume: number;
  strokes: number;
  density: number;
  staticSbp: number;
  activityNotes: string;
  hiddenSbp: number;
  /** Dynamic anchor EMW (ppg) at this row's flow: target + overshoot / (0.052 × anchor TVD). */
  anchorEmwPpg: number;
  /** FIT − anchorEmwPpg (ppg), or null when there is no FIT input. */
  fitMarginPpg: number | null;
  /** True when static SBP is 0: the annulus pill is in place. */
  pillInPlace: boolean;
  /** MPGenie pill-in-place label, or null. */
  note: string | null;
  /** True when the solved flow was below minFlowGpm and the row is running at the minimum. */
  heldAtMinFlow: boolean;
  /** Pressure drop (psi) of one desired-resolution increment at the current pill top. */
  resolutionPsi: number;
  /** Height (ft) of one desired-resolution increment at the current pill top. */
  resolutionFt: number;
  /** Static anchor EMW (ppg) with pumps off, or null when this is not the pill-in-place row. */
  pumpsOffAnchorEmwPpg: number | null;
  /** "Pumps off: SBP 0, anchor 16.50 static", or null when this is not the pill-in-place row. */
  pumpsOffNote: string | null;
}

export interface ScheduleResult {
  rows: ScheduleRow[];
  /** Worst over-target row (largest psi) with its step, or null. Banner may use first or worst. */
  targetExceeded: (TargetExceeded & { step: number }) | null;
  /** First over-target row (lowest step number) with its step, or null. */
  firstTargetExceeded: (TargetExceeded & { step: number }) | null;
  /** Worst below-floor row (lowest requiredPsi) with its step, or null. */
  belowChokeFloor: (BelowChokeFloor & { step: number }) | null;
  /** First below-floor row (lowest step number) with its step, or null. */
  firstBelowChokeFloor: (BelowChokeFloor & { step: number }) | null;
  mode: PillMode;
  heavyVolume: number;
  finalVolume: number;
  finalStrokes: number;
}

export interface SteelRow {
  bitDepth: number;
  interfaceDepth: number;
  tripSpeed: number;
  surgePpg: number;
  emwStatic: number;
  emwDynamic: number;
  emwShoeStatic: number;
  sbpStatic: number;
  sbpDynamic: number;
  comment: string;
}

export interface WarningItem {
  level: "error" | "warn" | "info" | "ok";
  text: string;
}

/** One depth that failed a limit. Display data only — the engine does not round it. */
export interface DepthField {
  label: string;
  value: number;
  limit: number;
  /** TD or bit MD. */
  limitLabel: string;
}

/** Calc is blocked. `fields` is the list to show instead of empty tables. */
export interface DepthBlock {
  code: "DEPTH_BEYOND_TD";
  fields: DepthField[];
}
