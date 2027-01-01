"use client";

import { useState, useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { STATUS_BADGE_CLASS, STATUS_LABELS, DELIVERABLE_TYPE_LABELS, type ItemStatus, type DeliverableType } from "@/lib/constants";
import { setCotItemScheduleAction } from "@/lib/work-items/actions";
import { approveCotAction, assignCotAction, backjobCotAction, claimCotAction, markCotItemDoneAction, markCotSentAction, releaseCotAction, sendCotFilesAction, setCotFileLinkAction, submitCotAction, unapproveCotAction, unmarkCotSentAction } from "./actions";

type Item = {
  id: string;
  type: DeliverableType;
  status: string;
  assigneeName: string | null;
  fileUrl: string | null;
  scheduledFor: string | null;
  sentAt?: string | null;
};

export type EditorOption = { id: string; fullName: string };

export function CotItemControls({
  item,
  isAdmin,
  isOwner,
  canClaim,
  editors,
  orderDeadline,
  dlpFileUrl,
}: {
  item: Item;
  isAdmin: boolean;
  isOwner?: boolean;
  canClaim: boolean;
  editors: EditorOption[];
  orderDeadline: string;
  /** File link submitted by the DLP editor on the same order. Shown on the PPT
      card so the PPT editor / admin can open the shared folder. */
  dlpFileUrl?: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fileUrl, setFileUrl] = useState("");
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachUrl, setAttachUrl] = useState(item.fileUrl ?? "");
  const [assignTo, setAssignTo] = useState("");
  const [backjobOpen, setBackjobOpen] = useState(false);
  const [backjobDate, setBackjobDate] = useState(orderDeadline);
  const status = item.status as ItemStatus;

  function run(action: () => Promise<{ ok: boolean; message?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) setError(result.message ?? "Something went wrong.");
    });
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{DELIVERABLE_TYPE_LABELS[item.type]}</span>
        <Badge className={STATUS_BADGE_CLASS[status]}>{STATUS_LABELS[status]}</Badge>
      </div>

      {item.assigneeName && <p className="text-xs text-muted-foreground">Editor: {item.assigneeName}</p>}
      {item.fileUrl && (
        <a href={item.fileUrl} target="_blank" rel="noopener" className="text-xs text-accent underline">
          View file
        </a>
      )}
      {item.type === "COT_PPT" && dlpFileUrl && dlpFileUrl !== item.fileUrl && (
        <a href={dlpFileUrl} target="_blank" rel="noopener" className="text-xs text-indigo-600 underline dark:text-indigo-400">
          📎 DLP file link (upload PPT here)
        </a>
      )}

      {/* Admin back-fill: attach/update the file link on any deliverable (esp.
          older finished ones) without changing its status, assignee, or points. */}
      {isAdmin && status !== "claimed" && status !== "revision" && (
        <div className="flex flex-col gap-1">
          {!attachOpen ? (
            <button
              type="button"
              onClick={() => {
                setAttachUrl(item.fileUrl ?? "");
                setAttachOpen(true);
              }}
              className="self-start text-xs font-medium text-primary underline hover:no-underline"
            >
              📎 {item.fileUrl ? "Edit file link" : "Attach file link"}
            </button>
          ) : (
            <div className="flex w-full flex-col gap-1">
              <Input
                placeholder="Paste file link (Google Drive, etc.)"
                value={attachUrl}
                onChange={(e) => setAttachUrl(e.target.value)}
                className="h-8"
              />
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() => run(async () => {
                    const r = await setCotFileLinkAction(item.id, attachUrl.trim());
                    if (r.ok) setAttachOpen(false);
                    return r;
                  })}
                >
                  Save link
                </Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => setAttachOpen(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {isAdmin && (
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-muted-foreground" htmlFor={`sched-${item.id}`}>
            Schedule day {item.scheduledFor ? "" : "(= order deadline)"}
          </label>
          <div className="flex items-center gap-1">
            <Input
              id={`sched-${item.id}`}
              type="date"
              value={item.scheduledFor ?? orderDeadline}
              disabled={pending}
              onChange={(e) => run(() => setCotItemScheduleAction(item.id, e.target.value || null))}
              className="h-8 w-40"
            />
            {item.scheduledFor && (
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                className="h-8 px-2 text-xs"
                onClick={() => run(() => setCotItemScheduleAction(item.id, null))}
                title="Revert to the order deadline"
              >
                Reset
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {status === "available" && canClaim && (
          <Button size="sm" disabled={pending} onClick={() => run(() => claimCotAction(item.id))}>
            Claim
          </Button>
        )}

        {(status === "claimed" || status === "revision") && (
          <div className="flex w-full flex-col gap-2">
            <Input
              placeholder="Paste finished file link"
              value={fileUrl}
              onChange={(e) => setFileUrl(e.target.value)}
              className="h-8"
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={pending || fileUrl.trim().length === 0}
                onClick={() => run(() => submitCotAction(item.id, fileUrl.trim()))}
              >
                Submit for review
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => releaseCotAction(item.id))}>
                Release
              </Button>
            </div>
          </div>
        )}

        {isAdmin && status !== "approved" && (
          <div className="flex w-full items-center gap-2">
            <Select value={assignTo} onValueChange={setAssignTo}>
              <SelectTrigger className="h-8 w-40">
                <SelectValue placeholder="Assign editor…" />
              </SelectTrigger>
              <SelectContent>
                {editors.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.fullName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              variant="secondary"
              disabled={pending || !assignTo}
              onClick={() => run(() => assignCotAction(item.id, assignTo))}
            >
              Assign
            </Button>
          </div>
        )}

        {status === "in_review" && isAdmin && (
          <Button size="sm" disabled={pending} onClick={() => run(() => approveCotAction(item.id))}>
            Approve (+points)
          </Button>
        )}

        {/* Approved but NOT yet sent — the key next step so orders don't vanish
            before the files actually reach the customer. The primary action
            emails the file link to the customer, then marks it sent. */}
        {status === "approved" && isAdmin && (
          <>
            <Button
              size="sm"
              disabled={pending}
              onClick={() => run(() => sendCotFilesAction(item.id))}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              📧 Send file to customer
            </Button>
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => markCotSentAction(item.id))}
              className="text-xs text-muted-foreground underline hover:text-foreground"
              title="Mark sent without emailing (e.g. you already sent it yourself)"
            >
              mark sent only
            </button>
          </>
        )}

        {status === "uploaded" && (
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-1 text-xs font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            ✅ Sent{item.sentAt ? ` ${item.sentAt.slice(0, 10)}` : ""}
          </span>
        )}
        {status === "uploaded" && isAdmin && (
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => unmarkCotSentAction(item.id))}
            className="text-xs text-muted-foreground underline hover:text-foreground"
          >
            Undo sent
          </button>
        )}

        {(status === "approved" || status === "uploaded") && isAdmin && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => unapproveCotAction(item.id))}>
            Un-approve
          </Button>
        )}

        {/* Send a finished (approved/uploaded) deliverable back as a revision —
            reverses its points and drops it on a new schedule day. */}
        {(status === "approved" || status === "uploaded") && isAdmin && (
          !backjobOpen ? (
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => setBackjobOpen(true)}
              className="border-red-300 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              Back job (revision)
            </Button>
          ) : (
            <div className="flex w-full flex-col gap-1.5 rounded-md border border-red-300 bg-red-50/60 p-2 dark:border-red-800 dark:bg-red-950/30">
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                New deadline
                <Input
                  type="date"
                  value={backjobDate}
                  disabled={pending}
                  onChange={(e) => setBackjobDate(e.target.value)}
                  className="h-7 w-[8.5rem]"
                />
              </label>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  disabled={pending || !backjobDate}
                  onClick={() => {
                    run(() => backjobCotAction(item.id, backjobDate));
                    setBackjobOpen(false);
                  }}
                  className="bg-red-600 text-white hover:bg-red-700"
                >
                  Confirm back job
                </Button>
                <button type="button" onClick={() => setBackjobOpen(false)} className="text-xs text-muted-foreground underline">
                  cancel
                </button>
              </div>
              <span className="text-[11px] text-muted-foreground">Its points will be reversed and it goes back to the editor.</span>
            </div>
          )
        )}

        {isAdmin && status !== "approved" && (
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            title="Complete this deliverable directly (no file, no points) — for a topic already made, or stuck/owner-done work"
            onClick={() => {
              if (window.confirm("Mark this deliverable as DONE? It will be approved with no points (no file/submit needed).")) {
                run(() => markCotItemDoneAction(item.id));
              }
            }}
            className="border-status-approved/50 text-status-approved hover:bg-status-approved/10"
          >
            Mark as done (no points)
          </Button>
        )}
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
