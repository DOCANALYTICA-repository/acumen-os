import "server-only";
import { revalidatePath } from "next/cache";
import { db, audit, parseJson } from "./db";
import { deadlineFrom, joinLive, loadLive, roundQuestionSeconds, timeIsUp, writeLiveScores } from "./live-quiz";
import { guessPoints, parseGuess, type LiveResult, type WarningKind } from "./live-quiz-types";
import { isRoundOpen, testTeamIds } from "./rounds";

/*
 * Guesstimate round commands, run from POST /api/live/[roundId] (plain fetch, not server actions, so a
 * click can never stall behind other router work while a room of teams is saving answers).
 */

function refresh(roundId: string) {
  revalidatePath(`/admin/rounds/${roundId}`);
  revalidatePath("/admin/results");
  revalidatePath("/dashboard");
}

/** `index` carries the question for goto, and the seconds for addtime / settime. */
export type HostCommand = "open" | "goto" | "finish" | "reopen" | "reset" | "pause" | "resume" | "addtime" | "settime" | "sethint";

const MAX_QUESTION_SECONDS = 3600;

export async function runHostCommand(roundId: string, cmd: HostCommand, index: number, adminId: string): Promise<LiveResult> {
  try {
    switch (cmd) {
      case "open":
        await open(roundId, adminId);
        break;
      case "goto": {
        const live = await loadLive(roundId);
        if (!live || live.status === "FINISHED") throw new Error("No game is running.");
        const total = parseJson<string[]>(live.questionIds, []).length;
        if (index < 0 || index >= total) throw new Error("No such question.");
        // Showing a question (including going back to one) starts its clock from the full time.
        const seconds = await roundQuestionSeconds(roundId);
        await db.liveQuiz.update({ where: { id: live.id }, data: { status: "QUESTION", currentIndex: index, endsAt: deadlineFrom(seconds), opensAt: null } });
        break;
      }
      case "pause": {
        const live = await loadLive(roundId);
        if (!live || live.status !== "QUESTION" || !live.endsAt || live.opensAt) throw new Error("No running timer to pause.");
        if (timeIsUp(live)) throw new Error("Time is already up for this question.");
        await db.liveQuiz.updateMany({ where: { id: live.id, opensAt: null }, data: { opensAt: new Date() } });
        break;
      }
      case "resume": {
        const live = await loadLive(roundId);
        if (!live || live.status !== "QUESTION" || !live.endsAt || !live.opensAt) throw new Error("The timer is not paused.");
        const left = Math.max(0, live.endsAt.getTime() - live.opensAt.getTime());
        await db.liveQuiz.updateMany({ where: { id: live.id, opensAt: live.opensAt }, data: { endsAt: new Date(Date.now() + left), opensAt: null } });
        break;
      }
      case "addtime": {
        // Extra seconds for the question on screen (also restarts a question whose time had run out).
        const live = await loadLive(roundId);
        if (!live || live.status !== "QUESTION") throw new Error("No question is showing.");
        if (index <= 0 || index > MAX_QUESTION_SECONDS) throw new Error("Add between 1 and 3600 seconds.");
        const now = Date.now();
        const endsAt = live.opensAt && live.endsAt
          ? new Date(live.endsAt.getTime() + index * 1000)
          : new Date(Math.max(now, live.endsAt?.getTime() ?? now) + index * 1000);
        await db.liveQuiz.update({ where: { id: live.id }, data: { endsAt } });
        break;
      }
      case "settime": {
        // Seconds per question from the next question shown on (0 = no timer). Saved in the round's settings.
        if (index < 0 || index > MAX_QUESTION_SECONDS) throw new Error("Seconds per question must be between 0 and 3600.");
        const round = await db.round.findUniqueOrThrow({ where: { id: roundId } });
        const settings = parseJson<Record<string, unknown>>(round.settings, {});
        await db.round.update({ where: { id: roundId }, data: { settings: JSON.stringify({ ...settings, questionSeconds: index }) } });
        await audit(adminId, "quiz.timer", `${round.name}: ${index ? `${index} s per question` : "no timer"}`);
        revalidatePath(`/admin/rounds/${roundId}`);
        break;
      }
      case "sethint": {
        // With hints on, the host screen shows the hint by itself when this many seconds are left (0 = only by button).
        if (index < 0 || index > MAX_QUESTION_SECONDS) throw new Error("Hint time must be between 0 and 3600 seconds.");
        const round = await db.round.findUniqueOrThrow({ where: { id: roundId } });
        const settings = parseJson<Record<string, unknown>>(round.settings, {});
        await db.round.update({ where: { id: roundId }, data: { settings: JSON.stringify({ ...settings, hintAtSeconds: index }) } });
        await audit(adminId, "quiz.hint_time", `${round.name}: ${index ? `hint at ${index} s left` : "hint only by button"}`);
        revalidatePath(`/admin/rounds/${roundId}`);
        break;
      }
      case "finish": {
        const live = await loadLive(roundId);
        if (!live) throw new Error("No game is open.");
        const claimed = await db.liveQuiz.updateMany({ where: { id: live.id, status: { not: "FINISHED" } }, data: { status: "FINISHED" } });
        if (claimed.count) {
          await writeLiveScores(live);
          await audit(adminId, "quiz.finish", roundId);
          refresh(roundId);
        }
        break;
      }
      case "reopen": {
        // Undo an accidental "End round": answers become editable again on the last question shown.
        const live = await loadLive(roundId);
        if (!live || live.status !== "FINISHED") throw new Error("The round is not ended.");
        await db.$transaction([
          // Reopened question has no timer: the host moves on (or adds time) by hand.
          db.liveQuiz.update({ where: { id: live.id }, data: { status: live.currentIndex >= 0 ? "QUESTION" : "LOBBY", endsAt: null, opensAt: null } }),
          db.attempt.updateMany({ where: { roundId }, data: { submittedAt: null, autoScore: null } }),
        ]);
        await audit(adminId, "quiz.reopen", roundId);
        refresh(roundId);
        break;
      }
      case "reset":
        await db.$transaction([db.liveQuiz.deleteMany({ where: { roundId } }), db.attempt.deleteMany({ where: { roundId } })]);
        await audit(adminId, "quiz.reset", roundId);
        refresh(roundId);
        break;
      default:
        throw new Error("Unknown command.");
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Opens the lobby: fixes the question order and lets teams join. */
async function open(roundId: string, adminId: string) {
  const round = await db.round.findUnique({ where: { id: roundId }, include: { questions: { orderBy: { order: "asc" } }, liveQuiz: true } });
  if (!round || round.type !== "QUIZ") throw new Error("Not a guesstimate round.");
  if (round.liveQuiz) throw new Error("A game is already open for this round.");
  if (!round.questions.length) throw new Error("Add questions first.");
  if (round.questions.some((q) => typeof parseJson<unknown>(q.answer, null) !== "number")) throw new Error("Every question needs a numeric correct answer.");
  if (await db.attempt.count({ where: { roundId } })) throw new Error("This round already has results. Reset the game first.");
  await db.liveQuiz.create({ data: { roundId, questionIds: JSON.stringify(round.questions.map((q) => q.id)) } });
  // Opening the lobby opens the round to every team, unless it's a test run: an unopened round with test teams
  // stays hidden from everyone else (test teams already see it).
  if (isRoundOpen(round) || testTeamIds(round).length === 0) {
    const endsPassed = round.endsAt && round.endsAt.getTime() < Date.now();
    await db.round.update({ where: { id: roundId }, data: { status: "LIVE", ...(endsPassed ? { endsAt: null } : {}) } });
  }
  await audit(adminId, "quiz.open", round.name);
  refresh(roundId);
}

const WARNING_KINDS: WarningKind[] = ["FULLSCREEN", "TAB", "WINDOW"];

/**
 * A player left full screen or switched away while the game was running. Recorded per person; repeats within a few
 * seconds count once (leaving full screen and switching app usually fire together).
 */
export async function recordWarning(roundId: string, kind: unknown, team: { id: string }, userId: string): Promise<LiveResult> {
  if (!WARNING_KINDS.includes(kind as WarningKind)) return { ok: false, error: "Unknown warning." };
  const live = await loadLive(roundId);
  if (!live || (live.status !== "LOBBY" && live.status !== "QUESTION")) return { ok: true };
  const recent = await db.liveWarning.findFirst({ where: { liveId: live.id, userId, createdAt: { gte: new Date(Date.now() - 4000) } } });
  if (!recent) await db.liveWarning.create({ data: { liveId: live.id, teamId: team.id, userId, kind: kind as string } });
  return { ok: true };
}

/**
 * A team saves (or re-saves) its guess for the question the host is showing. Only the current question
 * is editable; the last save from any teammate wins. Caller has checked the team may play.
 */
export async function saveGuess(roundId: string, index: number, raw: unknown, team: { id: string }, userId: string): Promise<LiveResult> {
  const live = await loadLive(roundId);
  if (!live || live.status !== "QUESTION") return { ok: false, error: live?.status === "FINISHED" ? "The round has ended; answers are locked." : "No question is open." };
  if (live.currentIndex !== index) return { ok: false, error: "The host has moved to another question. Your answer was not saved." };
  if (timeIsUp(live)) return { ok: false, error: "Time is up for this question. Your answer was not saved." };
  const value = parseGuess(raw);
  if (value === null) return { ok: false, error: "Enter a single number (digits only, commas allowed)." };
  const ids = parseJson<string[]>(live.questionIds, []);
  const q = await db.question.findUnique({ where: { id: ids[index] } });
  if (!q) return { ok: false, error: "Question not found." };
  const correct = parseJson<unknown>(q.answer, null);
  const points = typeof correct === "number" ? guessPoints(value, correct) : 0;

  await joinLive(roundId, team.id);
  const data = { answer: JSON.stringify(value), correct: points > 0, points, userId };
  await db.liveAnswer.upsert({
    where: { liveId_questionId_teamId: { liveId: live.id, questionId: q.id, teamId: team.id } },
    create: { liveId: live.id, questionId: q.id, teamId: team.id, ...data },
    update: data,
  });
  return { ok: true };
}
