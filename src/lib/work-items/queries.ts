import { and, asc, eq, ne, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { db } from "@/db/client";
import { customOrderItems, customOrders, scheduleTasks, staffAvailability, workItems, subjects, users, terms, termOfferings } from "@/db/schema";
import type { DeliverableType, ItemStatus } from "@/lib/constants";
import { getScheduleActivity, type ScheduleActivityEntry } from "@/lib/schedule/activity";

export type AvailabilityKind = "day_off" | "vacation" | "school" | "absent";

export type StaffAvailability = {
  editorId: string;
  editorName: string;
  date: string;
  kind: AvailabilityKind;
  note: string | null;
};

/** Staff non-working days (day off / vacation / school / absent) in [from, to]. */
export async function getStaffAvailability(from: string, to: string): Promise<StaffAvailability[]> {
  const rows = await db
    .select({
      editorId: staffAvailability.editorId,
      editorName: users.fullName,
      date: staffAvailability.date,
      kind: staffAvailability.kind,
      note: staffAvailability.note,
    })
    .from(staffAvailability)
    .innerJoin(users, eq(users.id, staffAvailability.editorId))
    .where(and(sql`${staffAvailability.date} >= ${from}`, sql`${staffAvailability.date} <= ${to}`))
    .limit(2000);
  return rows as StaffAvailability[];
}

export type BoardFilters = {
  termId?: string;
  grade?: number;
  subjectId?: string;
  weekNumber?: number;
  type?: DeliverableType;
  status?: ItemStatus;
  assigneeId?: string | "unassigned";
  availableOnly?: boolean;
  overdueOnly?: boolean;
};

export type BoardItem = {
  id: string;
  termId: string;
  termName: string;
  grade: number;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  weekNumber: number;
  type: DeliverableType;
  status: ItemStatus;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  pointsValue: string;
  pointsAwarded: string | null;
  fileUrl: string | null;
  notes: string | null;
  scheduleNote: string | null;
  revisionCount: number;
  version: number;
};

const boardColumns = {
  id: workItems.id,
  termId: workItems.termId,
  termName: terms.name,
  grade: workItems.grade,
  subjectId: workItems.subjectId,
  subjectName: subjects.name,
  subjectCode: subjects.shortCode,
  weekNumber: workItems.weekNumber,
  type: workItems.type,
  status: workItems.status,
  assigneeId: workItems.assigneeId,
  assigneeName: users.fullName,
  dueDate: workItems.dueDate,
  pointsValue: workItems.pointsValue,
  pointsAwarded: workItems.pointsAwarded,
  fileUrl: workItems.fileUrl,
  notes: workItems.notes,
  scheduleNote: workItems.scheduleNote,
  revisionCount: workItems.revisionCount,
  version: workItems.version,
};

function buildConditions(filters: BoardFilters): SQL[] {
  const conditions: SQL[] = [];
  if (filters.termId) conditions.push(eq(workItems.termId, filters.termId));
  if (filters.grade) conditions.push(eq(workItems.grade, filters.grade));
  if (filters.subjectId) conditions.push(eq(workItems.subjectId, filters.subjectId));
  if (filters.weekNumber) conditions.push(eq(workItems.weekNumber, filters.weekNumber));
  if (filters.type) conditions.push(eq(workItems.type, filters.type));
  if (filters.status) conditions.push(eq(workItems.status, filters.status));
  if (filters.assigneeId === "unassigned") {
    conditions.push(sql`${workItems.assigneeId} is null`);
  } else if (filters.assigneeId) {
    conditions.push(eq(workItems.assigneeId, filters.assigneeId));
  }
  if (filters.availableOnly) conditions.push(eq(workItems.status, "available"));
  if (filters.overdueOnly) {
    conditions.push(sql`${workItems.dueDate} < current_date and ${workItems.status} not in ('approved','uploaded','cancelled')`);
  }
  return conditions;
}

export async function getBoardItems(filters: BoardFilters): Promise<BoardItem[]> {
  const conditions = buildConditions(filters);

  const rows = await db
    .select(boardColumns)
    .from(workItems)
    .innerJoin(subjects, eq(subjects.id, workItems.subjectId))
    .innerJoin(terms, eq(terms.id, workItems.termId))
    .leftJoin(users, eq(users.id, workItems.assigneeId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(workItems.dueDate), asc(workItems.grade), asc(subjects.name), asc(workItems.weekNumber))
    .limit(1000);

  return rows;
}

/**
 * Not-yet-finished catalog items matching the filters — the candidates for a
 * bulk backfill. Excludes approved/uploaded/cancelled so already-done work is
 * never offered for re-crediting.
 */
export async function getBackfillCandidates(filters: BoardFilters): Promise<BoardItem[]> {
  const conditions = buildConditions(filters);
  conditions.push(sql`${workItems.status} not in ('approved','uploaded','cancelled')`);

  return db
    .select(boardColumns)
    .from(workItems)
    .innerJoin(subjects, eq(subjects.id, workItems.subjectId))
    .innerJoin(terms, eq(terms.id, workItems.termId))
    .leftJoin(users, eq(users.id, workItems.assigneeId))
    .where(and(...conditions))
    .orderBy(asc(workItems.grade), asc(subjects.name), asc(workItems.weekNumber), asc(workItems.type))
    .limit(1000);
}

/**
 * A single card on the Project Schedule, whether it comes from the catalog
 * (DLP/PPT work items) or a COT order. `dueDate` is the deadline that places it
 * on a day. `kind`/`actionRefId` tell the UI which action to call when the owner
 * reschedules it or edits its note (a work item vs. a COT order).
 */
export type ScheduleEntry = {
  kind: "catalog" | "cot";
  id: string; // unique per card
  actionRefId: string; // work item id (catalog) or custom order id (cot)
  type: DeliverableType;
  status: ItemStatus;
  dueDate: string;
  assigneeId: string | null;
  assigneeName: string | null;
  termName: string | null; // catalog term; null for COT
  title: string; // catalog: subject; cot: customer name
  subtitle: string; // catalog: "Grade X · Week Y"; cot: subject · topic
  // Points this deliverable is worth on approval — so the schedule can show how
  // many points a day of assigned work could earn. Catalog uses its stored
  // points value; each COT deliverable is 0.5.
  points: number;
  scheduleNote: string | null;
  cotWorkKind: "new" | "align" | null; // COT only: brand-new work vs. alignment
  // COT red alert: customer urgently waiting for files. Catalog items are false.
  redAlert: boolean;
  redAlertNote: string | null;
  // The paired deliverable (DLP↔PPT) so, e.g., a PPT editor sees who has the
  // DLP file. Null when there is no counterpart.
  counterpartType: DeliverableType | null;
  counterpartAssigneeName: string | null;
  // Real deadline is before today — kept even when the card is rolled onto
  // today's column so the "overdue" flag still shows.
  overdue: boolean;
  // Recent Project Schedule actions on this deliverable (who scheduled/assigned/
  // sent back for revision), newest first — shown on hover/click of the card.
  activity: ScheduleActivityEntry[];
};

/**
 * Entries for the project schedule in [from, to], keyed by their deadline.
 * Catalog items appear once they have a deadline; COT orders always carry one.
 * The whole lifecycle is shown so the grid is colour-codeable by status
 * (available → uploaded); only cancelled work drops off. A term filter narrows
 * to catalog items of that term (COT orders aren't term-bound, so they show only
 * in the combined "all terms" view).
 */
export async function getScheduleItems(
  from: string,
  to: string,
  filters: { termId?: string; assigneeId?: string; today?: string } = {},
): Promise<ScheduleEntry[]> {
  // Items show on their own scheduled day only — nothing is auto-rolled onto
  // today, so an overdue item is (re)scheduled manually by moving its date.
  // `today` still drives the "overdue" flag (real deadline earlier than today).
  const today = filters.today ?? from;

  const catalogConditions: SQL[] = [
    sql`${workItems.dueDate} is not null`,
    sql`${workItems.dueDate} >= ${from}`,
    sql`${workItems.dueDate} <= ${to}`,
    sql`${workItems.status} <> 'cancelled'`,
  ];
  if (filters.termId) catalogConditions.push(eq(workItems.termId, filters.termId));
  if (filters.assigneeId) catalogConditions.push(eq(workItems.assigneeId, filters.assigneeId));

  // The paired deliverable for the same lesson (same term/grade/subject/week,
  // opposite type) — so a PPT card can show who has the DLP, and vice versa.
  const sibling = alias(workItems, "sibling");
  const siblingUser = alias(users, "sibling_user");

  const catalogRows = await db
    .select({
      id: workItems.id,
      type: workItems.type,
      status: workItems.status,
      dueDate: workItems.dueDate,
      assigneeId: workItems.assigneeId,
      assigneeName: users.fullName,
      termName: terms.name,
      grade: workItems.grade,
      weekNumber: workItems.weekNumber,
      subjectName: subjects.name,
      subjectCode: subjects.shortCode,
      pointsValue: workItems.pointsValue,
      scheduleNote: workItems.scheduleNote,
      counterpartType: sibling.type,
      counterpartAssigneeName: siblingUser.fullName,
    })
    .from(workItems)
    .innerJoin(subjects, eq(subjects.id, workItems.subjectId))
    .innerJoin(terms, eq(terms.id, workItems.termId))
    .leftJoin(users, eq(users.id, workItems.assigneeId))
    .leftJoin(
      sibling,
      and(
        eq(sibling.termId, workItems.termId),
        eq(sibling.grade, workItems.grade),
        eq(sibling.subjectId, workItems.subjectId),
        eq(sibling.weekNumber, workItems.weekNumber),
        ne(sibling.type, workItems.type),
      ),
    )
    .leftJoin(siblingUser, eq(siblingUser.id, sibling.assigneeId))
    .where(and(...catalogConditions))
    .orderBy(asc(workItems.dueDate), asc(workItems.grade), asc(subjects.name), asc(workItems.weekNumber))
    .limit(2000);

  const catalog: ScheduleEntry[] = catalogRows.map((r) => ({
    kind: "catalog",
    id: r.id,
    actionRefId: r.id,
    type: r.type,
    status: r.status,
    dueDate: r.dueDate as string,
    assigneeId: r.assigneeId,
    assigneeName: r.assigneeName,
    termName: r.termName,
    title: r.subjectCode || r.subjectName,
    subtitle: `Grade ${r.grade} · Week ${r.weekNumber}`,
    points: Number(r.pointsValue ?? 0),
    scheduleNote: r.scheduleNote,
    cotWorkKind: null,
    redAlert: false,
    redAlertNote: null,
    counterpartType: r.counterpartType ?? null,
    counterpartAssigneeName: r.counterpartAssigneeName ?? null,
    overdue: (r.dueDate as string) < today,
    activity: [],
  }));

  // COT orders aren't tied to a term, so only include them in the combined view.
  if (filters.termId) return attachActivity(catalog);

  // A COT item lands on its own scheduled_for when set, otherwise the order deadline.
  const cotPlanned = sql`coalesce(${customOrderItems.scheduledFor}, ${customOrders.deadline})`;
  const cotConditions: SQL[] = [
    sql`${cotPlanned} >= ${from}`,
    sql`${cotPlanned} <= ${to}`,
    sql`${customOrderItems.status} <> 'cancelled'`,
  ];
  if (filters.assigneeId) cotConditions.push(eq(customOrderItems.assigneeId, filters.assigneeId));

  // The other deliverable in the same COT order (DLP↔PPT) and its editor.
  const cotSibling = alias(customOrderItems, "cot_sibling");
  const cotSiblingUser = alias(users, "cot_sibling_user");

  const cotRows = await db
    .select({
      id: customOrderItems.id,
      orderId: customOrders.id,
      type: customOrderItems.type,
      status: customOrderItems.status,
      plannedFor: sql<string>`${cotPlanned}`,
      pointsValue: customOrderItems.pointsValue,
      assigneeId: customOrderItems.assigneeId,
      assigneeName: users.fullName,
      customerName: customOrders.customerName,
      grade: customOrders.grade,
      subjectName: customOrders.subjectName,
      topic: customOrders.topic,
      scheduleNote: customOrders.scheduleNote,
      workKind: customOrders.workKind,
      redAlert: customOrders.redAlert,
      redAlertNote: customOrders.redAlertNote,
      counterpartType: cotSibling.type,
      counterpartAssigneeName: cotSiblingUser.fullName,
    })
    .from(customOrderItems)
    .innerJoin(customOrders, eq(customOrders.id, customOrderItems.orderId))
    .leftJoin(users, eq(users.id, customOrderItems.assigneeId))
    .leftJoin(
      cotSibling,
      and(eq(cotSibling.orderId, customOrderItems.orderId), ne(cotSibling.type, customOrderItems.type)),
    )
    .leftJoin(cotSiblingUser, eq(cotSiblingUser.id, cotSibling.assigneeId))
    .where(and(...cotConditions))
    .orderBy(asc(sql`${cotPlanned}`))
    .limit(2000);

  const cot: ScheduleEntry[] = cotRows.map((r) => {
    const parts = [r.grade ? `Grade ${r.grade}` : null, r.subjectName, r.topic].filter(Boolean);
    return {
      kind: "cot",
      id: r.id,
      actionRefId: r.orderId,
      type: r.type,
      status: r.status,
      dueDate: r.plannedFor,
      assigneeId: r.assigneeId,
      assigneeName: r.assigneeName,
      termName: null,
      title: r.customerName,
      subtitle: parts.length ? parts.join(" · ") : "Custom order",
      // The deliverable's own stored points value (set from settings at
      // creation) — so the schedule reflects 0.5 or 0.25 per the item itself.
      points: Number(r.pointsValue ?? 0),
      scheduleNote: r.scheduleNote,
      cotWorkKind: r.workKind,
      redAlert: r.redAlert,
      redAlertNote: r.redAlertNote,
      counterpartType: r.counterpartType ?? null,
      counterpartAssigneeName: r.counterpartAssigneeName ?? null,
      overdue: r.plannedFor < today,
      activity: [],
    };
  });

  return attachActivity([...catalog, ...cot]);
}

/** Fills each entry's `activity` from the schedule-event log, in one lookup. */
async function attachActivity(entries: ScheduleEntry[]): Promise<ScheduleEntry[]> {
  const activity = await getScheduleActivity(entries.map((e) => e.id));
  for (const e of entries) e.activity = activity.get(e.id) ?? [];
  return entries;
}

export type DailyEntry = {
  id: string;
  editorId: string | null;
  editorName: string | null;
  type: DeliverableType;
  status: ItemStatus;
  bucket: "submitted" | "pending";
  task: string;
  termName: string | null;
};

/**
 * A day's work log by actual activity: what each editor SUBMITTED on `date`
 * (by submitted_at, in PH time), plus their still-pending work due on or before
 * that day (claimed/back-job items not yet submitted that day). Powers the Daily
 * Report so managers see real submissions and outstanding items.
 */
export async function getDailyLog(date: string): Promise<DailyEntry[]> {
  const submittedOn = (col: SQLWrapper) => sql`(${col} at time zone 'Asia/Manila')::date = ${date}`;

  const catalogRows = await db
    .select({
      id: workItems.id,
      editorId: workItems.assigneeId,
      editorName: users.fullName,
      type: workItems.type,
      status: workItems.status,
      termName: terms.name,
      grade: workItems.grade,
      weekNumber: workItems.weekNumber,
      subjectName: subjects.name,
      subjectCode: subjects.shortCode,
      submittedToday: sql<boolean>`(${workItems.submittedAt} is not null and ${submittedOn(workItems.submittedAt)})`,
    })
    .from(workItems)
    .innerJoin(subjects, eq(subjects.id, workItems.subjectId))
    .innerJoin(terms, eq(terms.id, workItems.termId))
    .leftJoin(users, eq(users.id, workItems.assigneeId))
    .where(
      and(
        sql`${workItems.status} <> 'cancelled'`,
        sql`(
          (${workItems.submittedAt} is not null and ${submittedOn(workItems.submittedAt)})
          or (${workItems.status} in ('claimed','revision') and ${workItems.dueDate} is not null and ${workItems.dueDate} <= ${date})
        )`,
      ),
    )
    .limit(2000);

  const catalog: DailyEntry[] = catalogRows.map((r) => ({
    id: r.id,
    editorId: r.editorId,
    editorName: r.editorName,
    type: r.type,
    status: r.status,
    bucket: r.submittedToday ? "submitted" : "pending",
    task: `${r.subjectCode || r.subjectName} · Grade ${r.grade} · Week ${r.weekNumber}`,
    termName: r.termName,
  }));

  const cotRows = await db
    .select({
      id: customOrderItems.id,
      editorId: customOrderItems.assigneeId,
      editorName: users.fullName,
      type: customOrderItems.type,
      status: customOrderItems.status,
      customerName: customOrders.customerName,
      grade: customOrders.grade,
      subjectName: customOrders.subjectName,
      topic: customOrders.topic,
      planned: sql<string>`coalesce(${customOrderItems.scheduledFor}, ${customOrders.deadline})`,
      submittedToday: sql<boolean>`(${customOrderItems.submittedAt} is not null and ${submittedOn(customOrderItems.submittedAt)})`,
    })
    .from(customOrderItems)
    .innerJoin(customOrders, eq(customOrders.id, customOrderItems.orderId))
    .leftJoin(users, eq(users.id, customOrderItems.assigneeId))
    .where(
      and(
        sql`${customOrderItems.status} <> 'cancelled'`,
        sql`(
          (${customOrderItems.submittedAt} is not null and ${submittedOn(customOrderItems.submittedAt)})
          or (${customOrderItems.status} in ('claimed','revision') and coalesce(${customOrderItems.scheduledFor}, ${customOrders.deadline}) <= ${date})
        )`,
      ),
    )
    .limit(2000);

  const cot: DailyEntry[] = cotRows.map((r) => ({
    id: r.id,
    editorId: r.editorId,
    editorName: r.editorName,
    type: r.type,
    status: r.status,
    bucket: r.submittedToday ? "submitted" : "pending",
    task: `${r.customerName} — ${[r.grade ? `Grade ${r.grade}` : null, r.subjectName, r.topic].filter(Boolean).join(" · ") || "Custom order"}`,
    termName: null,
  }));

  return [...catalog, ...cot];
}

export type UploadRow = {
  week: number;
  subjectId: string;
  subjectName: string;
  type: DeliverableType;
  status: ItemStatus;
  assigneeName: string | null;
  approvedByName: string | null;
  uploadedByName: string | null;
  scheduleNote: string | null;
};

/** DLP + PPT items for a term/grade, for the upload-completion tracker. */
export async function getUploadMatrix(termId: string, grade: number): Promise<UploadRow[]> {
  return db
    .select({
      week: workItems.weekNumber,
      subjectId: workItems.subjectId,
      subjectName: subjects.name,
      type: workItems.type,
      status: workItems.status,
      assigneeName: users.fullName,
      // Who moved the item to approved / uploaded (owner or admin), from the log.
      approvedByName: sql<string | null>`(
        select u_appr.full_name from work_item_events ev_appr
        join users u_appr on u_appr.id = ev_appr.actor_id
        where ev_appr.work_item_id = ${workItems.id} and ev_appr.to_status = 'approved'
        order by ev_appr.created_at desc limit 1
      )`,
      uploadedByName: sql<string | null>`(
        select u_up.full_name from work_item_events ev_up
        join users u_up on u_up.id = ev_up.actor_id
        where ev_up.work_item_id = ${workItems.id} and ev_up.to_status = 'uploaded'
        order by ev_up.created_at desc limit 1
      )`,
      scheduleNote: workItems.scheduleNote,
    })
    .from(workItems)
    .innerJoin(subjects, eq(subjects.id, workItems.subjectId))
    .leftJoin(users, eq(users.id, workItems.assigneeId))
    .where(and(eq(workItems.termId, termId), eq(workItems.grade, grade), sql`${workItems.type} in ('DLP','PPT')`))
    .orderBy(asc(workItems.weekNumber), asc(subjects.name))
    .limit(3000);
}

export type TaskPriority = "high" | "medium" | "low";
export type ScheduleTask = {
  id: string;
  userId: string;
  date: string;
  title: string;
  done: boolean;
  priority: TaskPriority;
};

/** Personal admin checklist items in [from, to], for the Project Schedule. */
export async function getScheduleTasks(from: string, to: string): Promise<ScheduleTask[]> {
  const rows = await db
    .select({
      id: scheduleTasks.id,
      userId: scheduleTasks.userId,
      date: scheduleTasks.date,
      title: scheduleTasks.title,
      done: scheduleTasks.done,
      priority: scheduleTasks.priority,
    })
    .from(scheduleTasks)
    .where(and(sql`${scheduleTasks.date} >= ${from}`, sql`${scheduleTasks.date} <= ${to}`))
    .orderBy(asc(scheduleTasks.createdAt));
  return rows.map((r) => ({ ...r, priority: (r.priority as TaskPriority) ?? "medium" }));
}

export async function getTermGrades(termId: string) {
  const rows = await db
    .selectDistinct({ grade: termOfferings.grade })
    .from(termOfferings)
    .where(eq(termOfferings.termId, termId))
    .orderBy(asc(termOfferings.grade));
  return rows.map((r) => r.grade);
}

export async function getGradeSubjects(termId: string, grade: number) {
  const rows = await db
    .select({ id: subjects.id, name: subjects.name, shortCode: subjects.shortCode })
    .from(termOfferings)
    .innerJoin(subjects, eq(subjects.id, termOfferings.subjectId))
    .where(and(eq(termOfferings.termId, termId), eq(termOfferings.grade, grade)))
    .orderBy(asc(subjects.name));
  return rows;
}

export async function getMatrixItems(termId: string, grade: number, type: DeliverableType) {
  return db
    .select(boardColumns)
    .from(workItems)
    .innerJoin(subjects, eq(subjects.id, workItems.subjectId))
    .innerJoin(terms, eq(terms.id, workItems.termId))
    .leftJoin(users, eq(users.id, workItems.assigneeId))
    .where(and(eq(workItems.termId, termId), eq(workItems.grade, grade), eq(workItems.type, type)))
    .orderBy(asc(subjects.name), asc(workItems.weekNumber));
}

export async function getMyWorkItems(assigneeId: string, statuses: ItemStatus[]) {
  const rows = await db
    .select(boardColumns)
    .from(workItems)
    .innerJoin(subjects, eq(subjects.id, workItems.subjectId))
    .innerJoin(terms, eq(terms.id, workItems.termId))
    .leftJoin(users, eq(users.id, workItems.assigneeId))
    .where(and(eq(workItems.assigneeId, assigneeId), sql`${workItems.status} in (${sql.join(statuses.map((s) => sql`${s}`), sql`, `)})`))
    .orderBy(asc(workItems.dueDate));
  return rows;
}

export async function getReviewQueueItems() {
  return db
    .select(boardColumns)
    .from(workItems)
    .innerJoin(subjects, eq(subjects.id, workItems.subjectId))
    .innerJoin(terms, eq(terms.id, workItems.termId))
    .leftJoin(users, eq(users.id, workItems.assigneeId))
    .where(eq(workItems.status, "in_review"))
    .orderBy(asc(workItems.submittedAt));
}

/** Catalog items sent back for revision (back jobs), newest first. */
export async function getRevisionItems() {
  return db
    .select(boardColumns)
    .from(workItems)
    .innerJoin(subjects, eq(subjects.id, workItems.subjectId))
    .innerJoin(terms, eq(terms.id, workItems.termId))
    .leftJoin(users, eq(users.id, workItems.assigneeId))
    .where(eq(workItems.status, "revision"))
    .orderBy(asc(workItems.updatedAt));
}

export type BackjobEntry = {
  id: string;
  kind: "catalog" | "cot";
  type: DeliverableType;
  date: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  title: string;
  subtitle: string;
  scheduleNote: string | null;
};

/**
 * Every deliverable currently in revision (a back job), catalog + COT, with the
 * day it's scheduled on — independent of any date window, so the Project
 * Schedule can always surface pending back jobs even when their deadline is in
 * the past. Soonest date first.
 */
export async function getScheduleBackjobs(): Promise<BackjobEntry[]> {
  const [catalogRows, cotRows] = await Promise.all([
    db
      .select({
        id: workItems.id,
        type: workItems.type,
        dueDate: workItems.dueDate,
        assigneeId: workItems.assigneeId,
        assigneeName: users.fullName,
        termName: terms.name,
        grade: workItems.grade,
        weekNumber: workItems.weekNumber,
        subjectName: subjects.name,
        scheduleNote: workItems.scheduleNote,
      })
      .from(workItems)
      .innerJoin(subjects, eq(subjects.id, workItems.subjectId))
      .innerJoin(terms, eq(terms.id, workItems.termId))
      .leftJoin(users, eq(users.id, workItems.assigneeId))
      .where(eq(workItems.status, "revision")),
    db
      .select({
        id: customOrderItems.id,
        type: customOrderItems.type,
        planned: sql<string>`coalesce(${customOrderItems.scheduledFor}, ${customOrders.deadline})`,
        assigneeId: customOrderItems.assigneeId,
        assigneeName: users.fullName,
        customerName: customOrders.customerName,
        grade: customOrders.grade,
        subjectName: customOrders.subjectName,
        topic: customOrders.topic,
        scheduleNote: customOrders.scheduleNote,
      })
      .from(customOrderItems)
      .innerJoin(customOrders, eq(customOrders.id, customOrderItems.orderId))
      .leftJoin(users, eq(users.id, customOrderItems.assigneeId))
      .where(eq(customOrderItems.status, "revision")),
  ]);

  const catalog: BackjobEntry[] = catalogRows.map((r) => ({
    id: r.id,
    kind: "catalog",
    type: r.type,
    date: r.dueDate,
    assigneeId: r.assigneeId,
    assigneeName: r.assigneeName,
    title: r.subjectName,
    subtitle: [r.termName, `Grade ${r.grade}`, `Week ${r.weekNumber}`].filter(Boolean).join(" · "),
    scheduleNote: r.scheduleNote,
  }));
  const cot: BackjobEntry[] = cotRows.map((r) => ({
    id: r.id,
    kind: "cot",
    type: r.type,
    date: r.planned,
    assigneeId: r.assigneeId,
    assigneeName: r.assigneeName,
    title: r.customerName,
    subtitle: ["COT", r.grade ? `Grade ${r.grade}` : null, r.subjectName, r.topic].filter(Boolean).join(" · "),
    scheduleNote: r.scheduleNote,
  }));

  return [...catalog, ...cot].sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));
}

export async function getApprovedReadyToUpload() {
  return db
    .select(boardColumns)
    .from(workItems)
    .innerJoin(subjects, eq(subjects.id, workItems.subjectId))
    .innerJoin(terms, eq(terms.id, workItems.termId))
    .leftJoin(users, eq(users.id, workItems.assigneeId))
    .where(eq(workItems.status, "approved"))
    .orderBy(asc(workItems.approvedAt));
}

export async function getDashboardCounts(termId?: string) {
  const base = termId ? and(eq(workItems.termId, termId)) : undefined;

  const [statusCounts] = await db
    .select({
      available: sql<number>`count(*) filter (where ${workItems.status} = 'available')::int`,
      claimed: sql<number>`count(*) filter (where ${workItems.status} = 'claimed')::int`,
      inReview: sql<number>`count(*) filter (where ${workItems.status} = 'in_review')::int`,
      approved: sql<number>`count(*) filter (where ${workItems.status} = 'approved')::int`,
      uploaded: sql<number>`count(*) filter (where ${workItems.status} = 'uploaded')::int`,
      overdue: sql<number>`count(*) filter (where ${overdueCondition()})::int`,
      dueSoon: sql<number>`count(*) filter (where ${dueSoonCondition()})::int`,
      atRisk: sql<number>`count(*) filter (where ${atRiskCondition()})::int`,
    })
    .from(workItems)
    .where(base);

  return statusCounts;
}

// Deadline buckets (spec §6.3) — used by the dashboard. Approved/uploaded/
// cancelled count as done, so they never show as overdue or due-soon.
export function overdueCondition() {
  return sql`${workItems.dueDate} < current_date and ${workItems.status} not in ('approved','uploaded','cancelled')`;
}
export function dueSoonCondition() {
  return sql`${workItems.dueDate} >= current_date and ${workItems.dueDate} <= current_date + interval '3 days' and ${workItems.status} not in ('approved','uploaded','cancelled')`;
}
export function atRiskCondition() {
  return sql`${workItems.status} = 'available' and ${workItems.dueDate} >= current_date and ${workItems.dueDate} <= current_date + interval '5 days'`;
}
