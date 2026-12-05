"use client";

import { Minus, Plus } from "lucide-react";
import { money } from "@/lib/sim/model";

/** Spending presets, as multiples of the industry-standard spend for one lever. */
const PRESETS = [
  { label: "None", x: 0 },
  { label: "Lean", x: 0.5 },
  { label: "Standard", x: 1 },
  { label: "Push", x: 1.5 },
  { label: "All in", x: 2.5 },
] as const;

function intensity(x: number) {
  if (x <= 0.05) return { label: "Nothing", tone: "bg-slate-300", text: "text-slate-600" };
  if (x < 0.75) return { label: "Below standard", tone: "bg-amber-400", text: "text-amber-700" };
  if (x < 1.25) return { label: "Industry standard", tone: "bg-sky-500", text: "text-sky-700" };
  if (x < 2) return { label: "Above standard", tone: "bg-indigo-500", text: "text-indigo-700" };
  return { label: "Heavy (returns flatten)", tone: "bg-violet-600", text: "text-violet-700" };
}

/**
 * One spending lever as a slider with presets and +/- steps. The number stays editable for exact amounts, and the
 * value is posted under `name` like a plain input, so the server action is unchanged.
 */
export function LeverControl({
  name, label, hint, value, standard, disabled, onChange,
}: { name: string; label: string; hint: string; value: number; standard: number; disabled: boolean; onChange: (v: number) => void }) {
  const max = Math.max(standard * 3, value);
  const step = Math.max(500, Math.round(standard / 10 / 500) * 500);
  const x = standard > 0 ? value / standard : 0;
  const level = intensity(x);
  const set = (v: number) => onChange(Math.max(0, Math.round(v)));
  const fill = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const stdAt = max > 0 ? Math.min(100, (standard / max) * 100) : 0;

  return (
    <div className="rounded-2xl border border-line bg-white/80 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-ink">{label}</div>
          <div className={`text-xs font-medium ${level.text}`}>{level.label}{standard > 0 ? ` · ${x.toFixed(1)}× standard` : ""}</div>
        </div>
        <div className="text-right text-lg font-bold tabular-nums text-ink">{money(value)}</div>
      </div>

      <div className="relative mt-3">
        {/* Track with a marker at the industry standard */}
        <div className="pointer-events-none absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-line/70">
          <div className={`h-2 rounded-full ${level.tone}`} style={{ width: `${fill}%` }} />
        </div>
        <div className="pointer-events-none absolute top-1/2 h-4 w-0.5 -translate-y-1/2 rounded bg-ink/40" style={{ left: `${stdAt}%` }} title="Industry standard" />
        <input
          type="range"
          min={0}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => set(Number(e.target.value))}
          aria-label={`${label} spend`}
          className="lever-range relative z-10 w-full"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <button type="button" disabled={disabled} onClick={() => set(value - step)} className="grid h-8 w-8 place-items-center rounded-full border border-line bg-white text-ink hover:bg-surface disabled:opacity-40" aria-label={`Less ${label}`}><Minus className="h-4 w-4" /></button>
        {PRESETS.map((p) => {
          const active = Math.abs(value - standard * p.x) < step / 2;
          return (
            <button key={p.label} type="button" disabled={disabled} onClick={() => set(standard * p.x)}
              className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-40 ${active ? "bg-brand text-white" : "bg-sky-50 text-sky-800 hover:bg-sky-100"}`}>
              {p.label}
            </button>
          );
        })}
        <button type="button" disabled={disabled} onClick={() => set(value + step)} className="grid h-8 w-8 place-items-center rounded-full border border-line bg-white text-ink hover:bg-surface disabled:opacity-40" aria-label={`More ${label}`}><Plus className="h-4 w-4" /></button>
        <input
          name={name}
          type="number"
          min={0}
          step="any"
          value={value}
          disabled={disabled}
          onChange={(e) => set(Number(e.target.value) || 0)}
          aria-label={`${label} exact amount in rupees`}
          className="ml-auto w-28 rounded-xl border border-line bg-white px-2 py-1 text-right text-sm tabular-nums"
        />
      </div>
      <p className="mt-2 text-xs text-muted">{hint}</p>
    </div>
  );
}

/** Number field with a slider underneath (price, production, capacity). Posts under `name`. */
export function SliderField({
  name, label, value, min, max, step = 1, disabled, onChange, format, help,
}: { name: string; label: string; value: number; min: number; max: number; step?: number; disabled: boolean; onChange: (v: number) => void; format: (v: number) => string; help?: React.ReactNode }) {
  const top = Math.max(max, value);
  return (
    <div className="block">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-ink">{label}</span>
        <span className="text-base font-bold tabular-nums text-ink">{format(value)}</span>
      </div>
      <input type="range" min={min} max={top} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} className="lever-range mt-2 w-full" />
      <div className="mt-1 flex items-center gap-2">
        <input name={name} type="number" min={min} step="any" value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value) || 0)}
          aria-label={`${label} exact value`} className="w-32 rounded-xl border border-line bg-white px-2 py-1 text-sm tabular-nums" />
        {help && <span className="text-xs text-muted">{help}</span>}
      </div>
    </div>
  );
}
