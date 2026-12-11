"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { cn } from "@/lib/utils";
import type { InsetEntry } from "@/lib/inset/queries";
import {
  approveInsetAction,
  createInsetAction,
  deleteInsetAction,
  requestInsetRevisionAction,
  setInsetScheduleAction,
  submitInsetAction,
  unapproveInsetAction,
  updateInsetAction,
} from "./inset-actions";

const STATUS: Record<InsetEntry["status"], { label: string; pill: string; bar: string; card: string }> = {
  pending: {
    label: "To do",
    pill: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
    bar: "bg-indigo-500",
    card: "border-indigo-200 bg-indigo-50/70 dark:border-indigo-900 dark:bg-indigo-950/30",
  },
  in_review: {
    label: "Submitted",
    pill: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
    bar: "bg-amber-500",
    card: "border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30",
  },
  revision: {
    label: "Back job",
    pill: "bg-red-600 text-white",
    bar: "bg-red-600",
    card: "border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950/40",
  },
  approved: {
    label: "Done",
    pill: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
    bar: "bg-green-500",
    card: "border-green-200 bg-green-50/70 dark:border-green-900 dark:bg-green-950/30",
  },
};

const fmtPts = (n: number) => String(Math.round(n * 100) / 100);

export function InsetCard({
  inset,
  isAdmin,
  currentUserId,
}: {
  inset: InsetEntry;
  isAdmin: boolean;
  currentUserId: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fileUrl, setFileUrl] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const s = STATUS[inset.status];
  const isMine = inset.assigneeId === currentUserId;
  const canSubmit = isMine && (inset.status === "pending" || inset.status === "revision");

  function run(action: () => Promise<{ ok: boolean; message?: string }>) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (!res.ok) setError(res.message ?? "Something went wrong.");
      else router.refresh();
    });
  }

  return (
    <div className={cn("relative overflow-hidden rounded-lg border pl-2.5 pr-2 py-2 shadow-sm", s.card, pending && "opacity-50")}>
      <span className={cn("absolute inset-y-0 left-0 w-1.5", s.bar)} />
      <div className="flex flex-wrap items-center gap-1">
        <span className="rounded bg-fuchsia-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
          INSET
        </span>
        <span className="rounded bg-foreground/10 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-foreground/80">
          {fmtPts(inset.points)} pt{inset.points === 1 ? "" : "s"}
        </span>
        <span className={cn("ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-semibold", s.pill)}>{s.label}</span>
      </div>

      <div className="mt-1.5 text-sm font-semibold leading-tight text-foreground">{inset.clientName}</div>

      {inset.notes && (
        <div className="mt-1 flex items-start gap-1 rounded bg-background/70 px-1.5 py-1 text-[11px] leading-snug text-foreground">
          <span aria-hidden>📝</span>
          <span className="whitespace-pre-wrap break-words">{inset.notes}</span>
        </div>
      )}
      {inset.instructionFileUrl && (
        <a
          href={inset.instructionFileUrl}
          target="_blank"
          rel="noopener"
          className="mt-1 block truncate text-[11px] text-accent underline"
        >
          📎 Instructions / files
        </a>
      )}
      {inset.submittedFileUrl && (
        <a
          href={inset.submittedFileUrl}
          target="_blank"
          rel="noopener"
          className="mt-0.5 block truncate text-[11px] text-accent underline"
        >
          ✅ Submitted file
        </a>
      )}

      {/* Editor submits their finished work */}
      {canSubmit && (
        <div className="mt-1.5 flex flex-col gap-1 border-t border-border/60 pt-1.5">
          <input
            value={fileUrl}
            onChange={(e) => setFileUrl(e.target.value)}
            placeholder="Paste finished file link"
            className="h-7 w-full rounded border border-input bg-background px-1.5 text-[11px]"
          />
          <button
            type="button"
            disabled={pending || !fileUrl.trim()}
            onClick={() => run(() => submitInsetAction(inset.id, fileUrl.trim()))}
            className="self-start rounded bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
          >
            Submit for review
          </button>
        </div>
      )}

      {/* Admin review / controls */}
      {isAdmin && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-1.5">
          {inset.status === "in_review" && (
            <>
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => approveInsetAction(inset.id))}
                className="rounded bg-status-approved px-2 py-0.5 text-[11px] font-medium text-white disabled:opacity-50"
              >
                Approve (+{fmtPts(inset.points)})
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => requestInsetRevisionAction(inset.id))}
                className="rounded border border-red-300 px-2 py-0.5 text-[11px] font-medium text-red-600 hover:bg-red-50"
              >
                Request revision
              </button>
            </>
          )}
          {inset.status === "approved" && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => unapproveInsetAction(inset.id))}
              className="rounded border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-accent"
            >
              Un-approve
            </button>
          )}
          <input
            type="date"
            defaultValue={inset.scheduledFor}
            disabled={pending}
            onChange={(e) => e.target.value && run(() => setInsetScheduleAction(inset.id, e.target.value))}
            className="h-6 w-[7.5rem] rounded border border-input bg-background px-1 text-[11px]"
            aria-label="INSET date"
          />
          <button type="button" onClick={() => setEditOpen((o) => !o)} className="text-[11px] text-primary underline">
            {editOpen ? "Close" : "Edit"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Delete this INSET? If it was approved, its points will be reversed.")) {
                run(() => deleteInsetAction(inset.id));
              }
            }}
            className="text-[11px] text-muted-foreground underline hover:text-destructive"
          >
            Delete
          </button>
        </div>
      )}

      {isAdmin && editOpen && <InsetEditForm inset={inset} onDone={() => setEditOpen(false)} />}

      {error && <p className="mt-1 text-[11px] text-destructive">{error}</p>}
    </div>
  );
}

function InsetEditForm({ inset, onDone }: { inset: InsetEntry; onDone: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [clientName, setClientName] = useState(inset.clientName);
  const [points, setPoints] = useState(String(inset.points));
  const [notes, setNotes] = useState(inset.notes ?? "");
  const [files, setFiles] = useState(inset.instructionFileUrl ?? "");
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="mt-1.5 flex flex-col gap-1 rounded border border-border/60 bg-background/60 p-1.5">
      <input value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Client name" className="h-7 rounded border border-input bg-background px-1.5 text-[11px]" />
      <input type="number" step="0.01" min="0" value={points} onChange={(e) => setPoints(e.target.value)} placeholder="Points" className="h-7 w-24 rounded border border-input bg-background px-1.5 text-[11px]" />
      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Notes / instructions" className="rounded border border-input bg-background px-1.5 py-1 text-[11px]" />
      <input value={files} onChange={(e) => setFiles(e.target.value)} placeholder="Instruction file link" className="h-7 rounded border border-input bg-background px-1.5 text-[11px]" />
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setError(null);
            startTransition(async () => {
              const res = await updateInsetAction(inset.id, {
                clientName,
                points: Number(points),
                notes,
                instructionFileUrl: files,
              });
              if (!res.ok) setError(res.message ?? "Could not save.");
              else {
                onDone();
                router.refresh();
              }
            });
          }}
          className="rounded bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
        >
          Save
        </button>
        <button type="button" onClick={onDone} className="text-[11px] text-muted-foreground underline">
          cancel
        </button>
      </div>
      {error && <p className="text-[11px] text-destructive">{error}</p>}
    </div>
  );
}

/** Inline "+ INSET" adder shown in an editor's schedule column (admins only). */
export function AddInsetInline({ date, editorId }: { date: string; editorId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [clientName, setClientName] = useState("");
  const [points, setPoints] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="self-start text-[11px] text-muted-foreground opacity-0 transition-opacity hover:text-fuchsia-600 group-hover:opacity-100"
      >
        + INSET
      </button>
    );
  }

  const submit = () => {
    setError(null);
    startTransition(async () => {
      const res = await createInsetAction({
        assigneeId: editorId,
        clientName,
        points: Number(points),
        notes,
        instructionFileUrl: files,
        scheduledFor: date,
      });
      if (!res.ok) {
        setError(res.message ?? "Could not add INSET.");
        return;
      }
      setClientName("");
      setPoints("");
      setNotes("");
      setFiles("");
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-1 rounded border border-fuchsia-300 bg-fuchsia-50/60 p-1.5 dark:border-fuchsia-900 dark:bg-fuchsia-950/20">
      <span className="text-[10px] font-bold uppercase tracking-wide text-fuchsia-600">New INSET</span>
      <input value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Client name" className="h-7 rounded border border-input bg-background px-1.5 text-[11px]" autoFocus />
      <input type="number" step="0.01" min="0" value={points} onChange={(e) => setPoints(e.target.value)} placeholder="Points (e.g. 1 or 0.5)" className="h-7 rounded border border-input bg-background px-1.5 text-[11px]" />
      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Notes / instructions" className="rounded border border-input bg-background px-1.5 py-1 text-[11px]" />
      <input value={files} onChange={(e) => setFiles(e.target.value)} placeholder="Instruction file link (optional)" className="h-7 rounded border border-input bg-background px-1.5 text-[11px]" />
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={pending || !clientName.trim() || !(Number(points) > 0)}
          onClick={submit}
          className="rounded bg-fuchsia-600 px-2 py-0.5 text-[11px] font-medium text-white disabled:opacity-50"
        >
          {pending ? "Adding…" : "Add INSET"}
        </button>
        <button type="button" onClick={() => { setOpen(false); setError(null); }} className="text-[11px] text-muted-foreground underline">
          cancel
        </button>
      </div>
      {error && <p className="text-[11px] text-destructive">{error}</p>}
    </div>
  );
}
