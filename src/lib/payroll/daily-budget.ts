import { inArray } from "drizzle-orm";

import { db } from "@/db/client";
import { users } from "@/db/schema";
import { getPointsBreakdown } from "@/lib/payroll/breakdown";

export type DailyBudgetRow = {
  editorId: string;
  fullName: string;
  points: number;
};

/**
 * Points each editor earned in [from, to] — the sum of their approved catalog,
 * COT, INSET and adjustment lines in that window. This is read from the
 * approved-work ledger, NOT the unpaid balance, so it stays correct even after
 * the editor's salary for the period has been paid out. The "daily budget" is
 * this point total × the per-point rate, given on top of their normal pay.
 */
export async function getDailyBudgetPoints(from: string, to: string): Promise<DailyBudgetRow[]> {
  const breakdown = await getPointsBreakdown(from, to);
  const ids = [...breakdown.keys()];
  if (ids.length === 0) return [];

  const nameRows = await db.select({ id: users.id, fullName: users.fullName }).from(users).where(inArray(users.id, ids));
  const nameOf = new Map(nameRows.map((u) => [u.id, u.fullName]));

  return ids
    .map((id) => ({
      editorId: id,
      fullName: nameOf.get(id) ?? "",
      points: Math.round((breakdown.get(id) ?? []).reduce((s, l) => s + l.points, 0) * 100) / 100,
    }))
    .filter((r) => r.points > 0)
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}
