import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { insetItems } from "@/db/schema";
import { recordPointAdjustment } from "@/lib/quota/adjustments";

export type InsetActor = { id: string; role: "owner" | "admin" | "sales" | "editor" | "staff" };
export type InsetResult = { ok: true; id?: string } | { ok: false; message: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isAdmin(role: string) {
  return role === "owner" || role === "admin";
}

export type CreateInsetInput = {
  assigneeId: string;
  clientName: string;
  points: number;
  notes?: string | null;
  instructionFileUrl?: string | null;
  scheduledFor: string;
};

/** Admin creates an INSET task on an editor's schedule day. */
export async function createInset(input: CreateInsetInput, actor: InsetActor): Promise<InsetResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can add an INSET." };
  if (!input.assigneeId) return { ok: false, message: "Pick an editor." };
  if (!input.clientName?.trim()) return { ok: false, message: "Client name is required." };
  if (!(input.points > 0)) return { ok: false, message: "Points must be greater than 0." };
  if (!ISO_DATE.test(input.scheduledFor)) return { ok: false, message: "Pick a valid date." };

  const [row] = await db
    .insert(insetItems)
    .values({
      assigneeId: input.assigneeId,
      clientName: input.clientName.trim(),
      points: input.points.toFixed(2),
      notes: input.notes?.trim() || null,
      instructionFileUrl: input.instructionFileUrl?.trim() || null,
      scheduledFor: input.scheduledFor,
      createdBy: actor.id,
    })
    .returning({ id: insetItems.id });
  return { ok: true, id: row.id };
}

/** Admin edits an INSET's details (client, points, notes, files). */
export async function updateInset(
  id: string,
  patch: { clientName?: string; points?: number; notes?: string | null; instructionFileUrl?: string | null },
  actor: InsetActor,
): Promise<InsetResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can edit an INSET." };
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (patch.clientName !== undefined) {
    if (!patch.clientName.trim()) return { ok: false, message: "Client name is required." };
    set.clientName = patch.clientName.trim();
  }
  if (patch.points !== undefined) {
    if (!(patch.points > 0)) return { ok: false, message: "Points must be greater than 0." };
    set.points = patch.points.toFixed(2);
  }
  if (patch.notes !== undefined) set.notes = patch.notes?.trim() || null;
  if (patch.instructionFileUrl !== undefined) set.instructionFileUrl = patch.instructionFileUrl?.trim() || null;
  await db.update(insetItems).set(set).where(eq(insetItems.id, id));
  return { ok: true };
}

/** Admin moves an INSET to a different schedule day. */
export async function setInsetSchedule(id: string, date: string, actor: InsetActor): Promise<InsetResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can reschedule." };
  if (!ISO_DATE.test(date)) return { ok: false, message: "Pick a valid date." };
  await db.update(insetItems).set({ scheduledFor: date, updatedAt: new Date() }).where(eq(insetItems.id, id));
  return { ok: true };
}

/** The assignee submits their finished INSET file for review. */
export async function submitInset(id: string, actor: InsetActor, fileUrl: string): Promise<InsetResult> {
  if (!fileUrl?.trim()) return { ok: false, message: "Paste the finished file link." };
  const [item] = await db.select().from(insetItems).where(eq(insetItems.id, id)).limit(1);
  if (!item) return { ok: false, message: "INSET not found." };
  if (item.assigneeId !== actor.id && !isAdmin(actor.role)) {
    return { ok: false, message: "Only the assigned editor can submit this INSET." };
  }
  if (item.status !== "pending" && item.status !== "revision") {
    return { ok: false, message: "This INSET isn't awaiting submission." };
  }
  await db
    .update(insetItems)
    .set({ status: "in_review", submittedFileUrl: fileUrl.trim(), submittedAt: new Date(), updatedAt: new Date() })
    .where(eq(insetItems.id, id));
  return { ok: true };
}

/** Admin sends a submitted INSET back for revision (reverses points if it was approved). */
export async function requestInsetRevision(id: string, actor: InsetActor): Promise<InsetResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can request a revision." };
  const [item] = await db.select().from(insetItems).where(eq(insetItems.id, id)).limit(1);
  if (!item) return { ok: false, message: "INSET not found." };
  if (item.status !== "in_review" && item.status !== "approved") {
    return { ok: false, message: "Only a submitted or approved INSET can be sent back." };
  }
  if (item.status === "approved" && item.pointsAwarded) {
    await recordPointAdjustment({
      editorId: item.assigneeId,
      points: -Number(item.pointsAwarded),
      note: `INSET reversed: ${item.clientName}`,
      actorId: actor.id,
    });
  }
  await db
    .update(insetItems)
    .set({ status: "revision", approvedAt: null, pointsAwarded: null, updatedAt: new Date() })
    .where(eq(insetItems.id, id));
  return { ok: true };
}

/** Admin approves a submitted INSET and credits its points to the editor's quota. */
export async function approveInset(id: string, actor: InsetActor): Promise<InsetResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can approve." };
  const [item] = await db.select().from(insetItems).where(eq(insetItems.id, id)).limit(1);
  if (!item) return { ok: false, message: "INSET not found." };
  if (item.status !== "in_review") return { ok: false, message: "Only a submitted INSET can be approved." };

  const points = Number(item.points);
  await recordPointAdjustment({
    editorId: item.assigneeId,
    points,
    note: `INSET: ${item.clientName}`,
    actorId: actor.id,
  });
  await db
    .update(insetItems)
    .set({ status: "approved", approvedAt: new Date(), pointsAwarded: points.toFixed(2), updatedAt: new Date() })
    .where(eq(insetItems.id, id));
  return { ok: true };
}

/** Admin un-approves an INSET, reversing its points. */
export async function unapproveInset(id: string, actor: InsetActor): Promise<InsetResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can un-approve." };
  const [item] = await db.select().from(insetItems).where(eq(insetItems.id, id)).limit(1);
  if (!item) return { ok: false, message: "INSET not found." };
  if (item.status !== "approved") return { ok: false, message: "This INSET isn't approved." };
  if (item.pointsAwarded) {
    await recordPointAdjustment({
      editorId: item.assigneeId,
      points: -Number(item.pointsAwarded),
      note: `INSET reversed: ${item.clientName}`,
      actorId: actor.id,
    });
  }
  await db
    .update(insetItems)
    .set({ status: "in_review", approvedAt: null, pointsAwarded: null, updatedAt: new Date() })
    .where(eq(insetItems.id, id));
  return { ok: true };
}

/** Admin deletes an INSET (reversing points first if it was approved). */
export async function deleteInset(id: string, actor: InsetActor): Promise<InsetResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can delete an INSET." };
  const [item] = await db.select().from(insetItems).where(eq(insetItems.id, id)).limit(1);
  if (!item) return { ok: false, message: "INSET not found." };
  if (item.status === "approved" && item.pointsAwarded) {
    await recordPointAdjustment({
      editorId: item.assigneeId,
      points: -Number(item.pointsAwarded),
      note: `INSET removed: ${item.clientName}`,
      actorId: actor.id,
    });
  }
  await db.delete(insetItems).where(eq(insetItems.id, id));
  return { ok: true };
}
