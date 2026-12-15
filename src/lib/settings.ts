import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { settings } from "@/db/schema";
import { DEFAULT_POINTS, DEFAULT_QUOTA_SIZE, DEFAULT_WIP_LIMIT, type PointsKey } from "@/lib/constants";

export type PointsConfig = Record<PointsKey, number>;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Points for a COT deliverable, using the align-only rate when the order is an alignment. */
export function cotPointsFor(points: PointsConfig, type: "COT_DLP" | "COT_PPT", workKind: "new" | "align"): number {
  if (workKind === "align") return type === "COT_DLP" ? points.COT_DLP_ALIGN : points.COT_PPT_ALIGN;
  return type === "COT_DLP" ? points.COT_DLP : points.COT_PPT;
}

/**
 * Nominal per-deliverable points for a COT PPT, for display and as the stored
 * value. With grouping (group ≥ 2, e.g. "3 PPT = 1 point"), each PPT nominally
 * shows round2(1/group); otherwise the configured COT_PPT value.
 */
export function cotPptPerItem(points: PointsConfig, group: number): number {
  return group >= 2 ? round2(1 / group) : points.COT_PPT;
}

/**
 * Exact points awarded for the (priorApprovedCount+1)-th COT PPT an editor
 * completes, using cumulative rounding so every `group` deliverables sum to
 * exactly 1 point (e.g. group 3 → 0.33, 0.34, 0.33, …). Only meaningful when
 * group ≥ 2; callers use the item's own value otherwise.
 */
export function cotPptGroupedAward(priorApprovedCount: number, group: number): number {
  return round2((priorApprovedCount + 1) / group) - round2(priorApprovedCount / group);
}

/** How many COT PPT deliverables equal one point (1 = no grouping). */
export async function getCotPptGroup(reader: Reader = db): Promise<number> {
  const [row] = await reader.select().from(settings).where(eq(settings.key, "cot_ppt_group")).limit(1);
  const n = typeof row?.value === "number" ? row.value : 1;
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/** Peso value of one point for the daily budget allowance (default 33.33). */
export async function getDailyBudgetRate(reader: Reader = db): Promise<number> {
  const [row] = await reader.select().from(settings).where(eq(settings.key, "daily_budget_rate")).limit(1);
  return typeof row?.value === "number" && row.value >= 0 ? row.value : 33.33;
}

// Either the connection pool or an open transaction. Callers running inside a
// db.transaction() MUST pass their `tx`; issuing a pool query from within a
// transaction deadlocks when the pool is capped at one connection.
type Reader = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function getWipLimit(reader: Reader = db): Promise<number> {
  const [row] = await reader.select().from(settings).where(eq(settings.key, "wip_limit")).limit(1);
  return typeof row?.value === "number" ? row.value : DEFAULT_WIP_LIMIT;
}

export async function getQuotaSize(reader: Reader = db): Promise<number> {
  const [row] = await reader.select().from(settings).where(eq(settings.key, "quota_size")).limit(1);
  return typeof row?.value === "number" ? row.value : DEFAULT_QUOTA_SIZE;
}

export async function getPointsTable(reader: Reader = db): Promise<PointsConfig> {
  const [row] = await reader.select().from(settings).where(eq(settings.key, "points")).limit(1);
  if (row?.value && typeof row.value === "object") {
    return { ...DEFAULT_POINTS, ...(row.value as Partial<PointsConfig>) };
  }
  return DEFAULT_POINTS;
}
