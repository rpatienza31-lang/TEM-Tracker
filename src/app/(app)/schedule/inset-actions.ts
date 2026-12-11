"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth";
import {
  approveInset,
  createInset,
  deleteInset,
  requestInsetRevision,
  setInsetSchedule,
  submitInset,
  unapproveInset,
  updateInset,
  type InsetResult,
} from "@/lib/inset/service";

function actorOf(user: Awaited<ReturnType<typeof requireUser>>) {
  return { id: user.id, role: user.role };
}

function refreshPoints() {
  revalidatePath("/schedule");
  revalidatePath("/payroll");
  revalidatePath("/productivity");
  revalidatePath("/");
  revalidatePath("/my-work");
}

export async function createInsetAction(input: {
  assigneeId: string;
  clientName: string;
  points: number;
  notes?: string | null;
  instructionFileUrl?: string | null;
  scheduledFor: string;
}): Promise<InsetResult> {
  const user = await requireUser();
  const res = await createInset(input, actorOf(user));
  if (res.ok) revalidatePath("/schedule");
  return res;
}

export async function updateInsetAction(
  id: string,
  patch: { clientName?: string; points?: number; notes?: string | null; instructionFileUrl?: string | null },
): Promise<InsetResult> {
  const user = await requireUser();
  const res = await updateInset(id, patch, actorOf(user));
  if (res.ok) revalidatePath("/schedule");
  return res;
}

export async function setInsetScheduleAction(id: string, date: string): Promise<InsetResult> {
  const user = await requireUser();
  const res = await setInsetSchedule(id, date, actorOf(user));
  if (res.ok) revalidatePath("/schedule");
  return res;
}

export async function submitInsetAction(id: string, fileUrl: string): Promise<InsetResult> {
  const user = await requireUser();
  const res = await submitInset(id, actorOf(user), fileUrl);
  if (res.ok) revalidatePath("/schedule");
  return res;
}

export async function requestInsetRevisionAction(id: string): Promise<InsetResult> {
  const user = await requireUser();
  const res = await requestInsetRevision(id, actorOf(user));
  if (res.ok) refreshPoints();
  return res;
}

export async function approveInsetAction(id: string): Promise<InsetResult> {
  const user = await requireUser();
  const res = await approveInset(id, actorOf(user));
  if (res.ok) refreshPoints();
  return res;
}

export async function unapproveInsetAction(id: string): Promise<InsetResult> {
  const user = await requireUser();
  const res = await unapproveInset(id, actorOf(user));
  if (res.ok) refreshPoints();
  return res;
}

export async function deleteInsetAction(id: string): Promise<InsetResult> {
  const user = await requireUser();
  const res = await deleteInset(id, actorOf(user));
  if (res.ok) refreshPoints();
  return res;
}
