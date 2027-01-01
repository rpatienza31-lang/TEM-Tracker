import { aliasedTable, and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/db/client";
import { customOrders, customOrderItems, terms, users } from "@/db/schema";
import { priorityFor, type PriorityLevel } from "@/lib/cot/deadline";
import type { DeliverableType, ItemStatus } from "@/lib/constants";

export type MyCotItem = {
  id: string;
  type: DeliverableType;
  status: ItemStatus;
  customerName: string;
  subjectName: string | null;
  topic: string | null;
  lessonFor: string | null;
  deadline: string;
  orderType: "rush" | "regular";
  /** File link submitted by the COT (DLP) editor on the same order, if any.
      The PPT editor uploads their work into this same folder/link. */
  dlpFileUrl: string | null;
};

export type CotReviewItem = {
  id: string;
  type: DeliverableType;
  customerName: string;
  subjectName: string | null;
  topic: string | null;
  lessonFor: string | null;
  deadline: string;
  assigneeName: string | null;
  fileUrl: string | null;
};

/** Submitted COT deliverables awaiting admin review, soonest deadline first. */
export async function getCotItemsInReview(): Promise<CotReviewItem[]> {
  const assignee = aliasedTable(users, "assignee");
  return db
    .select({
      id: customOrderItems.id,
      type: customOrderItems.type,
      customerName: customOrders.customerName,
      subjectName: customOrders.subjectName,
      topic: customOrders.topic,
      lessonFor: customOrders.lessonFor,
      deadline: customOrders.deadline,
      assigneeName: assignee.fullName,
      fileUrl: customOrderItems.fileUrl,
    })
    .from(customOrderItems)
    .innerJoin(customOrders, eq(customOrders.id, customOrderItems.orderId))
    .leftJoin(assignee, eq(assignee.id, customOrderItems.assigneeId))
    .where(eq(customOrderItems.status, "in_review"))
    .orderBy(asc(customOrders.deadline));
}

/** COT deliverables sent back for revision (back jobs). */
export async function getCotItemsInRevision(): Promise<CotReviewItem[]> {
  const assignee = aliasedTable(users, "assignee");
  return db
    .select({
      id: customOrderItems.id,
      type: customOrderItems.type,
      customerName: customOrders.customerName,
      subjectName: customOrders.subjectName,
      topic: customOrders.topic,
      lessonFor: customOrders.lessonFor,
      deadline: customOrders.deadline,
      assigneeName: assignee.fullName,
      fileUrl: customOrderItems.fileUrl,
    })
    .from(customOrderItems)
    .innerJoin(customOrders, eq(customOrders.id, customOrderItems.orderId))
    .leftJoin(assignee, eq(assignee.id, customOrderItems.assigneeId))
    .where(eq(customOrderItems.status, "revision"))
    .orderBy(asc(customOrders.deadline));
}

/** COT deliverables assigned to a user, filtered by status, soonest deadline first. */
export async function getMyCotItems(userId: string, statuses: ItemStatus[]): Promise<MyCotItem[]> {
  if (statuses.length === 0) return [];
  const dlp = aliasedTable(customOrderItems, "dlp");
  const rows = await db
    .select({
      id: customOrderItems.id,
      type: customOrderItems.type,
      status: customOrderItems.status,
      customerName: customOrders.customerName,
      subjectName: customOrders.subjectName,
      topic: customOrders.topic,
      lessonFor: customOrders.lessonFor,
      deadline: customOrders.deadline,
      orderType: customOrders.orderType,
      dlpFileUrl: dlp.fileUrl,
    })
    .from(customOrderItems)
    .innerJoin(customOrders, eq(customOrders.id, customOrderItems.orderId))
    .leftJoin(dlp, and(eq(dlp.orderId, customOrderItems.orderId), eq(dlp.type, "COT_DLP")))
    .where(and(eq(customOrderItems.assigneeId, userId), inArray(customOrderItems.status, statuses)))
    .orderBy(asc(customOrders.deadline));
  return rows;
}

export type MyRedAlertCot = {
  id: string;
  type: DeliverableType;
  customerName: string;
  subjectName: string | null;
  topic: string | null;
  deadline: string;
  redAlertNote: string | null;
};

/**
 * Red-alert COT deliverables assigned to this editor that aren't done yet — a
 * customer urgently waiting for their files. Powers the editor's dashboard
 * banner so they prioritize these. Soonest deadline first.
 */
export async function getMyRedAlertCotItems(userId: string): Promise<MyRedAlertCot[]> {
  return db
    .select({
      id: customOrderItems.id,
      type: customOrderItems.type,
      customerName: customOrders.customerName,
      subjectName: customOrders.subjectName,
      topic: customOrders.topic,
      deadline: customOrders.deadline,
      redAlertNote: customOrders.redAlertNote,
    })
    .from(customOrderItems)
    .innerJoin(customOrders, eq(customOrders.id, customOrderItems.orderId))
    .where(
      and(
        eq(customOrderItems.assigneeId, userId),
        eq(customOrders.redAlert, true),
        inArray(customOrderItems.status, ["claimed", "in_review", "revision"]),
      ),
    )
    .orderBy(asc(customOrders.deadline));
}

export type CotItemView = {
  id: string;
  type: "DLP" | "PPT" | "COT_DLP" | "COT_PPT";
  status: string;
  assigneeName: string | null;
  fileUrl: string | null;
  scheduledFor: string | null;
  sentAt: string | null;
};

export type CotOrderView = {
  id: string;
  customerName: string;
  grade: number | null;
  subjectName: string | null;
  topic: string | null;
  competency: string | null;
  indicator: string | null;
  lessonFor: string | null;
  customerEmail: string | null;
  notes: string | null;
  payment: string | null;
  orderType: "rush" | "regular";
  workKind: "new" | "align";
  orderDate: string;
  deadline: string;
  priority: PriorityLevel;
  daysLeft: number;
  completed: boolean;
  // All deliverables are approved (QA'd, points awarded) but at least one has not
  // been sent/uploaded to the customer yet — the "for sending" state.
  readyToSend: boolean;
  // Red alert: customer urgently waiting for files. Flagged by sales/admin/owner.
  redAlert: boolean;
  redAlertNote: string | null;
  redAlertByName: string | null;
  redAlertAt: string | null;
  items: CotItemView[];
};

async function loadOrders(orderRows: (typeof customOrders.$inferSelect)[]): Promise<CotOrderView[]> {
  if (orderRows.length === 0) return [];

  const assignee = aliasedTable(users, "assignee");
  const itemRows = await db
    .select({
      id: customOrderItems.id,
      orderId: customOrderItems.orderId,
      type: customOrderItems.type,
      status: customOrderItems.status,
      fileUrl: customOrderItems.fileUrl,
      assigneeName: assignee.fullName,
      scheduledFor: customOrderItems.scheduledFor,
      uploadedAt: customOrderItems.uploadedAt,
    })
    .from(customOrderItems)
    .leftJoin(assignee, eq(assignee.id, customOrderItems.assigneeId))
    .where(inArray(customOrderItems.orderId, orderRows.map((o) => o.id)));

  // Resolve the names of whoever raised each red alert, in one lookup.
  const flaggerIds = [...new Set(orderRows.map((o) => o.redAlertBy).filter((x): x is string => !!x))];
  const flaggerRows = flaggerIds.length
    ? await db.select({ id: users.id, fullName: users.fullName }).from(users).where(inArray(users.id, flaggerIds))
    : [];
  const flaggerName = new Map(flaggerRows.map((u) => [u.id, u.fullName]));

  const itemsByOrder = new Map<string, CotItemView[]>();
  for (const it of itemRows) {
    const list = itemsByOrder.get(it.orderId) ?? [];
    list.push({
      id: it.id,
      type: it.type,
      status: it.status,
      assigneeName: it.assigneeName ?? null,
      fileUrl: it.fileUrl,
      scheduledFor: it.scheduledFor,
      sentAt: it.uploadedAt ? new Date(it.uploadedAt).toISOString() : null,
    });
    itemsByOrder.set(it.orderId, list);
  }

  return orderRows.map((o) => {
    const items = (itemsByOrder.get(o.id) ?? []).sort((a, b) => a.type.localeCompare(b.type));
    const { level, daysLeft } = priorityFor(o.deadline);
    // Delivery state. A deliverable is "done for good" once approved (QA'd, points
    // awarded) or uploaded (sent). The order only leaves the active board once
    // every live deliverable is uploaded (sent to the customer).
    const live = items.filter((i) => i.status !== "cancelled");
    const allQAd = live.length > 0 && live.every((i) => i.status === "approved" || i.status === "uploaded");
    const completed = live.length > 0 && live.every((i) => i.status === "uploaded");
    const readyToSend = allQAd && !completed;
    return {
      id: o.id,
      customerName: o.customerName,
      grade: o.grade,
      subjectName: o.subjectName,
      topic: o.topic,
      competency: o.competency,
      indicator: o.indicator,
      lessonFor: o.lessonFor,
      // Older orders (and Google-Form intakes) kept the customer's email only in
      // the folded notes ("Email: ..."), so fall back to that when the dedicated
      // column is empty — otherwise the card wrongly shows "none".
      customerEmail: o.customerEmail?.trim() || o.notes?.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0] || null,
      notes: o.notes,
      payment: o.payment,
      orderType: o.orderType,
      workKind: o.workKind,
      orderDate: o.orderDate,
      deadline: o.deadline,
      priority: level,
      daysLeft,
      completed,
      readyToSend,
      redAlert: o.redAlert,
      redAlertNote: o.redAlertNote,
      redAlertByName: o.redAlertBy ? flaggerName.get(o.redAlertBy) ?? null : null,
      redAlertAt: o.redAlertAt ? new Date(o.redAlertAt).toISOString() : null,
      items,
    };
  });
}

/** Active COT orders (at least one deliverable not yet approved), soonest deadline first. */
export async function getActiveCotOrders(): Promise<CotOrderView[]> {
  const rows = await db.select().from(customOrders).orderBy(asc(customOrders.deadline));
  const all = await loadOrders(rows);
  return all.filter((o) => !o.completed);
}

/**
 * How many red-alert COT orders are still open (flagged, and at least one
 * deliverable not yet approved) — drives the dashboard banner and the bell
 * alert. An order whose work is all done no longer counts, even if still flagged.
 */
export async function getActiveRedAlertCount(): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(customOrders)
    .where(
      and(
        eq(customOrders.redAlert, true),
        sql`exists (select 1 from ${customOrderItems} i where i.order_id = ${customOrders.id} and i.status <> 'uploaded' and i.status <> 'cancelled')`,
      ),
    );
  return row?.count ?? 0;
}

export type CotBackfillCandidate = {
  id: string;
  customerName: string;
  subjectName: string | null;
  topic: string | null;
  type: DeliverableType;
  status: ItemStatus;
  deadline: string;
  pointsValue: string;
  assigneeName: string | null;
};

/**
 * Not-yet-finished COT order items — the candidates for a COT bulk backfill.
 * Excludes approved/uploaded/cancelled so already-done custom work is never
 * offered for re-crediting. Soonest deadline first.
 */
export async function getCotBackfillCandidates(): Promise<CotBackfillCandidate[]> {
  const rows = await db
    .select({
      id: customOrderItems.id,
      customerName: customOrders.customerName,
      subjectName: customOrders.subjectName,
      topic: customOrders.topic,
      type: customOrderItems.type,
      status: customOrderItems.status,
      deadline: customOrders.deadline,
      pointsValue: customOrderItems.pointsValue,
      assigneeName: users.fullName,
    })
    .from(customOrderItems)
    .innerJoin(customOrders, eq(customOrders.id, customOrderItems.orderId))
    .leftJoin(users, eq(users.id, customOrderItems.assigneeId))
    .where(inArray(customOrderItems.status, ["available", "claimed", "in_review", "revision"]))
    .orderBy(asc(customOrders.deadline), asc(customOrders.customerName));
  return rows as CotBackfillCandidate[];
}

/**
 * Completed COT orders (both deliverables approved) — the customer/transaction
 * archive, newest first, so finished orders stay viewable with full details.
 */
export async function getCompletedCotOrders(): Promise<CotOrderView[]> {
  const rows = await db.select().from(customOrders).orderBy(desc(customOrders.orderDate));
  const all = await loadOrders(rows);
  return all.filter((o) => o.completed);
}

/** A completed COT order tagged with the term its order date falls within. */
export type CotLibraryOrder = CotOrderView & { termName: string; termSortKey: string };

export type PublicCotLesson = {
  id: string;
  termName: string;
  termSortKey: string;
  grade: number | null;
  subjectName: string | null;
  topic: string | null;
  competency: string | null;
  indicator: string | null;
  lessonFor: string | null;
  /** Week number the customer chose on the order form. Stored in the order's
      notes ("Week: N"), so we parse it out for the public filter. */
  week: string | null;
};

/**
 * The Available Library stripped to non-sensitive fields, for the PUBLIC
 * shareable page — no customer names, payment, editors, notes, or files. Just
 * the catalog of finished lessons teachers can browse.
 */
export async function getPublicCotLibrary(): Promise<PublicCotLesson[]> {
  const orders = await getCotLibrary();
  return orders.map((o) => {
    // Week has no dedicated column — it's folded into notes as "Week: N". Notes
    // come in two shapes: newline-separated (web form) and pipe-separated on one
    // line (Google Form intake), so capture only the week NUMBER, not the rest of
    // the line.
    const weekMatch = o.notes?.match(/Week:?\s*(\d+)/i);
    // termName / termSortKey are already normalized to "Term N" in getCotLibrary.
    return {
      id: o.id,
      termName: o.termName,
      termSortKey: o.termSortKey,
      grade: o.grade,
      subjectName: o.subjectName,
      topic: o.topic,
      competency: o.competency,
      indicator: o.indicator,
      lessonFor: o.lessonFor,
      week: weekMatch ? weekMatch[1].trim() : null,
    };
  });
}

/**
 * Completed COT orders — the available library of finished topics/indicators.
 * Each order is tagged with the school term whose date range contains its
 * order date, so the library can be grouped per term (and then per grade).
 */
export async function getCotLibrary(): Promise<CotLibraryOrder[]> {
  const rows = await db.select().from(customOrders).orderBy(asc(customOrders.grade), asc(customOrders.subjectName));
  const all = await loadOrders(rows);
  // A lesson is "available" once every deliverable is QA'd/approved — whether or
  // not it has already been sent to the customer who ordered it. (completed means
  // all files were sent; readyToSend means approved but not all sent yet.)
  const completed = all.filter((o) => o.completed || o.readyToSend);

  const termRows = await db.select().from(terms).orderBy(asc(terms.startDate), asc(terms.name));

  return completed.map((o) => {
    // Date columns come back as "YYYY-MM-DD" strings, so lexical comparison is
    // chronological. Prefer a closed [start, end] window; fall back to an
    // open-ended term that has only a start date.
    const term =
      termRows.find((t) => t.startDate && t.endDate && o.orderDate >= t.startDate && o.orderDate <= t.endDate) ??
      termRows.find((t) => t.startDate && !t.endDate && o.orderDate >= t.startDate);
    const dateName = term ? `${term.name} · ${term.schoolYear}` : "Unscheduled";
    // Prefer the TERM the customer actually chose on the form ("Term: N" in the
    // folded notes) — a customer can order a Term 3 lesson any time, so the order
    // date is not a reliable term. Notes store it in several shapes
    // ("Term: Term 3", "TERM: 2", "Term: 1"); normalize to a single 1–3 number and
    // display "Term N". Fall back to the date-derived term number, then its name.
    const noteTermNum = o.notes?.match(/Term:\s*(?:Term\s*)?([1-3])\b/i)?.[1];
    const dateTermNum = dateName.match(/Term\s*([1-3])/i)?.[1];
    const termNum = noteTermNum ?? dateTermNum ?? null;
    return {
      ...o,
      termName: termNum ? `Term ${termNum}` : dateName,
      termSortKey: termNum ?? (term?.startDate ?? "9999-12-31"),
    };
  });
}

/** Whether an active order's topic/competency already exists in the library. */
export type LibraryMatch = { byTopic: boolean; byCompetency: boolean };

const normKey = (s: string | null) =>
  (s ?? "").toLowerCase().replace(/\s+/g, " ").trim().replace(/[.,;:]+$/, "");

/**
 * For each given order id, flags whether a FINISHED lesson with the same grade
 * and the same topic (or competency) already exists in the Available Library —
 * so staff can reuse/align it instead of making a new one from scratch. Matching
 * is per grade and case/space-insensitive.
 */
export async function getLibraryMatches(
  orders: { id: string; grade: number | null; topic: string | null; competency: string | null }[],
): Promise<Record<string, LibraryMatch>> {
  if (orders.length === 0) return {};
  const library = await getCotLibrary();
  const libTopics = new Set<string>();
  const libComps = new Set<string>();
  for (const l of library) {
    const g = l.grade ?? "";
    if (l.topic) libTopics.add(`${g}::${normKey(l.topic)}`);
    if (l.competency) libComps.add(`${g}::${normKey(l.competency)}`);
  }
  const out: Record<string, LibraryMatch> = {};
  for (const o of orders) {
    const g = o.grade ?? "";
    const byTopic = !!o.topic && libTopics.has(`${g}::${normKey(o.topic)}`);
    const byCompetency = !!o.competency && libComps.has(`${g}::${normKey(o.competency)}`);
    if (byTopic || byCompetency) out[o.id] = { byTopic, byCompetency };
  }
  return out;
}
