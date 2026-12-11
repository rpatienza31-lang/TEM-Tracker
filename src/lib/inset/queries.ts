import { and, asc, eq, gte, lte } from "drizzle-orm";

import { db } from "@/db/client";
import { insetItems, users } from "@/db/schema";

export type InsetEntry = {
  id: string;
  assigneeId: string;
  assigneeName: string | null;
  clientName: string;
  points: number;
  notes: string | null;
  instructionFileUrl: string | null;
  submittedFileUrl: string | null;
  scheduledFor: string;
  status: "pending" | "in_review" | "revision" | "approved";
};

/** INSET tasks scheduled within [from, to], for the Project Schedule grid. */
export async function getScheduleInsets(from: string, to: string): Promise<InsetEntry[]> {
  const rows = await db
    .select({
      id: insetItems.id,
      assigneeId: insetItems.assigneeId,
      assigneeName: users.fullName,
      clientName: insetItems.clientName,
      points: insetItems.points,
      notes: insetItems.notes,
      instructionFileUrl: insetItems.instructionFileUrl,
      submittedFileUrl: insetItems.submittedFileUrl,
      scheduledFor: insetItems.scheduledFor,
      status: insetItems.status,
    })
    .from(insetItems)
    .leftJoin(users, eq(users.id, insetItems.assigneeId))
    .where(and(gte(insetItems.scheduledFor, from), lte(insetItems.scheduledFor, to)))
    .orderBy(asc(insetItems.scheduledFor));

  return rows.map((r) => ({
    id: r.id,
    assigneeId: r.assigneeId,
    assigneeName: r.assigneeName,
    clientName: r.clientName,
    points: Number(r.points),
    notes: r.notes,
    instructionFileUrl: r.instructionFileUrl,
    submittedFileUrl: r.submittedFileUrl,
    scheduledFor: r.scheduledFor,
    status: r.status as InsetEntry["status"],
  }));
}
