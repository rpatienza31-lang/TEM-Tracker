"use server";

import { revalidatePath } from "next/cache";

import { requireRole, requireUser } from "@/lib/auth";
import {
  approveCotItem,
  archiveCotOrder,
  assignCotItem,
  backjobCotItem,
  claimCotItem,
  createCotOrder,
  deleteCotOrder,
  markCotItemDone,
  markCotItemSent,
  unmarkCotItemSent,
  sendCotFilesToCustomer,
  sendAllCotFilesToCustomer,
  releaseCotItem,
  requestCotRevisionItem,
  setCotItemFileLink,
  setCotOrderType,
  setCotRedAlert,
  submitCotItem,
  unapproveCotItem,
  updateCotOrderDetails,
  type CotResult,
} from "@/lib/cot/service";
import { type OrderType } from "@/lib/cot/deadline";
import { logScheduleEvent } from "@/lib/schedule/activity";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";

function actorOf(user: Awaited<ReturnType<typeof requireUser>>) {
  return { id: user.id, role: user.role };
}

/**
 * Force-completes a COT order (moves it to Completed + the Library) without
 * awarding points — for old orders whose editor/files are lost track of.
 */
export async function archiveCotOrderAction(orderId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await archiveCotOrder(orderId, actorOf(user));
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
    revalidatePath("/schedule");
    revalidatePath("/review");
  }
  return result;
}

/**
 * Raises or clears a red alert on a COT order (sales/admin/owner). Revalidates
 * the COT page and the dashboard so the banner and bell count update.
 */
export async function setCotRedAlertAction(orderId: string, on: boolean, note: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await setCotRedAlert(orderId, on, note, actorOf(user));
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/");
    revalidatePath("/schedule");
  }
  return result;
}

/** Bulk force-complete several COT orders at once. Returns how many succeeded. */
export async function archiveCotOrdersAction(orderIds: string[]): Promise<{ ok: boolean; done: number; message?: string }> {
  const user = await requireUser();
  const actor = actorOf(user);
  let done = 0;
  for (const id of orderIds) {
    const r = await archiveCotOrder(id, actor);
    if (r.ok) done += 1;
    else if (done === 0) return { ok: false, done, message: r.message };
  }
  if (done > 0) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
    revalidatePath("/schedule");
    revalidatePath("/review");
  }
  return { ok: true, done };
}

/**
 * Admin attaches/updates the file link on a deliverable without changing its
 * status — for back-filling links on older finished orders.
 */
export async function setCotFileLinkAction(itemId: string, fileUrl: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await setCotItemFileLink(itemId, actorOf(user), fileUrl);
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
  }
  return result;
}

/** Owner force-completes one COT deliverable (DLP or PPT) directly — no points. */
export async function markCotItemDoneAction(itemId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await markCotItemDone(itemId, actorOf(user));
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
    revalidatePath("/schedule");
    revalidatePath("/review");
  }
  return result;
}

export type NewCotState = { status: "idle" | "ok" | "error"; message?: string };

/**
 * Owner/admin manually adds a COT order that didn't come through the sheet
 * intake (e.g. a missed or rejected form row). Mirrors the intake fields.
 */
export async function createCotOrderAction(_prev: NewCotState, formData: FormData): Promise<NewCotState> {
  await requireRole("owner", "admin");
  const customerName = String(formData.get("customerName") ?? "").trim();
  const orderDate = String(formData.get("orderDate") ?? "").trim();
  if (!customerName) return { status: "error", message: "Customer name is required." };
  if (!orderDate) return { status: "error", message: "Order date is required." };

  const gradeRaw = String(formData.get("grade") ?? "").trim();
  const lessonForRaw = String(formData.get("lessonFor") ?? "").trim();

  const result = await createCotOrder({
    customerName,
    grade: gradeRaw ? Number(gradeRaw) : null,
    subjectName: String(formData.get("subjectName") ?? "").trim() || null,
    topic: String(formData.get("topic") ?? "").trim() || null,
    competency: String(formData.get("competency") ?? "").trim() || null,
    indicator: String(formData.get("indicator") ?? "").trim() || null,
    lessonFor: lessonForRaw || null,
    customerEmail: String(formData.get("customerEmail") ?? "").trim() || null,
    notes: String(formData.get("notes") ?? "").trim() || null,
    orderType: (String(formData.get("orderType") ?? "regular") as OrderType) === "rush" ? "rush" : "regular",
    orderDate,
  });

  if (!result.ok) return { status: "error", message: result.message ?? "Could not add the order." };
  revalidatePath("/cot");
  revalidatePath("/schedule");
  return { status: "ok", message: `Added COT order for ${customerName}.` };
}

export async function claimCotAction(itemId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await claimCotItem(itemId, actorOf(user));
  if (result.ok) {
    await logScheduleEvent({ itemKind: "cot", itemId, actorId: user.id, action: "claimed", detail: user.fullName });
    revalidatePath("/cot");
    revalidatePath("/schedule");
  }
  return result;
}

export async function deleteCotOrderAction(orderId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await deleteCotOrder(orderId, actorOf(user));
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
    revalidatePath("/productivity");
  }
  return result;
}

export async function setCotOrderTypeAction(orderId: string, type: OrderType): Promise<CotResult> {
  const user = await requireUser();
  const result = await setCotOrderType(orderId, type, actorOf(user));
  if (result.ok) revalidatePath("/cot");
  return result;
}

export async function updateCotOrderAction(
  orderId: string,
  grade: number | null,
  subjectName: string | null,
  topic: string | null,
  lessonFor: string | null,
  deadline?: string | null,
  workKind?: "new" | "align",
  customerName?: string,
  competency?: string | null,
  indicator?: string | null,
  customerEmail?: string | null,
): Promise<CotResult> {
  const user = await requireUser();
  const result = await updateCotOrderDetails(
    orderId,
    { grade, subjectName, topic, lessonFor, deadline, workKind, customerName, competency, indicator, customerEmail },
    actorOf(user),
  );
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
    // The deadline drives the Project Schedule.
    revalidatePath("/schedule");
  }
  return result;
}

export async function assignCotAction(itemId: string, editorId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await assignCotItem(itemId, editorId, actorOf(user));
  if (result.ok) {
    const [editor] = await db.select({ name: users.fullName }).from(users).where(eq(users.id, editorId)).limit(1);
    await logScheduleEvent({ itemKind: "cot", itemId, actorId: user.id, action: "assigned", detail: editor?.name ?? null });
    revalidatePath("/cot");
    revalidatePath("/schedule");
  }
  return result;
}

export async function releaseCotAction(itemId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await releaseCotItem(itemId, actorOf(user));
  if (result.ok) revalidatePath("/cot");
  return result;
}

export async function submitCotAction(itemId: string, fileUrl: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await submitCotItem(itemId, actorOf(user), fileUrl);
  if (result.ok) revalidatePath("/cot");
  return result;
}

export async function approveCotAction(itemId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await approveCotItem(itemId, actorOf(user));
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
    revalidatePath("/productivity");
    revalidatePath("/review");
  }
  return result;
}

export async function requestCotRevisionAction(itemId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await requestCotRevisionItem(itemId, actorOf(user));
  if (result.ok) {
    await logScheduleEvent({ itemKind: "cot", itemId, actorId: user.id, action: "revision", detail: null });
    revalidatePath("/cot");
    revalidatePath("/review");
  }
  return result;
}

export async function backjobCotAction(itemId: string, newDate: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await backjobCotItem(itemId, actorOf(user), newDate || null);
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
    revalidatePath("/schedule");
    revalidatePath("/review");
    revalidatePath("/productivity");
  }
  return result;
}

export async function unapproveCotAction(itemId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await unapproveCotItem(itemId, actorOf(user));
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
    revalidatePath("/productivity");
  }
  return result;
}

export async function markCotSentAction(itemId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await markCotItemSent(itemId, actorOf(user));
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
  }
  return result;
}

export async function unmarkCotSentAction(itemId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await unmarkCotItemSent(itemId, actorOf(user));
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
  }
  return result;
}

export async function sendCotFilesAction(itemId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await sendCotFilesToCustomer(itemId, actorOf(user));
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
  }
  return result;
}

/** Sends one email for ALL approved deliverables of an order and marks them sent. */
export async function sendAllCotFilesAction(orderId: string): Promise<CotResult> {
  const user = await requireUser();
  const result = await sendAllCotFilesToCustomer(orderId, actorOf(user));
  if (result.ok) {
    revalidatePath("/cot");
    revalidatePath("/cot/library");
  }
  return result;
}
