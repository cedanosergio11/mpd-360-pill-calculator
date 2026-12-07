import { isNum } from "@/lib/utils";
import { dBbl, dEmw, dPsi } from "@/components/fmt";
import type { CalcResults, WellInputs } from "@/lib/calc/types";
import { asNum } from "@/lib/utils";

function Kpi({
  label,
  value,
  unit,
  warn,
  tone,
  note,
}: {
  label: string;
  value: string;
  unit?: string;
  warn?: boolean;
  tone?: "danger" | "caution";
  note?: string;
}) {
  const t = tone ?? (warn ? "danger" : undefined);
  const box =
    t === "danger"
      ? "border-destructive/50 bg-destructive/5"
      : t === "caution"
        ? "border-amber-500/40 bg-amber-500/10"
        : "border-border bg-card";
  const text =
    t === "danger" ? "text-destructive" : t === "caution" ? "text-amber-700 dark:text-amber-300" : "text-foreground";
  return (
    <div className={`min-w-0 rounded-xl border px-3.5 py-3 ${box}`}>
      <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground whitespace-nowrap">{label}</div>
      <div className={`mt-1 font-mono text-lg tabular-nums leading-none sm:text-xl ${text}`}>
        {value}
        {unit ? <span className="ml-1 text-[11px] font-sans font-medium text-muted-foreground">{unit}</span> : null}
      </div>
      {note ? <div className={`mt-1 text-[11px] leading-snug ${t ? text : "text-muted-foreground"}`}>{note}</div> : null}
    </div>
  );
}

export function KpiBar({ inputs, results }: { inputs: WellInputs; results: CalcResults }) {
  const withSlug = inputs.pillMode === "withSlug";
  const emw = asNum(inputs.desiredEmw);
  const bal = results.balancedWithDp;
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Kpi label="MASP" value={dPsi(results.masp)} unit="psi" warn={isNum(results.maxDynamicSbp) && isNum(results.masp) && results.maxDynamicSbp > results.masp} />
      <Kpi label="Total pill" value={dBbl(results.totalPillVol)} unit="bbl" />
      {withSlug ? (
        <Kpi label="Slug volume" value={dBbl(results.slugPillVol)} unit="bbl" />
      ) : isNum(results.bblBackfill) && results.bblBackfill > 0 ? (
        <Kpi label="KMW backfill" value={dBbl(results.bblBackfill)} unit="bbl" warn />
      ) : (
        <Kpi label="Chase" value={dBbl(results.correctedChase)} unit="bbl" />
      )}
      <Kpi
        label="Anchor ESD · balanced"
        value={dEmw(bal.anchorEsdPpg)}
        unit="ppge"
        tone={bal.belowTarget || bal.reachesSurface ? "danger" : bal.nearFit ? "caution" : undefined}
        note={
          bal.reachesSurface
            ? "Pill reaches surface"
            : bal.belowTarget
            ? `Below ${dEmw(emw)} target`
            : bal.nearFit
              ? `Within 0.2 of FIT ${dEmw(asNum(inputs.fit))}`
              : "U-tube, string open"
        }
      />
    </div>
  );
}
