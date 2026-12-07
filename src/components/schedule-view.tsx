import type { CalcResults, ScheduleResult, WellInputs } from "@/lib/calc/types";
import { VERTICAL_PILL_NOTE } from "@/components/notes";
import { MIN_FLOW_UNSET_WARNING } from "@/lib/calc/apl-flow";
import { ScheduleSbpChart } from "@/components/schedule-chart";
import { formatNumber, isNum } from "@/lib/utils";
import { dBbl, dEmw, dFt, dPsi, dStk } from "@/components/fmt";

export function ScheduleView({
  inputs,
  results,
  schedule,
}: {
  inputs: WellInputs;
  results: CalcResults;
  schedule: ScheduleResult;
}) {
  const firstOverRow = schedule.firstTargetExceeded
    ? schedule.rows.find((r) => r.step === schedule.firstTargetExceeded?.step)
    : undefined;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Static stripping", dPsi(results.staticStrippingPressure), "psi"],
          ["Max dynamic SBP", dPsi(results.maxDynamicSbp), "psi"],
          ["Final pump volume", dBbl(schedule.finalVolume), "bbl"],
          ["Final strokes", dStk(schedule.finalStrokes), "stk"],
        ].map(([l, v, u]) => (
          <div key={l} className="rounded-xl border border-border bg-card px-3 py-3">
            <div className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">{l}</div>
            <div className="mt-1 font-mono text-lg tabular-nums">
              {v} <span className="text-xs text-muted-foreground">{u}</span>
            </div>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Trip speed pressure table</h3>
          <span className="text-[11px] text-muted-foreground">
            Auto: {results.selectedTripTable === "other" ? "custom" : `${results.selectedTripTable} in`}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              <tr>
                <th className="pb-2 font-medium">Speed</th>
                <th className="pb-2 font-medium">Swab AP</th>
                <th className="pb-2 font-medium">Swab</th>
                <th className="pb-2 font-medium">Dynamic SBP</th>
              </tr>
            </thead>
            <tbody>
              {results.tripPressures.map((row) => (
                <tr key={row.speed} className="border-t border-border/70">
                  <td className="py-1.5 font-mono tabular-nums">{row.speed} ft/min</td>
                  <td className="py-1.5 font-mono tabular-nums">{dEmw(row.ppge)} ppge</td>
                  <td className="py-1.5 font-mono tabular-nums">{dPsi(row.swabPressure)} psi</td>
                  <td className="py-1.5 font-mono tabular-nums">{dPsi(row.dynamicPressure)} psi</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Highlighted high speeds increase operational risk and are not recommended. Dynamic SBP = static
          stripping + swab.
        </p>
      </section>

      {schedule.rows.length ? <ScheduleSbpChart rows={schedule.rows} /> : null}

      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            {inputs.pillMode === "withSlug" ? "Standard Pill — With Slug" : "Standard Pill — No Slug"}
          </h3>
          <span className="text-[11px] text-muted-foreground">
            {schedule.rows.length
              ? `${schedule.rows.length} steps · ${inputs.sectionType} flow`
              : "Waiting for inputs"}
          </span>
        </div>
        <p className="mb-3 text-xs font-medium text-warn">{VERTICAL_PILL_NOTE}</p>
        {!results.minFlowSet ? (
          <div role="status" className="mb-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
            {MIN_FLOW_UNSET_WARNING}. Enter a minimum flow in Operational settings.
          </div>
        ) : null}
        {firstOverRow?.pillInPlace ? (
          <div role="status" className="mb-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
            {firstOverRow.note ?? "Pill in place, SBP 0."} At {Math.round(firstOverRow.flow)} gpm the anchor reads{" "}
            {dEmw(firstOverRow.anchorEmwPpg)} ppg
            {firstOverRow.fitMarginPpg !== null
              ? firstOverRow.fitMarginPpg < 0
                ? `, ${dEmw(-firstOverRow.fitMarginPpg)} over FIT.`
                : `, ${dEmw(firstOverRow.fitMarginPpg)} under FIT.`
              : "."}
            {firstOverRow.pumpsOffNote ? (
              <span className="mt-0.5 block text-muted-foreground">{firstOverRow.pumpsOffNote}</span>
            ) : null}
          </div>
        ) : null}
        {schedule.firstTargetExceeded && schedule.targetExceeded && !firstOverRow?.pillInPlace ? (
          <div role="alert" className="mb-3 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            Target exceeded from step {schedule.firstTargetExceeded.step} ({dPsi(schedule.firstTargetExceeded.psi)} psi at{" "}
            {Math.round(schedule.firstTargetExceeded.gpm)} gpm). Worst is {dPsi(schedule.targetExceeded.psi)} psi at{" "}
            {Math.round(schedule.targetExceeded.gpm)} gpm at step {schedule.targetExceeded.step}. Choke fully open: slow the
            pumps or re-check the plan before issuing.
          </div>
        ) : null}
        {schedule.firstBelowChokeFloor && schedule.belowChokeFloor ? (
          <div role="status" className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm text-warn">
            Required SBP below the {Math.round(schedule.firstBelowChokeFloor.floorPsi)} psi choke floor from step{" "}
            {schedule.firstBelowChokeFloor.step} ({Math.round(schedule.firstBelowChokeFloor.requiredPsi)} psi at{" "}
            {Math.round(schedule.firstBelowChokeFloor.gpm)} gpm). Lowest is {Math.round(schedule.belowChokeFloor.requiredPsi)} psi at{" "}
            {Math.round(schedule.belowChokeFloor.gpm)} gpm at step {schedule.belowChokeFloor.step}. The choke is outside its control range.
          </div>
        ) : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-xs">
            <thead className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              <tr>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">Step</th>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">SBP</th>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">Flow</th>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">Volume</th>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">Strokes</th>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">Density</th>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">Static SBP</th>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">APL</th>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">Req SBP</th>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">Anchor EMW</th>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">Per {asNumSafe(inputs.desiredResolution)} bbl</th>
                <th className="whitespace-nowrap pb-2 pr-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {schedule.rows.map((row) => (
                <tr key={row.step} className="border-t border-border/70">
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono tabular-nums">{row.step}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono tabular-nums">
                    {typeof row.sbp === "number" ? Math.round(row.sbp) : row.sbp}
                  </td>
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono tabular-nums">{Math.round(row.flow)}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono tabular-nums">{Math.round(row.volume)}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono tabular-nums">{Math.round(row.strokes)}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono tabular-nums">{dEmw(row.density)}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono tabular-nums">{Math.round(row.staticSbp)}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono tabular-nums">{Math.round(row.aplPsi)}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono tabular-nums">{Math.round(row.dynamicSbpRequired)}</td>
                  <td className={`whitespace-nowrap py-1.5 pr-3 font-mono tabular-nums ${marginTone(row.fitMarginPpg)}`}>
                    {dEmw(row.anchorEmwPpg)}
                    {row.fitMarginPpg !== null ? (
                      <span className="block text-[10px]">
                        {row.fitMarginPpg < 0
                          ? `${dEmw(-row.fitMarginPpg)} over FIT`
                          : `${dEmw(row.fitMarginPpg)} under FIT`}
                      </span>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap py-1.5 pr-3 font-mono tabular-nums">
                    {Math.round(row.resolutionPsi)} psi
                    <span className="block text-[10px] text-muted-foreground">{dFt(row.resolutionFt)} ft</span>
                  </td>
                  <td className="py-1.5 text-muted-foreground">
                    {row.pillInPlace && row.note ? (
                      <span className="block font-medium text-foreground">{row.note}</span>
                    ) : null}
                    {row.pumpsOffNote ? <span className="block">{row.pumpsOffNote}</span> : null}
                    {row.heldAtMinFlow ? (
                      <span className="block font-medium text-warn">
                        Held at {asNumSafe(inputs.minFlowGpm)} gpm minimum flow
                      </span>
                    ) : null}
                    {row.targetExceeded ? (
                      <span className="font-medium text-destructive">
                        Target exceeded by {dPsi(row.targetExceeded.psi)} psi at {Math.round(row.targetExceeded.gpm)} gpm
                        {row.activityNotes ? " · " : ""}
                      </span>
                    ) : null}
                    {row.belowChokeFloor ? (
                      <span className="font-medium text-warn">
                        Required SBP {Math.round(row.belowChokeFloor.requiredPsi)} psi, below {Math.round(row.belowChokeFloor.floorPsi)} psi choke floor
                        {row.activityNotes ? " · " : ""}
                      </span>
                    ) : null}
                    {row.activityNotes}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Each row's flow is solved to hold required SBP at the 50 psi choke floor, capped at max flow. APL scales
          with flow as q^{results.assumptions.aplFlowExponent} (assumed exponent, not a friction model). "Per{" "}
          {asNumSafe(inputs.desiredResolution)} bbl" is the static SBP drop of one step at the current pill top.
        </p>
      </section>
    </div>
  );
}

function marginTone(m: number | null): string {
  if (m === null) return "";
  if (m < 0) return "text-destructive";
  if (m <= 0.2) return "text-warn";
  return "";
}

function asNumSafe(v: number | ""): number | string {
  return typeof v === "number" ? v : "—";
}
