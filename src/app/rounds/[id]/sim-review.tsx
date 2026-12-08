"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { money, num, pct, roleOf, type VentureResult } from "@/lib/sim/model";
import { Badge } from "@/components/ui";
import type { WorkspaceData } from "./sim-workspace";

type Tone = "up" | "down" | "flat";

function Delta({ now, before, fmt, invert = false }: { now: number; before: number | undefined; fmt: (v: number) => string; invert?: boolean }) {
  if (before === undefined) return null;
  const diff = now - before;
  const tone: Tone = Math.abs(diff) < 1e-9 ? "flat" : (diff > 0) !== invert ? "up" : "down";
  const Icon = tone === "flat" ? Minus : diff > 0 ? ArrowUpRight : ArrowDownRight;
  const color = tone === "up" ? "text-emerald-700" : tone === "down" ? "text-red-600" : "text-muted";
  return <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${color}`}><Icon className="h-3.5 w-3.5" />{diff > 0 ? "+" : diff < 0 ? "−" : ""}{fmt(Math.abs(diff))}</span>;
}

function Tile({ label, value, delta, accent }: { label: string; value: string; delta?: React.ReactNode; accent: string }) {
  return (
    <div className={`rounded-2xl border-t-4 bg-white/90 p-4 shadow-soft ${accent}`}>
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums text-ink">{value}</div>
      <div className="mt-0.5 min-h-4">{delta}</div>
    </div>
  );
}

function Bar({ label, value, before }: { label: string; value: number; before?: number }) {
  return (
    <div>
      <div className="flex justify-between text-xs"><span className="text-muted">{label}</span><span className="font-semibold tabular-nums text-ink">{Math.round(value)} <Delta now={value} before={before} fmt={(v) => String(Math.round(v))} /></span></div>
      <div className="mt-1 h-2 rounded-full bg-line/60"><div className="h-2 rounded-full bg-gradient-to-r from-sky-500 to-indigo-500" style={{ width: `${Math.max(2, Math.min(100, value))}%` }} /></div>
    </div>
  );
}

const COSTS: [keyof VentureResult["costs"], string][] = [
  ["production", "Production"], ["contractInputs", "Inputs (deals)"], ["spotInputs", "Inputs (outside suppliers)"], ["fixed", "Fixed costs"],
  ["levers", "Spending levers"], ["deals", "Deal fees"], ["holding", "Unsold stock"], ["interest", "Bank interest"], ["penalties", "Penalties"], ["research", "Research"],
];

/** Everything that mattered in one processed year, for the break between years and for looking back. */
export function YearInReview({ data, opensIn }: { data: WorkspaceData; opensIn: string | null }) {
  const { history, marketHistory, cfg, me } = data;
  const [year, setYear] = useState(history[history.length - 1]?.cycle ?? 1);
  const r = history.find((h) => h.cycle === year);
  if (!r) return <p className="text-sm text-muted">The year in review appears once year 1 has been processed.</p>;
  const prev = history.find((h) => h.cycle === year - 1);
  const m = marketHistory.find((x) => x.cycle === year);
  const mPrev = marketHistory.find((x) => x.cycle === year - 1);
  const role = roleOf(cfg, me.roleKey);
  const events = data.events.filter((e) => e.cycle === year);
  const latest = year === history[history.length - 1].cycle;
  const fillRate = r.demand > 0 ? Math.min(1, r.endSales / r.demand) : 1;
  const costRows = COSTS.map(([k, label]) => [label, r.costs[k]] as const).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]);
  const totalCost = costRows.reduce((a, [, v]) => a + v, 0);
  const rivals = latest
    ? data.ventures.filter((v) => v.roleKey === me.roleKey && v.last).sort((a, b) => b.last!.marketShare - a.last!.marketShare)
    : [];
  const deals = data.contracts.filter((c) => (c.sellerId === me.id || c.buyerId === me.id) && (c.status === "ACTIVE" || c.status === "COMPLETED") && c.startCycle <= year && c.startCycle + c.cycles - 1 >= year);
  const segment = m?.roles?.[me.roleKey];

  return (
    <div className="space-y-6">
      {r.emergencyLoan > 0 && <DistressAlert data={data} years={[year]} />}
      <div className="overflow-hidden rounded-3xl bg-gradient-to-r from-blue-700 via-indigo-600 to-violet-600 p-6 text-white shadow-glass-lg">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-widest text-white/75">Year in review</div>
            <h2 className="text-3xl font-bold">{cfg.cycleNames[year - 1] ?? `Year ${year}`}</h2>
            <p className="mt-1 text-sm text-white/85">{me.state?.companyName || role?.name}{r.autoCarried ? (year === 1 ? " · no decision was saved, so the standard plan was used" : " · no decision was saved, so last year's plan carried forward") : ""}</p>
          </div>
          {opensIn && (
            <div className="rounded-2xl bg-white/15 px-4 py-2 text-right backdrop-blur">
              <div className="text-xs text-white/80">Next decisions open in</div>
              <div className="font-mono text-3xl font-bold tabular-nums">{opensIn}</div>
            </div>
          )}
        </div>
        {history.length > 1 && (
          <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Pick a year">
            {history.map((h) => (
              <button key={h.cycle} type="button" role="tab" aria-selected={h.cycle === year} onClick={() => setYear(h.cycle)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${h.cycle === year ? "bg-white text-indigo-700" : "bg-white/15 text-white hover:bg-white/25"}`}>Year {h.cycle}</button>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Revenue" value={money(r.revenue)} delta={<Delta now={r.revenue} before={prev?.revenue} fmt={(v) => money(v)} />} accent="border-sky-500" />
        <Tile label="Net profit" value={money(r.profit)} delta={<Delta now={r.profit} before={prev?.profit} fmt={(v) => money(v)} />} accent={r.profit >= 0 ? "border-emerald-500" : "border-red-500"} />
        <Tile label="Market share" value={pct(r.marketShare)} delta={<Delta now={r.marketShare * 100} before={prev ? prev.marketShare * 100 : undefined} fmt={(v) => `${v.toFixed(1)} pts`} />} accent="border-indigo-500" />
        <Tile label="Units sold" value={num(r.endSales + r.contractSales)} delta={<span className="text-xs text-muted">{r.contractSales > 0 ? `${num(r.endSales)} to customers + ${num(r.contractSales)} under contracts · ` : ""}{pct(fillRate, 0)} of customer demand met</span>} accent="border-violet-500" />
        <Tile label="Cash at year end" value={money(r.cash)} delta={<Delta now={r.cash} before={prev?.cash} fmt={(v) => money(v)} />} accent="border-amber-500" />
        <Tile label="Bank debt" value={money(r.debt)} delta={<Delta now={r.debt} before={prev?.debt} fmt={(v) => money(v)} invert />} accent="border-rose-500" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="glass rounded-3xl p-5">
          <h3 className="mb-3 text-sm font-semibold text-ink">Company health</h3>
          <div className="space-y-3">
            <Bar label="Technology" value={r.tech} before={prev?.tech} />
            <Bar label="Brand" value={r.brand} before={prev?.brand} />
            <Bar label="Customer satisfaction" value={r.customerSat} before={prev?.customerSat} />
            <Bar label="Employee satisfaction" value={r.employeeSat} before={prev?.employeeSat} />
            <Bar label="Contract reliability" value={r.reliability * 100} before={prev ? prev.reliability * 100 : undefined} />
          </div>
          <p className="mt-3 text-xs text-muted">50 is the industry standard.</p>
        </section>

        <section className="glass rounded-3xl p-5">
          <h3 className="mb-3 text-sm font-semibold text-ink">Where the money went</h3>
          <ul className="space-y-2 text-sm">
            {costRows.map(([label, v]) => (
              <li key={label}>
                <div className="flex justify-between"><span className="text-ink/80">{label}</span><span className="font-semibold tabular-nums">{money(v)}</span></div>
                <div className="mt-1 h-1.5 rounded-full bg-line/60"><div className="h-1.5 rounded-full bg-amber-400" style={{ width: `${totalCost ? (v / totalCost) * 100 : 0}%` }} /></div>
              </li>
            ))}
          </ul>
          <div className="mt-3 border-t border-line pt-2 text-sm">
            {r.dealIncome > 0 && <div className="flex justify-between"><span className="text-muted">Deal income</span><span className="font-semibold tabular-nums text-emerald-700">+{money(r.dealIncome)}</span></div>}
            <div className="flex justify-between"><span className="text-muted">Tax</span><span className="font-semibold tabular-nums">{money(r.tax)}</span></div>
            {r.emergencyLoan > 0 && <div className="flex justify-between"><span className="text-red-700">Emergency loan drawn</span><span className="font-semibold tabular-nums text-red-700">{money(r.emergencyLoan)}</span></div>}
          </div>
        </section>

        <section className="glass rounded-3xl p-5">
          <h3 className="mb-3 text-sm font-semibold text-ink">The economy</h3>
          {m ? (
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              <dt className="text-muted">GDP growth</dt><dd className="text-right font-semibold">{m.gdpGrowth}% <Delta now={m.gdpGrowth} before={mPrev?.gdpGrowth} fmt={(v) => v.toFixed(1)} /></dd>
              <dt className="text-muted">Inflation</dt><dd className="text-right font-semibold">{m.inflation}% <Delta now={m.inflation} before={mPrev?.inflation} fmt={(v) => v.toFixed(1)} invert /></dd>
              <dt className="text-muted">Interest rate</dt><dd className="text-right font-semibold">{m.interestRate}% <Delta now={m.interestRate} before={mPrev?.interestRate} fmt={(v) => v.toFixed(1)} invert /></dd>
              <dt className="text-muted">Confidence</dt><dd className="text-right font-semibold">{m.confidence.toFixed(2)} <Delta now={m.confidence} before={mPrev?.confidence} fmt={(v) => v.toFixed(2)} /></dd>
              <dt className="text-muted">EV adoption</dt><dd className="text-right font-semibold">{m.adoption.toFixed(2)} <Delta now={m.adoption} before={mPrev?.adoption} fmt={(v) => v.toFixed(2)} /></dd>
              {segment && <><dt className="text-muted">Your market</dt><dd className="text-right font-semibold">{num(segment.demand)} units</dd></>}
              {segment && <><dt className="text-muted">Avg market price</dt><dd className="text-right font-semibold">{money(segment.avgPrice, false)}</dd></>}
              <dt className="text-muted">Your price</dt><dd className="text-right font-semibold">{money(r.price, false)}</dd>
            </dl>
          ) : <p className="text-sm text-muted">No economy data for this year.</p>}
          {events.length > 0 && (
            <ul className="mt-4 space-y-2 border-t border-line pt-3 text-sm">
              {events.map((e) => <li key={e.id}><Badge tone="amber">Event</Badge> <strong>{e.title}.</strong> <span className="text-ink/80">{e.description}</span></li>)}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="glass rounded-3xl p-5">
          <h3 className="mb-3 text-sm font-semibold text-ink">What happened</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink/80">
            {r.notes.length ? r.notes.map((n, i) => <li key={i}>{n}</li>) : <li>A quiet year: no shortages, penalties or surprises.</li>}
            {deals.length > 0 && <li>{deals.length} deal{deals.length === 1 ? "" : "s"} running this year{r.contractSales ? `, ${num(r.contractSales)} units delivered to other companies` : ""}.</li>}
          </ul>
        </section>
        {latest && rivals.length > 0 && (
          <section className="glass rounded-3xl p-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">Your market: {role?.name}</h3>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-muted"><th className="py-1">Company</th><th className="py-1 text-right">Price</th><th className="py-1 text-right">Sold</th><th className="py-1 text-right">Share</th></tr></thead>
              <tbody>
                {rivals.map((v, i) => (
                  <tr key={v.id} className={`border-t border-line ${v.isMe ? "bg-sky-50/70 font-semibold" : ""}`}>
                    <td className="py-1.5">{i + 1}. {v.companyName || v.teamName}{v.isMe ? " (you)" : ""}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(v.last!.price, false)}</td>
                    <td className="py-1.5 text-right tabular-nums">{num(v.last!.endSales)}</td>
                    <td className="py-1.5 text-right tabular-nums">{pct(v.last!.marketShare)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted">Shares include the simulated incumbent competitors.</p>
          </section>
        )}
      </div>
    </div>
  );
}

/** Red warning shown on the Overview and Year in review whenever the company needed an emergency bank loan. */
export function DistressAlert({ data, years }: { data: WorkspaceData; years: number[] }) {
  const { cfg, history } = data;
  const lastYear = years[years.length - 1];
  const r = history.find((h) => h.cycle === lastYear);
  return (
    <div role="alert" className="rounded-2xl border-2 border-red-400 bg-red-50 px-5 py-4 text-sm text-red-900">
      <div className="text-base font-bold">⚠ Financial distress{years.length > 1 ? ` in ${years.length} years (${years.map((y) => `Year ${y}`).join(", ")})` : ` in Year ${lastYear}`}</div>
      {r && <p className="mt-1">In Year {lastYear} your cash ran out, so the bank automatically lent you <strong>{money(r.emergencyLoan)}</strong> with a {cfg.emergencyFeePct}% fee, added to your bank debt. Check that your cash covers your costs and spending this year.</p>}
    </div>
  );
}
