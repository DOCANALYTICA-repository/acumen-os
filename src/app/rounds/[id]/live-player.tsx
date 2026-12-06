"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Calculator as CalcIcon, Check, Lock, Maximize2, MonitorPlay, Pause, Timer } from "lucide-react";
import { fmtNumber, fmtVariance, parseGuess, SCORING_LINE, WARNING_LABEL, type PlayerState, type WarningKind } from "@/lib/live-quiz-types";
import { Calculator } from "@/components/calculator";
import { fmtClock, postLive, useCountdown, useLivePoll } from "@/components/live-quiz-ui";
import { cls } from "@/components/ui";
import { SoundCheck, playSound, useSoundUnlock } from "@/components/sound";

function istTime(ms: number) {
  return new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", second: "2-digit" });
}

/**
 * Full screen while the game runs. Leaving it, switching tab/app or clicking outside the window is sent to the
 * server as a warning (the host sees counts per team). Browsers without the Fullscreen API (iPhone Safari) aren't
 * blocked, but switching away is still recorded.
 */
function useFullscreenGuard(roundId: string, playing: boolean, index: number) {
  const [supported, setSupported] = useState(true);
  const [isFull, setIsFull] = useState(true); // true until mounted, so the server render shows no overlay
  const [notice, setNotice] = useState<string | null>(null);
  const [sent, setSent] = useState(0);
  const playingRef = useRef(playing);
  const indexRef = useRef(index);
  playingRef.current = playing;
  indexRef.current = index;
  const lastAt = useRef(0);

  const warn = useCallback((kind: WarningKind) => {
    if (!playingRef.current) return;
    const now = Date.now();
    if (now - lastAt.current < 3000) return; // one action often fires several events
    lastAt.current = now;
    setSent((n) => n + 1);
    setNotice(`Warning recorded: you ${WARNING_LABEL[kind]}. The organisers can see every warning.`);
    void postLive(roundId, { index: Math.max(0, indexRef.current), warning: kind });
  }, [roundId]);

  useEffect(() => {
    setSupported(!!document.documentElement.requestFullscreen);
    setIsFull(!!document.fullscreenElement);
    const onFs = () => {
      const full = !!document.fullscreenElement;
      setIsFull(full);
      if (!full) warn("FULLSCREEN");
    };
    const onVis = () => { if (document.visibilityState === "hidden") warn("TAB"); };
    const onBlur = () => { if (document.visibilityState === "visible") warn("WINDOW"); };
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
    };
  }, [warn]);

  // Leave full screen by itself once the game is over.
  useEffect(() => {
    if (!playing && document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
  }, [playing]);

  // Some embedded browsers refuse full screen without ever answering; don't leave the team stuck behind the overlay.
  const enter = () => {
    const p = document.documentElement.requestFullscreen?.();
    if (!p) return setSupported(false);
    p.catch(() => setSupported(false));
    setTimeout(() => { if (!document.fullscreenElement) setSupported(false); }, 3000);
  };
  return { supported, isFull, enter, notice, clearNotice: () => setNotice(null), sent };
}

/** A team's screen for the guesstimate round: the question is on the host's main screen; this is the answer box. */
export function LivePlayer({ roundId, initial }: { roundId: string; initial: PlayerState }) {
  const { state: s, error, refetch } = useLivePoll<PlayerState>(`/api/live/${roundId}`, initial);
  const playing = s.phase === "LOBBY" || s.phase === "QUESTION";
  const guard = useFullscreenGuard(roundId, playing, s.index);
  const [showCalc, setShowCalc] = useState(true);
  const [value, setValue] = useState(s.mine ? String(s.mine.value) : "");
  const [dirty, setDirty] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  const qid = s.question?.id ?? null;
  useSoundUnlock();
  // Chime whenever the host moves to another question (not for the one already showing when the page opened).
  const lastQ = useRef(qid);
  useEffect(() => {
    if (qid !== null && qid !== lastQ.current) playSound("question");
    lastQ.current = qid;
  }, [qid]);
  const savedValue = s.mine?.value ?? null;
  // New question: start from whatever the team saved for it (if the host came back to it).
  useEffect(() => {
    setValue(savedValue === null ? "" : String(savedValue));
    setDirty(false);
    setProblem(null);
    setJustSaved(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the question changes
  }, [qid]);
  // A teammate saved: show their answer unless this person is mid-edit.
  useEffect(() => {
    if (!dirty) setValue(savedValue === null ? "" : String(savedValue));
  }, [savedValue, dirty]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (sending) return;
    if (parseGuess(value) === null) return setProblem("Enter a single number (digits only, commas allowed).");
    setSending(true);
    setProblem(null);
    try {
      const r = await postLive(roundId, { index: s.index, answer: value });
      if (r && !r.ok) setProblem(r.error);
      else if (r?.ok) { setDirty(false); setJustSaved(true); }
      await refetch();
    } finally {
      setSending(false);
    }
  }

  const clock = useCountdown(s.timer, s.serverNow);
  const timeUp = s.phase === "QUESTION" && !!clock && !clock.paused && clock.left === 0;
  const parsed = parseGuess(value);
  const unsaved = dirty && parsed !== savedValue;
  const warnings = Math.max(s.warnings, 0);

  return (
    <div className={`mx-auto ${s.phase === "QUESTION" ? "max-w-5xl" : "max-w-2xl"}`}>
      {playing && guard.supported && !guard.isFull && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/85 p-6 backdrop-blur" role="dialog" aria-modal="true" aria-label="Full screen required">
          <div className="max-w-md rounded-3xl bg-white p-8 text-center shadow-2xl">
            <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-white"><Maximize2 className="h-7 w-7" /></div>
            <h2 className="text-2xl font-bold text-ink">Full screen required</h2>
            <p className="mt-2 text-sm text-muted">Stay in full screen for the whole round. Leaving full screen, switching tabs or apps, or clicking outside the window is recorded as a warning, and the organisers see every one.</p>
            {warnings > 0 && <p className="mt-3 text-sm font-semibold text-red-700">Your team has {warnings} warning{warnings === 1 ? "" : "s"} so far.</p>}
            <button type="button" onClick={guard.enter} className={`${cls.btn} ${cls.primary} mt-6 w-full py-3 text-base`}><Maximize2 className="h-4 w-4" /> Enter full screen</button>
          </div>
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-ink">{s.teamName}</span>
        <span className="flex items-center gap-3">
          {s.phase === "QUESTION" && <span className="text-muted">Question {s.index + 1} of {s.total} · {s.answeredCount} answered</span>}
          {playing && (
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${warnings ? "bg-red-100 text-red-800" : "bg-emerald-100 text-emerald-800"}`}>
              <AlertTriangle className="h-3.5 w-3.5" /> {warnings} warning{warnings === 1 ? "" : "s"}
            </span>
          )}
        </span>
      </div>
      {guard.notice && playing && (
        <div className="mb-3 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-900" role="alert">
          <span>{guard.notice}</span>
          <button type="button" onClick={guard.clearNotice} className="text-xs font-semibold underline">OK</button>
        </div>
      )}
      {playing && !guard.supported && <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">This browser can&apos;t go full screen. Keep this page open: switching to another tab or app is still recorded as a warning.</p>}
      {error && <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900" role="status">Reconnecting… ({error})</p>}

      {s.phase === "NONE" && (
        <Panel>
          <h2 className="text-2xl font-bold text-ink">Waiting for the host</h2>
          <p className="mt-2 text-muted">This round is run live from the main screen. Keep this page open; it joins you automatically when the organisers open the lobby.</p>
          <div className="mx-auto mt-6 h-3 w-3 animate-ping rounded-full bg-sky-500" aria-hidden />
          <div className="mt-6"><SoundCheck kind="question" /></div>
        </Panel>
      )}

      {s.phase === "LOBBY" && (
        <Panel>
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-full bg-emerald-100 text-emerald-700"><Check className="h-8 w-8" /></div>
          <h2 className="text-3xl font-bold text-ink">You&apos;re in!</h2>
          <p className="mt-2 text-muted">{s.teamCount} {s.teamCount === 1 ? "team has" : "teams have"} joined. Questions appear here as the host shows them.</p>
          <ul className="mt-6 space-y-1 text-left text-sm text-ink/80">
            <li>• <strong>Questions appear only on the main screen.</strong> Read them there; this page is your answer box and calculator.</li>
            <li>• Answer each question with one number and press <strong>Save</strong>. Any teammate can save; the latest save counts.</li>
            <li>• You can change your answer while the host is on that question, including if the host goes back to it.</li>
            {s.questionSeconds > 0 && <li>• <strong>Each question has {s.questionSeconds} seconds.</strong> Save before the timer reaches 0: answers lock when time is up.</li>}
            <li>• Stay in full screen. Leaving it or switching tab/app adds a warning the organisers can see.</li>
            <li>• Scoring: {SCORING_LINE}.</li>
          </ul>
          <div className="mt-6"><SoundCheck kind="question" /></div>
        </Panel>
      )}

      {s.phase === "QUESTION" && s.question && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="glass rounded-3xl p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 text-lg font-bold text-white">{s.index + 1}</div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Question {s.index + 1} of {s.total}</p>
              <p className="flex items-center gap-1.5 text-lg font-semibold text-ink"><MonitorPlay className="h-5 w-5 text-indigo-600" /> Read it on the main screen</p>
            </div>
            {clock && (
              <div role="timer" className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-1.5 text-2xl font-bold tabular-nums ${
                clock.paused ? "bg-amber-100 text-amber-900" : clock.left === 0 ? "bg-red-600 text-white" : clock.left <= 10 ? "bg-red-100 text-red-700" : "bg-white/90 text-ink"
              }`}>
                {clock.paused ? <Pause className="h-5 w-5" /> : <Timer className="h-5 w-5" />}{fmtClock(clock.left)}
              </div>
            )}
          </div>
          <form onSubmit={save} className="mt-6 space-y-3">
            <label htmlFor="guess" className={cls.label}>Your team&apos;s answer (one number)</label>
            <input
              id="guess"
              inputMode="decimal"
              autoComplete="off"
              value={value}
              onChange={(e) => { setValue(e.target.value); setDirty(true); setJustSaved(false); }}
              placeholder="e.g. 125000"
              className={`${cls.input} py-4 text-2xl font-semibold tabular-nums`}
              aria-describedby="guess-status"
            />
            {parsed !== null && value.trim() && <p className="text-sm text-muted">Reads as <strong className="text-ink">{fmtNumber(parsed)}</strong></p>}
            <button type="submit" disabled={sending || !value.trim() || timeUp} className={`${cls.btn} ${cls.primary} w-full py-4 text-lg`}>{sending ? "Saving…" : timeUp ? "Time's up" : s.mine ? "Update answer" : "Save answer"}</button>
            <p id="guess-status" className="text-sm" role="status">
              {timeUp ? <span className="font-medium text-red-700">Time is up for this question.{s.mine ? ` Your saved answer: ${fmtNumber(s.mine.value)}.` : " No answer was saved."} Wait for the host to move on.</span>
                : problem ? <span className="font-medium text-red-700">{problem}</span>
                : unsaved ? <span className="font-medium text-amber-700">Not saved yet. Press Save to keep this answer.</span>
                : s.mine ? <span className="text-emerald-700">{justSaved ? "Saved. " : ""}Saved answer: <strong>{fmtNumber(s.mine.value)}</strong> by {s.mine.savedBy} at {istTime(s.mine.savedAt)}</span>
                : <span className="text-muted">No answer saved for this question yet.</span>}
            </p>
          </form>
          <button type="button" onClick={() => setShowCalc((v) => !v)} className={`${cls.btn} ${cls.secondary} mt-4 lg:hidden`}><CalcIcon className="h-4 w-4" /> {showCalc ? "Hide calculator" : "Show calculator"}</button>
        </div>
        <div className={showCalc ? "" : "hidden lg:block"}>
          <Calculator onUse={(v) => { setValue(String(v)); setDirty(true); setJustSaved(false); }} />
        </div>
        </div>
      )}

      {s.phase === "FINISHED" && (
        <div className="glass rounded-3xl p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <Lock className="h-6 w-6 text-sky-700" />
            <div>
              <h2 className="text-2xl font-bold text-ink">Your answer sheet</h2>
              <p className="text-sm text-muted">The round has ended and answers are locked. {s.resultsPublished ? "Results are published." : "Correct answers and points appear once results are published."}</p>
            </div>
          </div>
          <div className="mt-6 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-muted">
                  <th className="py-2 pr-3">#</th><th className="py-2 pr-3">Question</th><th className="py-2 pr-3 text-right">Your answer</th>
                  {s.resultsPublished && <><th className="py-2 pr-3 text-right">Correct</th><th className="py-2 pr-3 text-right">Off by</th><th className="py-2 text-right">Points</th></>}
                </tr>
              </thead>
              <tbody>
                {s.review.map((r) => (
                  <tr key={r.index} className="border-t border-line align-top">
                    <td className="py-2 pr-3 text-muted">{r.index + 1}</td>
                    <td className="py-2 pr-3 text-ink">{r.text ?? <span className="text-muted">Question {r.index + 1}</span>}</td>
                    <td className="py-2 pr-3 text-right font-semibold tabular-nums text-ink">{r.value === null ? <span className="font-normal text-muted">No answer</span> : fmtNumber(r.value)}</td>
                    {s.resultsPublished && <><td className="py-2 pr-3 text-right tabular-nums">{fmtNumber(r.correct)}</td><td className="py-2 pr-3 text-right tabular-nums text-muted">{fmtVariance(r.variance)}</td><td className="py-2 text-right font-semibold tabular-nums">{r.points}</td></>}
                  </tr>
                ))}
              </tbody>
              {s.resultsPublished && (
                <tfoot><tr className="border-t border-line font-semibold"><td colSpan={5} className="py-2 text-right">Total</td><td className="py-2 text-right tabular-nums">{s.review.reduce((a, r) => a + (r.points ?? 0), 0)}</td></tr></tfoot>
              )}
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return <div className="glass rounded-3xl p-8 text-center">{children}</div>;
}
