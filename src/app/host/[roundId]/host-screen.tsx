"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Eye, EyeOff, Lightbulb, Lock, Maximize2, Pause, Play, Plus, Timer, Users } from "lucide-react";
import { fmtNumber, fmtVariance, GUESS_TIERS, SCORING_LINE, WARNING_LABEL, type HostState, type LiveResult } from "@/lib/live-quiz-types";
import { fmtClock, postLive, useCountdown, useCountdownBeeps, useLivePoll } from "@/components/live-quiz-ui";
import { SoundCheck, useSoundUnlock } from "@/components/sound";
import { askConfirm } from "@/components/confirm";
import { cls } from "@/components/ui";

/** Projector view for the guesstimate round. The host moves everyone between questions, forwards or back. */
export function HostScreen({ roundId, roundName, roundOrder, initial }: { roundId: string; roundName: string; roundOrder: number; initial: HostState }) {
  const { state: s, error, refetch } = useLivePoll<HostState>(`/api/live/${roundId}?view=host`, initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const [showSheet, setShowSheet] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [showWarnings, setShowWarnings] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);
  // Hint: shows by itself once the clock reaches s.hintAtSeconds left; the host's button overrides that either way.
  const [hintOverride, setHintOverride] = useState<boolean | null>(null);
  // Each question starts hidden: the answer, variances and hint show only when the host reveals them (or the hint's time comes).
  useEffect(() => { setReveal(false); setHintOverride(null); }, [s.index]);
  const hint = s.question?.hint ?? "";
  const totalWarnings = s.warnings.reduce((a, w) => a + w.count, 0);
  useSoundUnlock();
  const clock = useCountdown(s.timer, s.serverNow);
  useCountdownBeeps(s.phase === "QUESTION" ? clock : null, s.index);
  const hintDue = !!hint && s.hintAtSeconds > 0 && !!clock && clock.left <= s.hintAtSeconds;
  const showHint = !!hint && (hintOverride ?? hintDue);
  const [hintAt, setHintAt] = useState(String(s.hintAtSeconds));
  useEffect(() => setHintAt(String(s.hintAtSeconds)), [s.hintAtSeconds]);
  const hintAtValue = Number(hintAt);
  const hintAtValid = hintAt.trim() !== "" && Number.isInteger(hintAtValue) && hintAtValue >= 0 && hintAtValue <= 3600;
  const [secs, setSecs] = useState(String(s.questionSeconds));
  useEffect(() => setSecs(String(s.questionSeconds)), [s.questionSeconds]);
  const secsValue = Number(secs);
  const secsValid = secs.trim() !== "" && Number.isInteger(secsValue) && secsValue >= 0 && secsValue <= 3600;

  const run = useCallback(
    async (command: string, index: number, confirmText?: string) => {
      if (busy) return;
      if (confirmText && !(await askConfirm(confirmText, { danger: command === "reset" }))) return;
      setBusy(true);
      setMsg(null);
      try {
        const r: LiveResult | null = await postLive(roundId, { command, index });
        if (r && !r.ok) setMsg(r.error);
        await refetch();
      } finally {
        setBusy(false);
      }
    },
    [busy, refetch, roundId],
  );

  const canPrev = s.phase === "QUESTION" && s.index > 0;
  const canNext = (s.phase === "QUESTION" && s.index + 1 < s.total) || s.phase === "LOBBY";
  const go = useCallback((delta: number) => run("goto", s.phase === "LOBBY" ? 0 : s.index + delta), [run, s.phase, s.index]);

  // ← / → (or a presentation clicker) move between questions.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea,select,button")) return;
      if ((e.key === "ArrowRight" || e.key === "PageDown") && canNext) { e.preventDefault(); void go(1); }
      if ((e.key === "ArrowLeft" || e.key === "PageUp") && canPrev) { e.preventDefault(); void go(-1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canNext, canPrev, go]);

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-10rem)] max-w-7xl flex-col px-4 pb-6">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted">Guesstimate host</div>
          <h1 className="truncate text-xl font-bold text-ink">{roundName}</h1>
        </div>
        {s.phase === "QUESTION" && <span className="rounded-full bg-white/80 px-3 py-1 text-sm font-semibold text-ink shadow-soft">Question {s.index + 1} / {s.total}</span>}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1 text-sm font-semibold text-ink shadow-soft"><Users className="h-4 w-4" /> {s.teams.length} teams</span>
        <button type="button" onClick={() => setShowWarnings((v) => !v)} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold shadow-soft ${totalWarnings ? "bg-red-600 text-white" : "bg-white/80 text-ink"}`} aria-expanded={showWarnings}>
          <AlertTriangle className="h-4 w-4" /> {totalWarnings} warning{totalWarnings === 1 ? "" : "s"}
        </button>
        <form
          onSubmit={(e) => { e.preventDefault(); if (secsValid) void run("settime", secsValue); }}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/80 py-1 pl-3 pr-1 text-sm text-ink shadow-soft"
          title="Seconds teams get to answer each question before answers lock (0 = no timer). Applies from the next question you show."
        >
          <Timer className="h-4 w-4" />
          <label htmlFor="secs" className="font-semibold">Seconds per question</label>
          <input id="secs" inputMode="numeric" value={secs} onChange={(e) => setSecs(e.target.value)} className="w-16 rounded-full border border-line bg-white px-2 py-0.5 text-right tabular-nums" />
          <button type="submit" disabled={busy || !secsValid || secsValue === s.questionSeconds} className="rounded-full bg-sky-600 px-3 py-0.5 text-xs font-semibold text-white disabled:opacity-40">Set</button>
        </form>
        {s.hintsEnabled && (
          <form
            onSubmit={(e) => { e.preventDefault(); if (hintAtValid) void run("sethint", hintAtValue); }}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/80 py-1 pl-3 pr-1 text-sm text-ink shadow-soft"
            title="The hint appears on this screen by itself when the timer reaches this many seconds left (0 = only when you press Show hint)."
          >
            <Lightbulb className="h-4 w-4" />
            <label htmlFor="hintAt" className="font-semibold">Hint at</label>
            <input id="hintAt" inputMode="numeric" value={hintAt} onChange={(e) => setHintAt(e.target.value)} className="w-14 rounded-full border border-line bg-white px-2 py-0.5 text-right tabular-nums" />
            <span>s left</span>
            <button type="submit" disabled={busy || !hintAtValid || hintAtValue === s.hintAtSeconds} className="rounded-full bg-sky-600 px-3 py-0.5 text-xs font-semibold text-white disabled:opacity-40">Set</button>
          </form>
        )}
        <SoundCheck kind="question" />
        <button type="button" onClick={() => document.documentElement.requestFullscreen?.()} className={`${cls.btn} ${cls.secondary}`} title="Full screen" aria-label="Full screen"><Maximize2 className="h-4 w-4" /></button>
        <Link href={`/admin/rounds/${roundId}`} className={`${cls.btn} ${cls.secondary}`}>Round settings</Link>
      </header>

      {showWarnings && (
        <div className="mb-3 rounded-2xl border border-red-200 bg-white/95 p-4 shadow-soft">
          <div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-semibold text-ink">Full-screen warnings by team</h2><button type="button" onClick={() => setShowWarnings(false)} className="text-xs font-semibold text-muted underline">Close</button></div>
          {s.warnings.length ? (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-muted"><th className="py-1">Team</th><th className="py-1 text-right">Warnings</th><th className="py-1 pl-4">Last</th></tr></thead>
              <tbody>
                {s.warnings.map((w) => (
                  <tr key={w.teamId} className="border-t border-line">
                    <td className="py-1.5 font-semibold text-ink">{w.name}</td>
                    <td className="py-1.5 text-right"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${w.count >= 3 ? "bg-red-600 text-white" : "bg-red-100 text-red-800"}`}>{w.count}</span></td>
                    <td className="py-1.5 pl-4 text-xs text-muted">{w.last ? `${WARNING_LABEL[w.last.kind]} at ${new Date(w.last.at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", second: "2-digit" })}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-sm text-muted">No warnings yet. A warning is logged when a player leaves full screen, switches tab or app, or clicks outside the window.</p>}
        </div>
      )}

      {(error || msg) && <p className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800" role="alert">{msg ?? `Connection problem: ${error}. Retrying…`}</p>}

      <section className="glass flex flex-1 flex-col rounded-3xl p-6 sm:p-10">
        {s.phase === "NONE" && (
          <Center>
            <h2 className="text-4xl font-bold text-ink sm:text-5xl">Guesstimate</h2>
            <p className="mt-3 text-lg text-muted">{s.total} questions. Opening the lobby lets teams join from their phones or laptops.</p>
            {s.total === 0 && <p className="mt-4 text-red-700">Add questions on the round settings page first.</p>}
            {s.hasResults && <p className="mt-4 max-w-xl text-amber-800">This round already has marks from an earlier game. Reset the game to clear them before opening a new lobby.</p>}
          </Center>
        )}

        {s.phase === "LOBBY" && (
          <div className="flex flex-1 flex-col">
            <div className="text-center">
              <p className="text-lg text-muted">Join now</p>
              <h2 className="mt-1 text-3xl font-bold text-ink sm:text-5xl">Sign in at <span className="text-sky-700">{origin.replace(/^https?:\/\//, "") || "the Acumen site"}</span></h2>
              <p className="mt-3 text-lg text-muted sm:text-xl">Then open <strong className="text-ink">Dashboard → Round {roundOrder}</strong>. Answer each question with one number and press Save.</p>
              <p className="mt-2 text-muted">{SCORING_LINE}</p>
              {s.questionSeconds > 0 && <p className="mt-1 text-muted">Each question: <strong className="text-ink">{s.questionSeconds} seconds</strong> to save an answer.</p>}
              <p className="mt-1 text-sm text-muted">Questions appear only on this screen. Teams stay in full screen; leaving it is logged as a warning.</p>
            </div>
            <div className="mt-10 flex items-center justify-center gap-3 text-2xl font-bold text-ink"><Users className="h-7 w-7" /> {s.teams.length} {s.teams.length === 1 ? "team" : "teams"} joined</div>
            <ul className="mt-6 flex flex-wrap justify-center gap-3">
              {s.teams.map((t) => {
                const w = s.warnings.find((x) => x.teamId === t.id)?.count ?? 0;
                return <li key={t.id} className="rounded-full bg-white/90 px-5 py-2 text-lg font-semibold text-ink shadow-soft">{t.name}{w > 0 && <span className="ml-2 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white" title="Warnings">{w}</span>}</li>;
              })}
            </ul>
            {s.teams.length === 0 && <p className="mt-6 text-center text-muted">Waiting for the first team…</p>}
          </div>
        )}

        {s.phase === "QUESTION" && s.question && (
          <div className="flex flex-1 flex-col">
            <p className="text-center text-lg font-semibold uppercase tracking-wide text-muted">Question {s.index + 1} of {s.total}</p>
            {clock && (
              <div className="mt-4 flex justify-center" role="timer" aria-live="off">
                <div className={`inline-flex items-center gap-3 rounded-full px-8 py-2 text-5xl font-bold tabular-nums shadow-soft sm:text-6xl ${
                  clock.paused ? "bg-amber-100 text-amber-900" : clock.left === 0 ? "bg-red-600 text-white" : clock.left <= 10 ? "animate-pulse bg-red-100 text-red-700" : "bg-white/90 text-ink"
                }`}>
                  {clock.paused ? <Pause className="h-9 w-9" /> : <Timer className="h-9 w-9" />}
                  {clock.left === 0 && !clock.paused ? "Time's up" : fmtClock(clock.left)}
                </div>
              </div>
            )}
            <div className="flex flex-1 items-center justify-center">
              <div className="flex flex-col items-center">
                <h2 className="max-w-5xl text-center text-3xl font-bold leading-tight text-ink sm:text-5xl">{s.question.text}</h2>
                {showHint && hint && (
                  <p className="mt-5 flex max-w-4xl items-center gap-3 rounded-2xl bg-amber-50 px-6 py-3 text-center text-xl font-semibold text-amber-900 sm:text-2xl">
                    <Lightbulb className="h-7 w-7 shrink-0" /> Hint: {hint}
                  </p>
                )}
              </div>
            </div>
            {reveal && (
              <div className="mx-auto mb-6 w-full max-w-4xl">
                <div className="mb-3 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-3 text-center text-white">
                  <span className="text-sm uppercase tracking-wide text-white/80">Correct answer</span>
                  <div className="text-4xl font-bold tabular-nums">{fmtNumber(s.question.answer)}</div>
                  {s.question.note && <div className="text-sm text-white/85">{s.question.note}</div>}
                </div>
                {s.reveal.length ? (
                  <ol className="grid gap-2 sm:grid-cols-2">
                    {s.reveal.map((r, i) => (
                      <li key={r.teamId} className="flex items-center gap-3 rounded-xl bg-white/90 px-4 py-2">
                        <span className="w-6 text-sm font-bold text-muted">{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate font-semibold text-ink">{r.name}</span>
                        <span className="tabular-nums text-ink">{fmtNumber(r.value)}</span>
                        <span className={`w-16 text-right text-sm font-semibold tabular-nums ${r.variance !== null && Math.abs(r.variance) <= GUESS_TIERS[0].withinPct ? "text-emerald-700" : r.variance !== null && Math.abs(r.variance) <= GUESS_TIERS[GUESS_TIERS.length - 1].withinPct ? "text-amber-700" : "text-red-600"}`}>{fmtVariance(r.variance)}</span>
                        <span className="w-12 rounded-full bg-indigo-50 text-center text-sm font-bold text-indigo-800">{r.points} pt</span>
                      </li>
                    ))}
                  </ol>
                ) : <p className="text-center text-muted">No team has answered this question yet.</p>}
              </div>
            )}
            <p className="text-center text-xl text-muted">
              <span className="text-4xl font-bold tabular-nums text-ink">{s.saved}</span> / {s.teams.length} teams have saved an answer
            </p>
            <nav className="mt-6 flex flex-wrap justify-center gap-2" aria-label="Jump to question">
              {s.questions.map((q, i) => (
                <button key={q.id} type="button" disabled={busy} onClick={() => run("goto", i)}
                  className={`h-9 w-9 rounded-full text-sm font-semibold transition ${i === s.index ? "bg-sky-600 text-white" : "bg-white/80 text-ink hover:bg-white"}`}
                  aria-current={i === s.index ? "step" : undefined} aria-label={`Question ${i + 1}`}>{i + 1}</button>
              ))}
            </nav>
          </div>
        )}

        {s.phase === "FINISHED" && (
          <div className="flex flex-1 flex-col">
            <div className="text-center">
              <Lock className="mx-auto h-10 w-10 text-sky-700" />
              <h2 className="mt-3 text-3xl font-bold text-ink sm:text-5xl">Answers are locked</h2>
              <p className="mt-2 text-lg text-muted">Teams can now see their answer sheet. Marks are saved (max {s.maxMarks}); publish them from Results when ready.</p>
            </div>
            {showSheet && (
              <div className="mt-8 grid gap-6 lg:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Answers</h3>
                  <ol className="space-y-2">
                    {s.questions.map((q, i) => (
                      <li key={q.id} className="rounded-xl bg-white/85 px-4 py-3">
                        <div className="text-sm text-ink">{i + 1}. {q.text}</div>
                        <div className="mt-1 text-lg font-bold tabular-nums text-emerald-700">{fmtNumber(q.answer)}</div>
                        {q.note && <div className="text-xs text-muted">{q.note}</div>}
                      </li>
                    ))}
                  </ol>
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Standings</h3>
                  <ol className="space-y-2">
                    {s.standings.map((r) => (
                      <li key={r.teamId} className="flex items-center gap-3 rounded-xl bg-white/85 px-4 py-3">
                        <span className="w-8 text-lg font-bold tabular-nums text-muted">{r.rank}</span>
                        <span className="flex-1 truncate font-semibold text-ink">{r.name}</span>
                        <span className="text-xs text-muted">{r.answered}/{s.total} answered</span>
                        {r.warnings > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800" title="Full-screen warnings">{r.warnings} ⚠</span>}
                        <span className="w-16 text-right text-lg font-bold tabular-nums text-ink">{r.points}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <footer className="mt-4 flex flex-wrap items-center gap-3">
        {s.phase === "NONE" && (
          <button type="button" disabled={busy || s.total === 0 || s.hasResults} onClick={() => run("open", -1)} className={`${cls.btn} ${cls.primary} px-8 py-3 text-base`}>Open lobby</button>
        )}
        {s.phase === "LOBBY" && (
          <button type="button" disabled={busy} onClick={() => go(1)} className={`${cls.btn} ${cls.primary} px-8 py-3 text-base`}>Show question 1</button>
        )}
        {s.phase === "QUESTION" && (
          <>
            <button type="button" disabled={busy || !canPrev} onClick={() => go(-1)} className={`${cls.btn} ${cls.secondary} px-5 py-3`}><ChevronLeft className="h-4 w-4" /> Previous</button>
            <button type="button" disabled={busy || !canNext} onClick={() => go(1)} className={`${cls.btn} ${cls.primary} px-6 py-3`}>Next <ChevronRight className="h-4 w-4" /></button>
            {s.timer.pausedLeftMs !== null ? (
              <button type="button" disabled={busy} onClick={() => run("resume", s.index)} className={`${cls.btn} ${cls.secondary} px-5 py-3`}><Play className="h-4 w-4" /> Resume timer</button>
            ) : s.timer.endsAt !== null && clock && clock.left > 0 ? (
              <button type="button" disabled={busy} onClick={() => run("pause", s.index)} className={`${cls.btn} ${cls.secondary} px-5 py-3`}><Pause className="h-4 w-4" /> Pause timer</button>
            ) : null}
            {hint && (
              <button type="button" onClick={() => setHintOverride(!showHint)} className={`${cls.btn} ${cls.secondary} px-5 py-3`}><Lightbulb className="h-4 w-4" /> {showHint ? "Hide hint" : "Show hint"}</button>
            )}
            <button type="button" disabled={busy} onClick={() => run("addtime", 15)} className={`${cls.btn} ${cls.secondary} px-5 py-3`} title="Add 15 seconds to this question (restarts it if time was up)"><Plus className="h-4 w-4" /> 15 s</button>
            <button type="button" onClick={() => setReveal((v) => !v)} className={`${cls.btn} ${cls.secondary} px-5 py-3`}>{reveal ? <><EyeOff className="h-4 w-4" /> Hide answer</> : <><Eye className="h-4 w-4" /> Reveal answer &amp; variances</>}</button>
            <span className="text-xs text-muted">← / → also work</span>
          </>
        )}
        {s.phase === "FINISHED" && (
          <button type="button" onClick={() => setShowSheet((v) => !v)} className={`${cls.btn} ${cls.primary} px-6 py-3`}>{showSheet ? "Hide answers and standings" : "Show answers and standings"}</button>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {(s.phase === "QUESTION" || s.phase === "LOBBY") && (
            <button type="button" disabled={busy} onClick={() => run("finish", s.index, "End the round and lock every team's answers? Teams then see a read-only answer sheet.")} className={`${cls.btn} ${cls.secondary}`}><Lock className="h-4 w-4" /> End round</button>
          )}
          {s.phase === "FINISHED" && (
            <button type="button" disabled={busy} onClick={() => run("reopen", s.index, "Reopen the round? Answers become editable again on the current question and saved marks are cleared until you end it again.")} className={`${cls.btn} ${cls.secondary}`}>Reopen</button>
          )}
          {(s.phase !== "NONE" || s.hasResults) && (
            <button type="button" disabled={busy} onClick={() => run("reset", s.index, "Reset the game? This deletes every answer and this round's marks. It cannot be undone.")} className={`${cls.btn} ${cls.danger}`}>Reset game</button>
          )}
        </div>
      </footer>
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col items-center justify-center text-center">{children}</div>;
}
