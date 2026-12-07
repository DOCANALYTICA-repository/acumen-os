import "server-only";
import type { LiveAnswer, LiveQuiz, LiveWarning, Question } from "@prisma/client";
import { db, parseJson } from "./db";
import { quizMax } from "./scoring";
import { quizHintsEnabled } from "./rounds";
import {
  DEFAULT_HINT_AT_SECONDS, DEFAULT_QUESTION_SECONDS, NO_TIMER, TIMER_GRACE_MS, variancePct,
  type HostQuestion, type HostState, type LivePhase, type PlayerState, type QuestionTimer, type ReviewRow, type StandingRow, type WarningKind,
} from "./live-quiz-types";

/*
 * Host-led guesstimate round. The host moves a single "current question" pointer (forwards or back);
 * every team's screen shows that question with a number box. A team may save and re-save its answer
 * while the host is on that question. Ending the round locks every answer and writes marks.
 */

export async function loadLive(roundId: string) {
  return db.liveQuiz.findUnique({ where: { roundId } });
}

/** Seconds per question from round.settings.questionSeconds (default 60; 0 = no timer). */
export function questionSeconds(settings: string): number {
  const v = parseJson<{ questionSeconds?: unknown }>(settings, {}).questionSeconds;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : DEFAULT_QUESTION_SECONDS;
}

/** Seconds left when the hint shows by itself, from round.settings.hintAtSeconds (default 20; 0 = only by button). */
export function hintAtSeconds(settings: string): number {
  const v = parseJson<{ hintAtSeconds?: unknown }>(settings, {}).hintAtSeconds;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : DEFAULT_HINT_AT_SECONDS;
}

export async function roundQuestionSeconds(roundId: string) {
  const round = await db.round.findUnique({ where: { id: roundId }, select: { settings: true } });
  return questionSeconds(round?.settings ?? "{}");
}

/** Deadline for a question shown now, or null when the timer is off. */
export function deadlineFrom(seconds: number, now = Date.now()) {
  return seconds > 0 ? new Date(now + seconds * 1000) : null;
}

/*
 * Question clock, kept on LiveQuiz: endsAt is the current question's deadline. While the host has paused it,
 * opensAt holds the moment of pausing, so the time left is endsAt − opensAt.
 */
function timerOf(live: LiveQuiz | null): QuestionTimer {
  if (!live || live.status !== "QUESTION" || !live.endsAt) return NO_TIMER;
  if (live.opensAt) return { endsAt: null, pausedLeftMs: Math.max(0, live.endsAt.getTime() - live.opensAt.getTime()) };
  return { endsAt: live.endsAt.getTime(), pausedLeftMs: null };
}

/** True when the current question's time (plus grace) has run out and it is not paused. */
export function timeIsUp(live: LiveQuiz, now = Date.now()) {
  return live.status === "QUESTION" && !!live.endsAt && !live.opensAt && now > live.endsAt.getTime() + TIMER_GRACE_MS;
}

function numberAnswer(q: Question): number | null {
  const v = parseJson<unknown>(q.answer, null);
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** The hint text leaves the server only when the round's hints switch is on (and only to the host screen). */
function hostQuestion(q: Question, hintsOn: boolean): HostQuestion {
  return { id: q.id, text: q.text, answer: numberAnswer(q), note: q.explanation, hint: hintsOn ? q.hint : "" };
}

async function joinedTeams(roundId: string) {
  const attempts = await db.attempt.findMany({ where: { roundId }, include: { team: { select: { id: true, name: true } } }, orderBy: { startedAt: "asc" } });
  return attempts.map((a) => a.team);
}

export function standings(teams: { id: string; name: string }[], answers: LiveAnswer[], warnings: LiveWarning[] = []): StandingRow[] {
  const rows = teams.map((t) => {
    const mine = answers.filter((a) => a.teamId === t.id);
    return { teamId: t.id, name: t.name, points: mine.reduce((s, a) => s + a.points, 0), rank: 0, answered: mine.length, warnings: warnings.filter((w) => w.teamId === t.id).length };
  });
  rows.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  rows.forEach((r, i) => (r.rank = i > 0 && r.points === rows[i - 1].points ? rows[i - 1].rank : i + 1));
  return rows;
}

/** Questions in play order: the order fixed when the lobby opened, or the round's current order. */
export async function orderedQuestions(roundId: string, live: LiveQuiz | null) {
  const questions = await db.question.findMany({ where: { roundId }, orderBy: { order: "asc" } });
  if (!live) return questions;
  const byId = new Map(questions.map((q) => [q.id, q]));
  return parseJson<string[]>(live.questionIds, []).map((id) => byId.get(id)).filter((q): q is Question => !!q);
}

export async function hostState(roundId: string): Promise<HostState> {
  const live = await loadLive(roundId);
  const [questions, attemptCount, round] = await Promise.all([
    orderedQuestions(roundId, live),
    db.attempt.count({ where: { roundId } }),
    db.round.findUnique({ where: { id: roundId }, select: { settings: true } }),
  ]);
  const settings = round?.settings ?? "{}";
  const hintsOn = quizHintsEnabled({ settings });
  const base: HostState = {
    phase: "NONE", serverNow: Date.now(), index: -1, total: questions.length, question: null,
    questions: questions.map((q) => hostQuestion(q, hintsOn)), teams: [], saved: 0, reveal: [], warnings: [], standings: [], maxMarks: quizMax(questions),
    hasResults: !live && attemptCount > 0, timer: timerOf(live), questionSeconds: questionSeconds(settings), hintsEnabled: hintsOn, hintAtSeconds: hintAtSeconds(settings),
  };
  if (!live) return base;
  const [teams, answers, warnings] = await Promise.all([
    joinedTeams(roundId),
    db.liveAnswer.findMany({ where: { liveId: live.id } }),
    db.liveWarning.findMany({ where: { liveId: live.id }, orderBy: { createdAt: "asc" } }),
  ]);
  const q = questions[live.currentIndex];
  const correct = q ? numberAnswer(q) : null;
  const nameOf = new Map(teams.map((t) => [t.id, t.name]));
  const reveal = q
    ? answers
        .filter((a) => a.questionId === q.id)
        .map((a) => {
          const value = parseJson<number>(a.answer, 0);
          return { teamId: a.teamId, name: nameOf.get(a.teamId) ?? "Team", value, variance: correct === null ? null : variancePct(value, correct), points: a.points };
        })
        .sort((x, y) => y.points - x.points || Math.abs(x.variance ?? Infinity) - Math.abs(y.variance ?? Infinity))
    : [];
  const warnRows = teams
    .map((t) => {
      const mine = warnings.filter((w) => w.teamId === t.id);
      const last = mine[mine.length - 1];
      return { teamId: t.id, name: t.name, count: mine.length, last: last ? { kind: last.kind as WarningKind, at: last.createdAt.getTime() } : null };
    })
    .filter((w) => w.count > 0)
    .sort((a, b) => b.count - a.count);
  return {
    ...base,
    phase: live.status as LivePhase,
    index: live.currentIndex,
    question: q ? hostQuestion(q, hintsOn) : null,
    teams,
    saved: q ? answers.filter((a) => a.questionId === q.id).length : 0,
    reveal,
    warnings: warnRows,
    standings: standings(teams, answers, warnings),
  };
}

/** Adds the team to the game (an Attempt row). */
export async function joinLive(roundId: string, teamId: string) {
  await db.attempt.upsert({ where: { roundId_teamId: { roundId, teamId } }, create: { roundId, teamId }, update: {} });
}

export async function playerState(roundId: string, team: { id: string; name: string }): Promise<PlayerState> {
  const [live, round] = await Promise.all([loadLive(roundId), db.round.findUnique({ where: { id: roundId }, select: { resultsPublished: true, settings: true } })]);
  const published = !!round?.resultsPublished;
  const base: PlayerState = {
    phase: "NONE", serverNow: Date.now(), index: -1, total: 0, teamName: team.name, teamCount: 0,
    question: null, mine: null, answeredCount: 0, warnings: 0, review: [], resultsPublished: published,
    timer: timerOf(live), questionSeconds: questionSeconds(round?.settings ?? "{}"),
  };
  if (!live) return base;
  if (live.status !== "FINISHED") await joinLive(roundId, team.id);
  const [questions, teamCount, answers, warnings] = await Promise.all([
    orderedQuestions(roundId, live),
    db.attempt.count({ where: { roundId } }),
    db.liveAnswer.findMany({ where: { liveId: live.id, teamId: team.id } }),
    db.liveWarning.count({ where: { liveId: live.id, teamId: team.id } }),
  ]);
  const phase = live.status as LivePhase;
  const q = phase === "QUESTION" ? questions[live.currentIndex] : undefined;
  const mineRow = q ? answers.find((a) => a.questionId === q.id) : undefined;
  const by = mineRow ? await db.user.findUnique({ where: { id: mineRow.userId }, select: { fullName: true } }) : null;
  const review: ReviewRow[] =
    phase === "FINISHED"
      ? questions.map((qq, i) => {
          const a = answers.find((x) => x.questionId === qq.id);
          const value = a ? parseJson<number | null>(a.answer, null) : null;
          const correct = published ? numberAnswer(qq) : null;
          return {
            index: i,
            // Questions stay on the host's screen until results are published.
            text: published ? qq.text : null,
            value,
            correct,
            variance: value !== null && correct !== null ? variancePct(value, correct) : null,
            points: published ? (a?.points ?? 0) : null,
          };
        })
      : [];
  return {
    ...base,
    phase,
    index: live.currentIndex,
    total: questions.length,
    teamCount,
    question: q ? { id: q.id } : null,
    mine: mineRow ? { value: parseJson<number>(mineRow.answer, 0), savedBy: by?.fullName ?? "A teammate", savedAt: mineRow.updatedAt.getTime() } : null,
    answeredCount: answers.length,
    warnings,
    review,
  };
}

/** Writes each joined team's points as marks into its Attempt, so results, cut-offs and analytics pick them up. */
export async function writeLiveScores(live: LiveQuiz) {
  const [answers, attempts] = await Promise.all([db.liveAnswer.findMany({ where: { liveId: live.id } }), db.attempt.findMany({ where: { roundId: live.roundId } })]);
  const now = new Date();
  await db.$transaction(
    attempts.map((a) => {
      const mine = answers.filter((x) => x.teamId === a.teamId);
      return db.attempt.update({
        where: { id: a.id },
        data: {
          submittedAt: now,
          autoScore: mine.reduce((s, x) => s + x.points, 0),
          answers: JSON.stringify(Object.fromEntries(mine.map((x) => [x.questionId, parseJson<unknown>(x.answer, null)]))),
        },
      });
    }),
  );
}
