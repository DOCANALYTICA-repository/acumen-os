import "server-only";
import { db, parseJson } from "./db";
import { loadLive, orderedQuestions } from "./live-quiz";
import { GUESS_TIERS, MAX_GUESS_POINTS, guessErrorPct, guessPoints, variancePct } from "./live-quiz-types";

export type CsvRow = (string | number | null | undefined)[];

/** Spreadsheet-safe CSV (UTF-8 BOM, CRLF). Text that looks like a formula gets a leading ' so it is not executed. */
export function toCsv(rows: CsvRow[]) {
  const cell = (v: string | number | null | undefined) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (typeof v !== "number" && /^[=+\-@]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

/**
 * Round 1 answer sheet for checking marks: one row per team per question (every team that joined, answered or not),
 * with the variance, band and points, a check that the stored points match the current scoring tiers,
 * then a totals block comparing each team's points with the marks on record. Null when there is no guesstimate round.
 */
export async function guesstimateSheet(roundId?: string | null): Promise<CsvRow[] | null> {
  const round = await db.round.findFirst({ where: roundId ? { id: roundId, type: "QUIZ" } : { type: "QUIZ" }, orderBy: { order: "asc" } });
  if (!round) return null;
  const live = await loadLive(round.id);
  const [questions, attempts, answers] = await Promise.all([
    orderedQuestions(round.id, live),
    db.attempt.findMany({ where: { roundId: round.id }, include: { team: { include: { members: { include: { user: true } } } } } }),
    live ? db.liveAnswer.findMany({ where: { liveId: live.id } }) : Promise.resolve([]),
  ]);
  const teams = attempts.map((a) => a.team).sort((a, b) => a.name.localeCompare(b.name));
  const userName = new Map(teams.flatMap((t) => t.members.map((m) => [m.userId, m.user.fullName] as const)));
  const ist = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "Asia/Kolkata" }); // 2026-12-07 11:49:16
  const tierOf = (err: number) => GUESS_TIERS.find((t) => err <= t.withinPct + 1e-9);

  const rows: CsvRow[] = [["question_no", "question", "correct_answer", "unit", "team", "team_answer", "off_by_pct (+ = too high)", "error_pct", "band", "points", "points_check", "saved_by", "saved_at_ist"]];
  questions.forEach((q, i) => {
    const correct = parseJson<number | null>(q.answer, null);
    for (const t of teams) {
      const a = answers.find((x) => x.questionId === q.id && x.teamId === t.id);
      const base: CsvRow = [i + 1, q.text, correct, q.explanation, t.name];
      if (!a) {
        rows.push([...base, "", "", "", "no answer", 0, "ok", "", ""]);
        continue;
      }
      const value = parseJson<number | null>(a.answer, null);
      const off = value !== null && correct !== null ? variancePct(value, correct) : null;
      const err = value !== null && correct !== null ? guessErrorPct(value, correct) : null;
      const tier = err !== null ? tierOf(err) : undefined;
      const expected = value !== null && correct !== null ? guessPoints(value, correct) : 0;
      rows.push([
        ...base, value,
        off === null ? "" : Number(off.toFixed(2)),
        err === null || !Number.isFinite(err) ? "" : Number(err.toFixed(2)),
        tier ? `within ${tier.withinPct}%` : `over ${GUESS_TIERS[GUESS_TIERS.length - 1].withinPct}%`,
        a.points, a.points === expected ? "ok" : `MISMATCH: should be ${expected}`,
        userName.get(a.userId) ?? "", ist(a.updatedAt),
      ]);
    }
  });

  rows.push([]);
  rows.push(["team", "questions_answered", "total_points", "max_points", "marks_on_record", "marks_check"]);
  for (const t of teams) {
    const mine = answers.filter((x) => x.teamId === t.id);
    const total = mine.reduce((s, x) => s + x.points, 0);
    const onRecord = attempts.find((x) => x.teamId === t.id)?.autoScore ?? null;
    rows.push([t.name, mine.length, total, questions.length * MAX_GUESS_POINTS, onRecord ?? "not written yet", onRecord === null ? "" : onRecord === total ? "ok" : "MISMATCH"]);
  }
  return rows;
}
