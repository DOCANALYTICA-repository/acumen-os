import Link from "next/link";
import { db } from "@/lib/db";
import { computeLeaderboard, rankByRound, type LeaderboardRow } from "@/lib/scoring";
import { clearQualification, qualifyTopN, setPublished } from "@/app/actions/admin";
import { Badge, Card, PageHeader, cls, DownloadLink } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

type Search = Promise<{ preview?: string; count?: string; basis?: string }>;

const fmtW = (w: number) => `${+(w * 100).toFixed(1)}%`;

export default async function AdminResults({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const { rounds, rows, weightOf, countedRounds } = await computeLeaderboard();
  const quals = await db.qualification.findMany();
  const quizRound = rounds.find((r) => r.type === "QUIZ");

  // Cut-off preview: nothing is saved until the organiser presses "Apply this cut-off".
  const target = rounds.find((r) => r.id === sp.preview);
  const targetIdx = target ? rounds.indexOf(target) : -1;
  const count = Math.max(1, Math.floor(Number(sp.count) || 10));
  const basis = sp.basis === "overall" || rounds.some((r) => r.id === sp.basis) ? sp.basis! : targetIdx > 0 ? rounds[targetIdx - 1].id : "overall";
  const basisName = basis === "overall" ? "overall score so far" : rounds.find((r) => r.id === basis)?.name ?? "";
  const scoreOf = (row: LeaderboardRow) => (basis === "overall" ? row.overall : row.perRound[basis]);
  const ranked = basis === "overall" ? rows : rankByRound(rows, basis);
  const noScore = basis === "overall" ? [] : rows.filter((r) => r.perRound[basis] === null);
  const through = ranked.slice(0, count);
  const cut = [...ranked.slice(count), ...noScore];
  const cutoffScore = through.length ? scoreOf(through[through.length - 1]) : null;
  const firstCutScore = ranked[count] ? scoreOf(ranked[count]) : null;
  const tieAtLine = cutoffScore != null && firstCutScore != null && Math.abs(cutoffScore - firstCutScore) < 1e-9;

  return (
    <>
      <PageHeader
        title="Results & leaderboard"
        subtitle={countedRounds
          ? `Overall = weighted average of the ${countedRounds} round${countedRounds > 1 ? "s" : ""} reached so far: ${rounds.filter((r) => weightOf[r.id] > 0).map((r) => `R${r.order} ${fmtW(weightOf[r.id])}`).join(", ")}. Final weights (all 5 rounds): ${rounds.map((r) => r.weight).join(" / ")}; the rounds reached so far are rescaled to 100% as each new round goes live.`
          : `Overall = weighted average of the rounds reached so far (final weights ${rounds.map((r) => r.weight).join(" / ")}). No round is live or scored yet.`}
        actions={<div className="flex flex-wrap gap-2">
          {quizRound && <DownloadLink href={`/api/admin/export/guesstimate?round=${quizRound.id}`}>Round 1 answers CSV</DownloadLink>}
          <DownloadLink href="/api/admin/export/leaderboard">Export CSV</DownloadLink>
        </div>}
      />

      <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rounds.map((r, i) => {
          const qualified = quals.filter((q) => q.roundId === r.id).length;
          return (
            <Card key={r.id} title={r.name}>
              <form action={setPublished} className="mb-3 flex items-center justify-between gap-2">
                <input type="hidden" name="roundId" value={r.id} />
                <input type="hidden" name="publish" value={r.resultsPublished ? "0" : "1"} />
                <Badge tone={r.resultsPublished ? "green" : "gray"}>{r.resultsPublished ? "Results published" : "Results hidden"}</Badge>
                <SubmitButton variant="secondary" className="px-2 py-1 text-xs" confirm={r.resultsPublished ? "Hide results from teams?" : "Publish this round's scores to teams?"}>{r.resultsPublished ? "Unpublish" : "Publish"}</SubmitButton>
              </form>
              <p className="mb-3 text-xs text-muted">Weight in overall now: <strong className="text-ink">{fmtW(weightOf[r.id])}</strong></p>
              {i > 0 && (
                <div className="rounded-lg bg-surface p-3">
                  <div className="mb-2 text-xs font-medium text-muted">Cut-off into this round {r.restrictToQualified ? <Badge tone="blue">{qualified} qualified</Badge> : <Badge>open to all paid teams</Badge>}</div>
                  <form method="get" action="/admin/results#cutoff-preview" className="flex flex-wrap items-center gap-2 text-sm">
                    <input type="hidden" name="preview" value={r.id} />
                    Top <input type="number" name="count" min={1} defaultValue={target?.id === r.id ? count : qualified || 10} className={`${cls.input} w-16 py-1`} /> by
                    <select name="basis" className={`${cls.input} w-36 py-1`} defaultValue={target?.id === r.id ? basis : rounds[i - 1].id}>
                      <option value="overall">overall so far</option>
                      {rounds.slice(0, i).map((p) => <option key={p.id} value={p.id}>{p.name.replace(/ — .*/, "")}</option>)}
                    </select>
                    <button type="submit" className={`${cls.btn} ${cls.secondary} px-2 py-1 text-xs`}>Preview</button>
                  </form>
                  {r.restrictToQualified && (
                    <form action={clearQualification} className="mt-2"><input type="hidden" name="targetRoundId" value={r.id} /><SubmitButton variant="secondary" className="px-2 py-1 text-xs">Open to all</SubmitButton></form>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {target && targetIdx > 0 && (
        <div id="cutoff-preview" className="mb-6">
          <Card title={`Cut-off preview: ${target.name}`}>
            <p className="text-sm text-ink">
              Top <strong>{count}</strong> by <strong>{basisName}</strong>. <strong>{through.length}</strong> go through, <strong>{cut.length}</strong> are cut.
              {cutoffScore != null && <> Cut-off score: <strong className="tabular-nums">{cutoffScore.toFixed(2)}%</strong> (lowest score that goes through).</>}
              {firstCutScore != null && <> Highest score cut: <strong className="tabular-nums">{firstCutScore.toFixed(2)}%</strong>.</>}
            </p>
            {tieAtLine && (
              <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
                Tie at the cut-off line: the last team through and the first team cut both have {cutoffScore!.toFixed(2)}%. Change the number of teams so tied teams land on the same side.
              </p>
            )}
            <p className="mt-1 text-xs text-muted">Nothing is saved until you press Apply. Teams tied on the cut-off score are highlighted in red.</p>

            <div className="mt-4 grid gap-6 lg:grid-cols-2">
              <PreviewTable title={`Go through (${through.length})`} tone="text-emerald-700" rows={through} startRank={1} scoreOf={scoreOf} tieScore={tieAtLine ? cutoffScore : null} />
              <PreviewTable title={`Cut (${cut.length})`} tone="text-red-700" rows={cut} startRank={through.length + 1} scoreOf={scoreOf} tieScore={tieAtLine ? cutoffScore : null} />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <form action={qualifyTopN}>
                <input type="hidden" name="targetRoundId" value={target.id} />
                <input type="hidden" name="count" value={count} />
                <input type="hidden" name="basis" value={basis} />
                <SubmitButton confirm={`Let only these ${through.length} teams into ${target.name} and cut ${cut.length}? This replaces the current qualified list.`}>Apply this cut-off</SubmitButton>
              </form>
              <Link href="/admin/results" className={`${cls.btn} ${cls.secondary}`}>Close preview</Link>
            </div>
          </Card>
        </div>
      )}

      <Card title={`Leaderboard (${rows.length} teams)`}>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className={cls.th}>Rank</th><th className={cls.th}>Team</th><th className={cls.th}>Class</th>
                {rounds.map((r) => <th key={r.id} className={cls.th}>R{r.order} <span className="font-normal text-muted">{fmtW(weightOf[r.id])}</span></th>)}
                <th className={cls.th}>Overall</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.teamId} className="border-t border-line">
                  <td className={`${cls.td} font-semibold`}>{row.rank}</td>
                  <td className={cls.td}>{row.teamName}</td>
                  <td className={`${cls.td} text-xs text-muted`}>{row.college}</td>
                  {rounds.map((r) => {
                    const v = row.perRound[r.id];
                    const q = quals.some((x) => x.roundId === r.id && x.teamId === row.teamId);
                    return <td key={r.id} className={`${cls.td} tabular-nums`}>{v === null ? "—" : v.toFixed(1)}{r.restrictToQualified && q && <span title="Qualified" className="ml-1 text-emerald-600">●</span>}</td>;
                  })}
                  <td className={`${cls.td} font-semibold tabular-nums`}>{row.overall.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted">Scores are percentages of each round&apos;s max. % under each round = how much it counts in Overall right now. ● = qualified for that round. Disqualified teams are excluded.</p>
      </Card>
    </>
  );
}

function PreviewTable({ title, tone, rows, startRank, scoreOf, tieScore }: {
  title: string; tone: string; rows: LeaderboardRow[]; startRank: number;
  scoreOf: (r: LeaderboardRow) => number | null; tieScore: number | null;
}) {
  return (
    <div>
      <h3 className={`mb-2 text-sm font-semibold ${tone}`}>{title}</h3>
      {rows.length ? (
        <table className="w-full">
          <thead><tr><th className={cls.th}>#</th><th className={cls.th}>Team</th><th className={cls.th}>Class</th><th className={`${cls.th} text-right`}>Score</th></tr></thead>
          <tbody>
            {rows.map((row, i) => {
              const v = scoreOf(row);
              const tied = tieScore != null && v != null && Math.abs(v - tieScore) < 1e-9;
              return (
                <tr key={row.teamId} className={`border-t border-line ${tied ? "bg-red-50" : ""}`}>
                  <td className={`${cls.td} tabular-nums text-muted`}>{v == null ? "—" : startRank + i}</td>
                  <td className={cls.td}>{row.teamName}</td>
                  <td className={`${cls.td} text-xs text-muted`}>{row.college}</td>
                  <td className={`${cls.td} text-right tabular-nums`}>{v == null ? "no score" : `${v.toFixed(2)}%`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : <p className="text-sm text-muted">None.</p>}
    </div>
  );
}
