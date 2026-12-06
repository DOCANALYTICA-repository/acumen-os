/** Client-safe types and scoring for the host-led guesstimate round (Round 1). */

export type LivePhase = "NONE" | "LOBBY" | "QUESTION" | "FINISHED";

export type LiveResult = { ok: true } | { ok: false; error: string };

/** Seconds teams get per question before answers lock (round.settings.questionSeconds; 0 = no timer). The host still moves on by hand. */
export const DEFAULT_QUESTION_SECONDS = 60;
/** With hints on, the host screen shows the hint by itself when this many seconds are left (round.settings.hintAtSeconds; 0 = only by button). */
export const DEFAULT_HINT_AT_SECONDS = 20;
/** Saves arriving this long after the deadline still count (network delay). */
export const TIMER_GRACE_MS = 1000;

/** Current question's clock: a running deadline, or the time left while the host has paused it. Both null = no timer. */
export type QuestionTimer = { endsAt: number | null; pausedLeftMs: number | null };
export const NO_TIMER: QuestionTimer = { endsAt: null, pausedLeftMs: null };

/** Points by how far a guess is from the correct answer: within 10% = 5, 20% = 4, 30% = 3, 40% = 2, 50% = 1, further = 0. */
export const GUESS_TIERS: { withinPct: number; points: number }[] = [
  { withinPct: 10, points: 5 },
  { withinPct: 20, points: 4 },
  { withinPct: 30, points: 3 },
  { withinPct: 40, points: 2 },
  { withinPct: 50, points: 1 },
];
export const MAX_GUESS_POINTS = GUESS_TIERS[0].points;

/** "Within 10% = 5 points · 20% = 4 · … · further = 0", for screens and rules. */
export const SCORING_LINE = `Within ${GUESS_TIERS.map((t, i) => `${t.withinPct}% = ${t.points}${i === 0 ? " points" : ""}`).join(" · ")} · further off = 0`;

/** Signed variance from the correct answer in % (+ = guessed high). Null when it can't be expressed. */
export function variancePct(guess: number, correct: number): number | null {
  if (correct === 0) return guess === 0 ? 0 : null;
  return ((guess - correct) / Math.abs(correct)) * 100;
}

export function fmtVariance(v: number | null) {
  if (v === null) return "—";
  if (Math.abs(v) < 0.05) return "exact";
  return `${v > 0 ? "+" : "−"}${Math.abs(v) < 10 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v))}%`;
}

export type WarningKind = "FULLSCREEN" | "TAB" | "WINDOW";
export const WARNING_LABEL: Record<WarningKind, string> = { FULLSCREEN: "left full screen", TAB: "switched tab or app", WINDOW: "clicked outside the window" };

/** Percentage error of a guess (0 = exact). A correct answer of 0 only accepts 0. */
export function guessErrorPct(guess: number, correct: number) {
  if (correct === 0) return guess === 0 ? 0 : Infinity;
  return (Math.abs(guess - correct) / Math.abs(correct)) * 100;
}

export function guessPoints(guess: number, correct: number) {
  const err = guessErrorPct(guess, correct);
  return GUESS_TIERS.find((t) => err <= t.withinPct + 1e-9)?.points ?? 0;
}

/** Accepts "12,500", "1.2e6", " 42 " etc. Returns null when it is not a finite number. */
export function parseGuess(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[,\s_]/g, "");
  if (!cleaned || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function fmtNumber(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("en-IN", { maximumFractionDigits: 6 });
}

export type StandingRow = { teamId: string; name: string; points: number; rank: number; answered: number; warnings: number };

/** One team's answer to the question on screen, for the host's reveal. */
export type RevealRow = { teamId: string; name: string; value: number; variance: number | null; points: number };

/** `hint` is "" unless the round's hints switch is on. Teams never receive hints (PlayerState has no question text). */
export type HostQuestion = { id: string; text: string; answer: number | null; note: string; hint: string };

export type HostState = {
  phase: LivePhase;
  serverNow: number;
  index: number;
  total: number;
  question: HostQuestion | null;
  /** Every question in play order, for jumping around and the end-of-game answer sheet. */
  questions: HostQuestion[];
  teams: { id: string; name: string }[];
  /** Teams that have saved an answer for the current question. */
  saved: number;
  /** Every saved answer to the current question, closest first (shown only when the host reveals). */
  reveal: RevealRow[];
  /** Full-screen / tab-switch warnings per team, most first. */
  warnings: { teamId: string; name: string; count: number; last: { kind: WarningKind; at: number } | null }[];
  standings: StandingRow[];
  maxMarks: number;
  /** Marks already exist for this round (e.g. from an earlier game) and must be reset before a new lobby. */
  hasResults: boolean;
  timer: QuestionTimer;
  /** Seconds per question for questions shown from now on (0 = no timer). */
  questionSeconds: number;
  hintsEnabled: boolean;
  /** Seconds left on the clock when the hint shows by itself (0 = only by button). */
  hintAtSeconds: number;
};

export type ReviewRow = { index: number; text: string | null; value: number | null; correct: number | null; variance: number | null; points: number | null };

export type PlayerState = {
  phase: LivePhase;
  serverNow: number;
  index: number;
  total: number;
  teamName: string;
  teamCount: number;
  /** Only the id: the question itself is shown on the host's main screen, never on team devices. */
  question: { id: string } | null;
  /** The team's saved answer for the current question. */
  mine: { value: number; savedBy: string; savedAt: number } | null;
  answeredCount: number;
  /** Warnings recorded for this team in this game. */
  warnings: number;
  /** Read-only answer sheet once the host ends the round; correct answers and points only after results are published. */
  review: ReviewRow[];
  resultsPublished: boolean;
  timer: QuestionTimer;
  questionSeconds: number;
};
