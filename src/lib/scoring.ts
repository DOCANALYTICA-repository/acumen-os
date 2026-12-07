import "server-only";
import type { Question } from "@prisma/client";
import { db, parseJson } from "./db";
import { effectiveStatus, manualSettings } from "./rounds";
import { parseConfig } from "./sim/model";
import { guessPoints, MAX_GUESS_POINTS } from "./live-quiz-types";

export type QuizAnswer = number | number[] | boolean | string | null;

function norm(v: unknown) {
  return String(v ?? "").trim().toLowerCase();
}

function numericEqual(a: string, b: string, tolerance: number) {
  const x = Number(a.replace(/,/g, ""));
  const y = Number(b.replace(/,/g, ""));
  if (a === "" || b === "" || Number.isNaN(x) || Number.isNaN(y)) return null;
  return Math.abs(x - y) <= tolerance + 1e-9;
}

export function isQuizAnswerCorrect(q: Pick<Question, "type" | "answer">, given: QuizAnswer): boolean {
  const correct = parseJson<QuizAnswer>(q.answer, null);
  switch (q.type) {
    case "SINGLE":
      return typeof given === "number" && given === correct;
    case "MULTI": {
      if (!Array.isArray(given) || !Array.isArray(correct)) return false;
      const a = [...given].sort().join(",");
      const b = [...correct].sort().join(",");
      return a === b;
    }
    case "TRUEFALSE":
      return typeof given === "boolean" && given === correct;
    case "SHORT": {
      const n = numericEqual(norm(given), norm(correct), 0);
      return n ?? norm(given) === norm(correct);
    }
    case "NUMBER": // guesstimate: "correct" = scored any points (within 30%)
      return typeof given === "number" && typeof correct === "number" && guessPoints(given, correct) > 0;
    default:
      return false;
  }
}

function isAnswered(v: QuizAnswer) {
  if (v === null || v === undefined || v === "") return false;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

export function scoreQuiz(questions: Question[], answers: Record<string, QuizAnswer>) {
  let score = 0;
  for (const q of questions) {
    const given = answers[q.id];
    if (!isAnswered(given)) continue;
    score += isQuizAnswerCorrect(q, given) ? q.marks : -q.negativeMarks;
  }
  return Math.max(0, score);
}

/** Guesstimate rounds: every question is worth up to MAX_GUESS_POINTS (5). */
export function quizMax(questions: Pick<Question, "marks">[]) {
  return questions.length * MAX_GUESS_POINTS;
}

export type LeaderboardRow = {
  teamId: string;
  teamName: string;
  college: string;
  perRound: Record<string, number | null>; // percentage 0-100
  overall: number;
  rank: number;
};

/** Per-round percentage scores and the overall score (equal-weight average of the rounds reached so far) for every eligible team. */
export async function computeLeaderboard() {
  const [rounds, teams, attempts, scores, overrides] = await Promise.all([
    db.round.findMany({ orderBy: { order: "asc" }, include: { questions: true, criteria: true, economy: { select: { config: true } } } }),
    db.team.findMany({ where: { disqualified: false }, include: { members: { include: { user: true } } } }),
    db.attempt.findMany(),
    db.score.findMany(),
    db.resultOverride.findMany(),
  ]);

  const maxByRound: Record<string, number> = {};
  for (const r of rounds) {
    if (r.type === "QUIZ") maxByRound[r.id] = quizMax(r.questions);
    else if (r.type === "SIMULATION") maxByRound[r.id] = parseConfig(r.economy?.config).scoring.maxMarks;
    else if (r.type === "MANUAL") maxByRound[r.id] = manualSettings(r).maxMarks;
    else maxByRound[r.id] = r.criteria.reduce((s, c) => s + c.maxMarks, 0);
  }

  const pct = (raw: number, max: number) => (max > 0 ? Math.min(100, (raw / max) * 100) : 0);

  const rows: LeaderboardRow[] = teams.map((t) => {
    const perRound: Record<string, number | null> = {};
    for (const r of rounds) {
      const ov = overrides.find((o) => o.roundId === r.id && o.teamId === t.id);
      if (ov) {
        perRound[r.id] = ov.score;
        continue;
      }
      if (r.type === "SUBMISSION") {
        const s = scores.filter((x) => x.roundId === r.id && x.teamId === t.id);
        const judges = [...new Set(s.map((x) => x.judgeId))];
        perRound[r.id] = judges.length
          ? pct(judges.reduce((sum, j) => sum + s.filter((x) => x.judgeId === j).reduce((a, b) => a + b.marks, 0), 0) / judges.length, maxByRound[r.id])
          : null;
      } else if (r.type === "MANUAL") {
        // Off-platform: only the organisers' marks count, whether or not the team clicked "done".
        const a = attempts.find((x) => x.roundId === r.id && x.teamId === t.id);
        perRound[r.id] = a?.manualScore != null ? pct(a.manualScore, maxByRound[r.id]) : null;
      } else {
        const a = attempts.find((x) => x.roundId === r.id && x.teamId === t.id && x.submittedAt);
        perRound[r.id] = a ? pct((a.autoScore ?? 0) + (a.manualScore ?? 0), maxByRound[r.id]) : null;
      }
    }
    const lead = t.members.find((m) => m.isLead) ?? t.members[0];
    return { teamId: t.id, teamName: t.name, college: lead?.user.college ?? "", perRound, overall: 0, rank: 0 };
  });

  // Overall = weighted average over the rounds reached so far, using each round's weight rescaled to the rounds reached.
  // E.g. weights 5/5/20/30/40: after Round 1 it counts 100%; after Round 2 they count 50/50; after Round 3 5/30, 5/30, 20/30;
  // at the end 5%, 5%, 20%, 30%, 40%. A round is reached once it is live or closed, or once any team has a score in it;
  // every earlier round counts too (a team with no score there gets 0).
  const reached = rounds.filter((r) => {
    const st = effectiveStatus(r);
    return st === "LIVE" || st === "CLOSED" || rows.some((row) => row.perRound[r.id] !== null);
  });
  const upTo = reached.length ? Math.max(...reached.map((r) => r.order)) : 0;
  const counted = rounds.filter((r) => r.order <= upTo);
  const countedWeight = counted.reduce((s, r) => s + Math.max(0, r.weight), 0);
  // All-zero weights fall back to equal shares.
  const weightOf: Record<string, number> = Object.fromEntries(
    rounds.map((r) => [r.id, !counted.includes(r) ? 0 : countedWeight > 0 ? Math.max(0, r.weight) / countedWeight : 1 / counted.length]),
  );
  for (const row of rows) row.overall = rounds.reduce((s, r) => s + (row.perRound[r.id] ?? 0) * weightOf[r.id], 0);

  rows.sort((a, b) => b.overall - a.overall);
  rows.forEach((r, i) => (r.rank = i > 0 && Math.abs(r.overall - rows[i - 1].overall) < 1e-9 ? rows[i - 1].rank : i + 1));
  return { rounds, rows, maxByRound, weightOf, countedRounds: counted.length };
}

/** Rank teams by a single round's score (for cut-offs). */
export function rankByRound(rows: LeaderboardRow[], roundId: string): LeaderboardRow[] {
  return [...rows]
    .filter((r) => r.perRound[roundId] !== null)
    .sort((a, b) => (b.perRound[roundId] ?? 0) - (a.perRound[roundId] ?? 0));
}
