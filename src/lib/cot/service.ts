import { and, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/db/client";
import { customOrders, customOrderItems } from "@/db/schema";
import { awardPointsForCotItem, reverseCotItemPoints } from "@/lib/quota/cycles";
import { computeDeadline, type OrderType } from "@/lib/cot/deadline";
import { cotPointsFor, cotPptGroupedAward, cotPptPerItem, getCotPptGroup, getPointsTable } from "@/lib/settings";
import { sendMail } from "@/lib/email/mailer";

// COT item statuses that haven't been credited yet, so re-pricing them is safe.
const UNFINISHED_COT = ["available", "claimed", "in_review", "revision"] as const;

export type CotActor = { id: string; role: "owner" | "admin" | "sales" | "editor" | "staff" };

function isAdmin(role: string) {
  return role === "owner" || role === "admin";
}

/** Sales, admins and the owner can raise or clear a red alert on a COT order. */
function canRedAlert(role: string) {
  return role === "owner" || role === "admin" || role === "sales";
}

/**
 * Raises or clears a "red alert" on a COT order — a customer urgently following
 * up for their files. Sales/admin/owner only. When raising, stores the reason
 * and who/when; when clearing, wipes them.
 */
export async function setCotRedAlert(
  orderId: string,
  on: boolean,
  note: string,
  actor: CotActor,
): Promise<CotResult> {
  if (!canRedAlert(actor.role)) {
    return { ok: false, message: "Only sales, admins, or the owner can set a red alert." };
  }
  const [order] = await db.select({ id: customOrders.id }).from(customOrders).where(eq(customOrders.id, orderId)).limit(1);
  if (!order) return { ok: false, message: "Order not found." };

  await db
    .update(customOrders)
    .set(
      on
        ? { redAlert: true, redAlertNote: note.trim() || null, redAlertBy: actor.id, redAlertAt: new Date() }
        : { redAlert: false, redAlertNote: null, redAlertBy: null, redAlertAt: null },
    )
    .where(eq(customOrders.id, orderId));
  return { ok: true };
}

export type CreateCotOrderInput = {
  externalId?: string | null;
  customerName: string;
  grade?: number | null;
  subjectName?: string | null;
  topic?: string | null;
  competency?: string | null;
  indicator?: string | null;
  lessonFor?: string | null;
  customerEmail?: string | null;
  notes?: string | null;
  payment?: number | null;
  orderType: OrderType;
  orderDate: string; // YYYY-MM-DD
};

export type CotResult = { ok: true; id?: string } | { ok: false; message: string };

/**
 * Creates a COT order and its two deliverables (COT_DLP + COT_PPT). Idempotent
 * on externalId so a re-sent form response doesn't duplicate the order.
 */
export async function createCotOrder(input: CreateCotOrderInput): Promise<CotResult> {
  if (!input.customerName?.trim()) return { ok: false, message: "Customer name is required." };
  if (!input.orderDate) return { ok: false, message: "Order date is required." };

  if (input.externalId) {
    const [existing] = await db
      .select({ id: customOrders.id })
      .from(customOrders)
      .where(eq(customOrders.externalId, input.externalId))
      .limit(1);
    if (existing) {
      // Already imported. Re-running the backfill after adding a new form
      // column (e.g. "Lesson For") should fill that value in on existing
      // orders — but must NOT disturb the deliverables, their statuses, or
      // any admin edits to grade/subject/topic. So we only sync lessonFor.
      await db
        .update(customOrders)
        .set({
          lessonFor: input.lessonFor ?? null,
          // Fill the email in on re-import, but never wipe an existing one.
          ...(input.customerEmail?.trim() ? { customerEmail: input.customerEmail.trim() } : {}),
        })
        .where(eq(customOrders.id, existing.id));
      return { ok: true, id: existing.id };
    }
  }

  const deadline = computeDeadline(input.orderDate, input.orderType);

  const id = await db.transaction(async (tx) => {
    const [order] = await tx
      .insert(customOrders)
      .values({
        externalId: input.externalId ?? null,
        customerName: input.customerName.trim(),
        grade: input.grade ?? null,
        subjectName: input.subjectName ?? null,
        topic: input.topic ?? null,
        competency: input.competency ?? null,
        indicator: input.indicator ?? null,
        lessonFor: input.lessonFor ?? null,
        customerEmail: input.customerEmail?.trim() || null,
        notes: input.notes ?? null,
        payment: input.payment != null ? String(input.payment) : null,
        orderType: input.orderType,
        orderDate: input.orderDate,
        deadline,
      })
      .returning({ id: customOrders.id });

    // New orders default to "new" work; points come from the settings table.
    const points = await getPointsTable(tx);
    const group = await getCotPptGroup(tx);
    await tx.insert(customOrderItems).values([
      { orderId: order.id, type: "COT_DLP", pointsValue: String(cotPointsFor(points, "COT_DLP", "new")) },
      { orderId: order.id, type: "COT_PPT", pointsValue: String(cotPptPerItem(points, group)) },
    ]);

    return order.id;
  });

  return { ok: true, id };
}

/** Atomically claims an available COT item for the actor (no double-assignment). */
export async function claimCotItem(itemId: string, actor: CotActor): Promise<CotResult> {
  const result = await db
    .update(customOrderItems)
    .set({ status: "claimed", assigneeId: actor.id, claimedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(customOrderItems.id, itemId), eq(customOrderItems.status, "available")))
    .returning({ id: customOrderItems.id });

  if (result.length === 0) return { ok: false, message: "That item was just claimed by someone else." };
  return { ok: true };
}

/** Owner/admin deletes an order (and its two items). Any awarded points are reversed first. */
export async function deleteCotOrder(orderId: string, actor: CotActor): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can delete an order." };

  return db.transaction(async (tx) => {
    const items = await tx.select().from(customOrderItems).where(eq(customOrderItems.orderId, orderId));
    for (const it of items) {
      if (it.status === "approved" && it.awardedCycleId && it.pointsAwarded) {
        await reverseCotItemPoints(tx, it.awardedCycleId, Number(it.pointsAwarded));
      }
    }
    // custom_order_items rows cascade away with the order.
    await tx.delete(customOrders).where(eq(customOrders.id, orderId));
    return { ok: true };
  });
}

/** Owner/admin switches an order between Rush and Regular, recomputing the deadline. */
export async function setCotOrderType(orderId: string, type: OrderType, actor: CotActor): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can change the order type." };

  const [order] = await db.select().from(customOrders).where(eq(customOrders.id, orderId)).limit(1);
  if (!order) return { ok: false, message: "Order not found." };

  await db
    .update(customOrders)
    .set({ orderType: type, deadline: computeDeadline(order.orderDate, type) })
    .where(eq(customOrders.id, orderId));
  return { ok: true };
}

/** Owner/admin edits an order's grade, subject, topic, and lesson-for (customers sometimes revise). */
export async function updateCotOrderDetails(
  orderId: string,
  patch: {
    grade: number | null;
    subjectName: string | null;
    topic: string | null;
    lessonFor: string | null;
    deadline?: string | null;
    workKind?: "new" | "align";
    customerName?: string;
    competency?: string | null;
    indicator?: string | null;
    customerEmail?: string | null;
  },
  actor: CotActor,
): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can edit an order." };
  if (patch.deadline && !/^\d{4}-\d{2}-\d{2}$/.test(patch.deadline)) {
    return { ok: false, message: "Invalid deadline." };
  }
  if (patch.customerName !== undefined && !patch.customerName.trim()) {
    return { ok: false, message: "Customer name can't be empty." };
  }

  await db
    .update(customOrders)
    .set({
      grade: patch.grade,
      subjectName: patch.subjectName,
      topic: patch.topic,
      lessonFor: patch.lessonFor,
      // Only overwrite the deadline / work kind / name / competency / indicator when provided.
      ...(patch.deadline ? { deadline: patch.deadline } : {}),
      ...(patch.workKind ? { workKind: patch.workKind } : {}),
      ...(patch.customerName !== undefined ? { customerName: patch.customerName.trim() } : {}),
      ...(patch.competency !== undefined ? { competency: patch.competency } : {}),
      ...(patch.indicator !== undefined ? { indicator: patch.indicator } : {}),
      ...(patch.customerEmail !== undefined ? { customerEmail: patch.customerEmail?.trim() || null } : {}),
    })
    .where(eq(customOrders.id, orderId));

  // Switching New ⇄ Align re-prices the order's not-yet-credited items AND
  // adjusts which deliverables exist: Align only = DLP only (the PPT is
  // removed, so no PPT editor is needed); New = DLP + PPT (a PPT is restored
  // if it was removed). Already-approved items keep their snapshot.
  if (patch.workKind) {
    const kind = patch.workKind;
    const points = await getPointsTable();
    const group = await getCotPptGroup();
    await db.transaction(async (tx) => {
      // DLP always exists — re-price it if it's still unfinished.
      await tx
        .update(customOrderItems)
        .set({ pointsValue: String(cotPointsFor(points, "COT_DLP", kind)), updatedAt: new Date() })
        .where(
          and(
            eq(customOrderItems.orderId, orderId),
            eq(customOrderItems.type, "COT_DLP"),
            inArray(customOrderItems.status, [...UNFINISHED_COT]),
          ),
        );

      const ppts = await tx
        .select()
        .from(customOrderItems)
        .where(and(eq(customOrderItems.orderId, orderId), eq(customOrderItems.type, "COT_PPT")));

      if (kind === "align") {
        // Remove the PPT deliverable(s); reverse any points they had awarded.
        for (const p of ppts) {
          if (p.awardedCycleId && p.pointsAwarded) {
            await reverseCotItemPoints(tx, p.awardedCycleId, Number(p.pointsAwarded));
          }
          await tx.delete(customOrderItems).where(eq(customOrderItems.id, p.id));
        }
      } else if (ppts.length === 0) {
        // Back to New with no PPT — recreate one.
        await tx.insert(customOrderItems).values({
          orderId,
          type: "COT_PPT",
          pointsValue: String(cotPptPerItem(points, group)),
        });
      } else {
        // Keep the PPT, re-price it if unfinished.
        await tx
          .update(customOrderItems)
          .set({ pointsValue: String(cotPptPerItem(points, group)), updatedAt: new Date() })
          .where(
            and(
              eq(customOrderItems.orderId, orderId),
              eq(customOrderItems.type, "COT_PPT"),
              inArray(customOrderItems.status, [...UNFINISHED_COT]),
            ),
          );
      }
    });
  }
  return { ok: true };
}

/**
 * Owner force-completes ONE COT deliverable (DLP or PPT) — approves it directly
 * without the submit/file step, awarding no points (used for stuck or
 * owner-done items). Owner only. Already-approved items are left as-is.
 */
export async function markCotItemDone(itemId: string, actor: CotActor): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can mark a deliverable as done." };
  const [item] = await db.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
  if (!item) return { ok: false, message: "Item not found." };
  if (item.status === "approved") return { ok: false, message: "This deliverable is already done." };

  await db
    .update(customOrderItems)
    .set({ status: "approved", approvedAt: new Date(), pointsAwarded: null, updatedAt: new Date() })
    .where(eq(customOrderItems.id, itemId));
  return { ok: true };
}

/** Owner/admin assigns (or reassigns) an editor to a COT item directly. */
export async function assignCotItem(itemId: string, editorId: string, actor: CotActor): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can assign." };
  if (!editorId) return { ok: false, message: "Choose an editor to assign." };

  const [item] = await db.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
  if (!item) return { ok: false, message: "Item not found." };
  if (item.status === "approved") return { ok: false, message: "This item is already approved." };

  await db
    .update(customOrderItems)
    .set({ status: "claimed", assigneeId: editorId, claimedAt: new Date(), updatedAt: new Date() })
    .where(eq(customOrderItems.id, itemId));
  return { ok: true };
}

/** Releases a claimed item back to available (assignee or admin). */
export async function releaseCotItem(itemId: string, actor: CotActor): Promise<CotResult> {
  const [item] = await db.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
  if (!item) return { ok: false, message: "Item not found." };
  if (item.assigneeId !== actor.id && !isAdmin(actor.role)) {
    return { ok: false, message: "You can only release your own item." };
  }
  if (item.status !== "claimed" && item.status !== "in_review") {
    return { ok: false, message: "Only a claimed item can be released." };
  }

  await db
    .update(customOrderItems)
    .set({ status: "available", assigneeId: null, claimedAt: null, submittedAt: null, fileUrl: null, updatedAt: new Date() })
    .where(eq(customOrderItems.id, itemId));
  return { ok: true };
}

/** Submits a claimed item for review with the finished file (assignee only). */
export async function submitCotItem(itemId: string, actor: CotActor, fileUrl: string): Promise<CotResult> {
  if (!fileUrl?.trim()) return { ok: false, message: "A file link is required to submit." };
  const [item] = await db.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
  if (!item) return { ok: false, message: "Item not found." };
  // The assignee submits their own work; an admin/owner may also attach the link
  // on the editor's behalf (the assignee — and thus the points — is unchanged).
  if (item.assigneeId !== actor.id && !isAdmin(actor.role)) {
    return { ok: false, message: "Only the assignee or an admin can submit this item." };
  }
  if (item.status !== "claimed" && item.status !== "revision") {
    return { ok: false, message: "Only a claimed item can be submitted." };
  }

  await db
    .update(customOrderItems)
    .set({ status: "in_review", submittedAt: new Date(), fileUrl: fileUrl.trim(), updatedAt: new Date() })
    .where(eq(customOrderItems.id, itemId));
  return { ok: true };
}

/**
 * Admin-only: attach or update the file link on a COT deliverable WITHOUT changing
 * its status, assignee, or points. For back-filling links on older/finished orders
 * that were completed before editors started attaching links — so the file shows
 * up in the Available Library and can be sent to the customer.
 */
export async function setCotItemFileLink(itemId: string, actor: CotActor, fileUrl: string): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can attach a file link." };
  const [item] = await db.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
  if (!item) return { ok: false, message: "Item not found." };
  await db
    .update(customOrderItems)
    .set({ fileUrl: fileUrl.trim() || null, updatedAt: new Date() })
    .where(eq(customOrderItems.id, itemId));
  return { ok: true };
}

/** Approves a submitted item and awards its points into the assignee's quota cycle (admin only). */
export async function approveCotItem(itemId: string, actor: CotActor): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can approve." };

  return db.transaction(async (tx) => {
    const [item] = await tx.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
    if (!item) return { ok: false, message: "Item not found." };
    if (item.status !== "in_review") return { ok: false, message: "Only a submitted item can be approved." };
    if (!item.assigneeId) return { ok: false, message: "This item has no assignee." };

    // COT PPT grouping: when "N PPT = 1 point" is on (group ≥ 2), a grouped PPT
    // is awarded by cumulative rounding over the editor's running count of
    // approved grouped PPTs, so every `group` deliverables sum to exactly 1
    // point (0.33 / 0.34 …). Only items CREATED as grouped (their stored nominal
    // equals the grouped value) use this — older items keep their own stored
    // value, so changing the setting never re-prices existing deliverables.
    let points = Number(item.pointsValue);
    if (item.type === "COT_PPT") {
      const group = await getCotPptGroup(tx);
      if (group >= 2) {
        const groupedValue = cotPptPerItem(await getPointsTable(tx), group);
        if (Math.abs(points - groupedValue) < 0.005) {
          const [prior] = await tx
            .select({ c: sql<number>`count(*)::int` })
            .from(customOrderItems)
            .where(
              and(
                eq(customOrderItems.assigneeId, item.assigneeId),
                eq(customOrderItems.type, "COT_PPT"),
                eq(customOrderItems.status, "approved"),
                eq(customOrderItems.pointsValue, String(groupedValue)),
              ),
            );
          points = cotPptGroupedAward(Number(prior?.c ?? 0), group);
        }
      }
    }
    const cycleId = await awardPointsForCotItem(tx, item.assigneeId, points);

    await tx
      .update(customOrderItems)
      .set({
        status: "approved",
        approvedAt: new Date(),
        pointsAwarded: String(points),
        awardedCycleId: cycleId,
        updatedAt: new Date(),
      })
      .where(eq(customOrderItems.id, itemId));

    return { ok: true };
  });
}

/** Sends a submitted COT deliverable back to its assignee for revision (admin only). */
export async function requestCotRevisionItem(itemId: string, actor: CotActor): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can request revisions." };

  const [item] = await db.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
  if (!item) return { ok: false, message: "Item not found." };
  if (item.status !== "in_review") return { ok: false, message: "Only a submitted item can be sent back." };

  await db.update(customOrderItems).set({ status: "revision", updatedAt: new Date() }).where(eq(customOrderItems.id, itemId));
  return { ok: true };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Sends ONE finished COT deliverable (approved or uploaded) back as a revision
 * (back job), independently of its sibling — so only the DLP or only the PPT can
 * be redone. Reverses any awarded points and drops it onto the given schedule
 * day so it shows red on the Project Schedule. Admin only.
 */
export async function backjobCotItem(itemId: string, actor: CotActor, newDate?: string | null): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can send a back job." };
  if (newDate && !ISO_DATE.test(newDate)) return { ok: false, message: "Invalid date." };

  return db.transaction(async (tx) => {
    const [item] = await tx.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
    if (!item) return { ok: false, message: "Item not found." };
    if (item.status !== "approved" && item.status !== "uploaded") {
      return { ok: false, message: "Only a finished deliverable can be sent as a back job." };
    }

    if (item.awardedCycleId && item.pointsAwarded) {
      await reverseCotItemPoints(tx, item.awardedCycleId, Number(item.pointsAwarded));
    }

    await tx
      .update(customOrderItems)
      .set({
        status: "revision",
        approvedAt: null,
        pointsAwarded: null,
        awardedCycleId: null,
        scheduledFor: newDate ?? item.scheduledFor,
        updatedAt: new Date(),
      })
      .where(eq(customOrderItems.id, itemId));

    return { ok: true };
  });
}

/**
 * Force-completes a COT order so it moves to Completed and the Available
 * Library — for old orders whose editors/files are lost track of. Marks every
 * not-yet-approved deliverable "approved" WITHOUT awarding points (the editor is
 * unknown), leaving already-credited items and their points untouched. Admin only.
 */
export async function archiveCotOrder(orderId: string, actor: CotActor): Promise<CotResult> {
  if (actor.role !== "owner") return { ok: false, message: "Only the owner can mark a COT order as done." };

  return db.transaction(async (tx) => {
    const items = await tx.select().from(customOrderItems).where(eq(customOrderItems.orderId, orderId));
    if (items.length === 0) return { ok: false, message: "Order not found." };

    for (const it of items) {
      if (it.status === "approved") continue; // keep credited work and its points
      await tx
        .update(customOrderItems)
        .set({ status: "approved", approvedAt: new Date(), pointsAwarded: null, updatedAt: new Date() })
        .where(eq(customOrderItems.id, it.id));
    }
    return { ok: true };
  });
}

/** Reverses an approval and its points (admin only). */
export async function unapproveCotItem(itemId: string, actor: CotActor): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can un-approve." };

  return db.transaction(async (tx) => {
    const [item] = await tx.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
    if (!item) return { ok: false, message: "Item not found." };
    if (item.status !== "approved") return { ok: false, message: "Only an approved item can be un-approved." };

    if (item.awardedCycleId && item.pointsAwarded) {
      await reverseCotItemPoints(tx, item.awardedCycleId, Number(item.pointsAwarded));
    }

    await tx
      .update(customOrderItems)
      .set({ status: "in_review", approvedAt: null, pointsAwarded: null, awardedCycleId: null, updatedAt: new Date() })
      .where(eq(customOrderItems.id, itemId));

    return { ok: true };
  });
}

/**
 * Marks an approved COT deliverable as sent/uploaded to the customer (admin
 * only). Points are untouched — they were already awarded at approval; this only
 * records the delivery so the order can leave the active "for sending" list.
 */
export async function markCotItemSent(itemId: string, actor: CotActor): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can mark a deliverable sent." };

  const [item] = await db.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
  if (!item) return { ok: false, message: "Item not found." };
  if (item.status !== "approved") return { ok: false, message: "Only an approved deliverable can be marked sent." };

  await db
    .update(customOrderItems)
    .set({ status: "uploaded", uploadedAt: new Date(), uploadedBy: actor.id, updatedAt: new Date() })
    .where(eq(customOrderItems.id, itemId));
  return { ok: true };
}

/** Undoes "mark sent": returns an uploaded deliverable to approved (admin only). */
export async function unmarkCotItemSent(itemId: string, actor: CotActor): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can change this." };

  const [item] = await db.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
  if (!item) return { ok: false, message: "Item not found." };
  if (item.status !== "uploaded") return { ok: false, message: "Only a sent deliverable can be undone." };

  await db
    .update(customOrderItems)
    .set({ status: "approved", uploadedAt: null, uploadedBy: null, updatedAt: new Date() })
    .where(eq(customOrderItems.id, itemId));
  return { ok: true };
}

const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;

/** The customer's email — the dedicated field, else parsed from the notes. */
function customerEmailOf(order: { customerEmail: string | null; notes: string | null }): string | null {
  if (order.customerEmail?.trim()) return order.customerEmail.trim();
  const m = order.notes?.match(EMAIL_RE);
  return m ? m[0] : null;
}

function cotDeliveryEmailHtml(opts: { customerName: string; link: string; isPpt: boolean; both?: boolean }): string {
  const { customerName, link, isPpt, both } = opts;
  const body = both
    ? `<p>Here are the files for your order — both the <strong>DLP and PPT</strong> are ready in the link below.</p>`
    : isPpt
      ? `<p>The <strong>PowerPoint (PPT)</strong> has now been uploaded to the same link as your DLP:</p>`
      : `<p>Here is the file for your order. Kindly <strong>wait for the PPT to be uploaded</strong> — it will be added to the same link below.</p>`;
  return `
<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#0f172a;">
  <p>Hi ${customerName},</p>
  ${body}
  <p style="margin:18px 0;">
    <a href="${link}" style="background:#0d9488;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">Open your files</a>
  </p>
  <p style="font-size:13px;color:#475569;word-break:break-all;">Or copy this link: <a href="${link}">${link}</a></p>
  <p style="margin-top:24px;font-size:13px;color:#475569;">Thank you,<br/>Teacher Eva &amp; Manuel Educational Services</p>
</div>`;
}

/**
 * Emails the finished file link to the customer and marks the deliverable sent
 * (admin only). The link sent is the DLP's attached link — the PPT is placed in
 * that same link — so the customer always gets one link for both.
 */
export async function sendCotFilesToCustomer(itemId: string, actor: CotActor): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can send files." };

  const [item] = await db.select().from(customOrderItems).where(eq(customOrderItems.id, itemId)).limit(1);
  if (!item) return { ok: false, message: "Item not found." };
  if (item.status !== "approved") return { ok: false, message: "Approve the deliverable first, then send." };

  const [order] = await db.select().from(customOrders).where(eq(customOrders.id, item.orderId)).limit(1);
  if (!order) return { ok: false, message: "Order not found." };

  const to = customerEmailOf(order);
  if (!to) return { ok: false, message: "No customer email on this order. Add it in the order details first." };

  // The link to send is the DLP's attached link (the PPT goes in the same link);
  // fall back to this item's own link if there's no DLP link.
  const siblings = await db.select().from(customOrderItems).where(eq(customOrderItems.orderId, item.orderId));
  const dlp = siblings.find((s) => s.type === "COT_DLP" || s.type === "DLP");
  const link = (dlp?.fileUrl || item.fileUrl || "").trim();
  if (!link) return { ok: false, message: "No file link attached yet. The DLP editor should attach the link first." };

  const isPpt = item.type === "COT_PPT" || item.type === "PPT";
  const subject = `Your lesson files — ${order.subjectName ?? "TEM"}${order.topic ? ` · ${order.topic}` : ""}`;
  const html = cotDeliveryEmailHtml({ customerName: order.customerName, link, isPpt });

  const res = await sendMail({ to, subject, html, account: "customer" });
  if (!res.ok) return { ok: false, message: `Could not send the email: ${res.message ?? "unknown error"}` };

  await db
    .update(customOrderItems)
    .set({ status: "uploaded", uploadedAt: new Date(), uploadedBy: actor.id, updatedAt: new Date() })
    .where(eq(customOrderItems.id, itemId));
  return { ok: true };
}

/**
 * Sends ONE email covering every approved deliverable of an order (DLP + PPT) and
 * marks them all sent — for when both are ready at the same time, so the customer
 * gets a single "your files are ready" email instead of two. Admin only.
 */
export async function sendAllCotFilesToCustomer(orderId: string, actor: CotActor): Promise<CotResult> {
  if (!isAdmin(actor.role)) return { ok: false, message: "Only owners and admins can send files." };

  const [order] = await db.select().from(customOrders).where(eq(customOrders.id, orderId)).limit(1);
  if (!order) return { ok: false, message: "Order not found." };

  const to = customerEmailOf(order);
  if (!to) return { ok: false, message: "No customer email on this order. Add it in the order details first." };

  const siblings = await db.select().from(customOrderItems).where(eq(customOrderItems.orderId, orderId));
  const approved = siblings.filter((s) => s.status === "approved");
  if (approved.length === 0) return { ok: false, message: "No approved deliverable to send." };

  const dlp = siblings.find((s) => s.type === "COT_DLP" || s.type === "DLP");
  const link = (dlp?.fileUrl || approved[0].fileUrl || "").trim();
  if (!link) return { ok: false, message: "No file link attached yet. Attach the DLP link first." };

  const subject = `Your lesson files — ${order.subjectName ?? "TEM"}${order.topic ? ` · ${order.topic}` : ""}`;
  const html = cotDeliveryEmailHtml({ customerName: order.customerName, link, isPpt: false, both: true });

  const res = await sendMail({ to, subject, html, account: "customer" });
  if (!res.ok) return { ok: false, message: `Could not send the email: ${res.message ?? "unknown error"}` };

  await db
    .update(customOrderItems)
    .set({ status: "uploaded", uploadedAt: new Date(), uploadedBy: actor.id, updatedAt: new Date() })
    .where(and(eq(customOrderItems.orderId, orderId), eq(customOrderItems.status, "approved")));
  return { ok: true };
}
