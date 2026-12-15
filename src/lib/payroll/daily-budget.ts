import { and, eq, inArray, isNotNull, ne, or } from "drizzle-orm";

import { db } from "@/db/client";
import { users } from "@/db/schema";
import { getPointsBreakdown } from "@/lib/payroll/breakdown";
import { getDailyBudgetRate } from "@/lib/settings";

// The point-funded daily budget only counts approved points from this date on.
export const DAILY_BUDGET_START = "2026-12-12";

const round2 = (n: number) => Math.round(n * 100) / 100;

export type DailyBudgetRow = {
  userId: string;
  fullName: string;
  autoPoints: number; // approved points in the period (from Dec 12)
  overridePoints: number | null; // owner override, null = use auto
  points: number; // effective points used (override ?? auto)
  amount: number; // points × rate
};

export type DailyBudget = {
  rate: number;
  from: string; // effective start (>= Dec 12)
  to: string;
  rows: DailyBudgetRow[];
  byUser: Map<string, { points: number; amount: number }>;
};

/**
 * The daily-budget allowance for the payroll period [from, to]: each staffer's
 * approved points in the window (never before Dec 12) × the per-point rate, with
 * an optional owner override of the point count. Lists every active editor/staff
 * plus anyone with points or an override, so the owner can edit it for all.
 */
export async function computeDailyBudget(from: string, to: string): Promise<DailyBudget> {
  const start = from > DAILY_BUDGET_START ? from : DAILY_BUDGET_START;
  const rate = await getDailyBudgetRate();

  // Auto points: sum of each editor's approved lines in [start, to].
  const breakdown = await getPointsBreakdown(start, to);
  const autoByUser = new Map<string, number>();
  for (const [uid, lines] of breakdown) {
    autoByUser.set(uid, round2(lines.reduce((s, l) => s + l.points, 0)));
  }

  // All active editors/staff, plus anyone with an override or auto points, so the
  // owner can set a budget for everyone.
  const roster = await db
    .select({ id: users.id, fullName: users.fullName, override: users.dailyBudgetPoints })
    .from(users)
    .where(
      or(
        and(eq(users.isActive, true), or(inArray(users.role, ["editor", "staff"]), inArray(users.payType, ["quota", "both"]))),
        isNotNull(users.dailyBudgetPoints),
      ),
    );

  const seen = new Set(roster.map((r) => r.id));
  const extra = [...autoByUser.keys()].filter((id) => !seen.has(id));
  const extraRows = extra.length
    ? await db
        .select({ id: users.id, fullName: users.fullName, override: users.dailyBudgetPoints })
        .from(users)
        .where(and(inArray(users.id, extra), ne(users.role, "owner")))
    : [];

  const all = [...roster, ...extraRows];
  const rows: DailyBudgetRow[] = all
    .map((u) => {
      const autoPoints = autoByUser.get(u.id) ?? 0;
      const overridePoints = u.override == null ? null : Number(u.override);
      const points = overridePoints ?? autoPoints;
      return {
        userId: u.id,
        fullName: u.fullName,
        autoPoints,
        overridePoints,
        points: round2(points),
        amount: round2(points * rate),
      };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  const byUser = new Map(rows.map((r) => [r.userId, { points: r.points, amount: r.amount }]));
  return { rate, from: start, to, rows, byUser };
}
