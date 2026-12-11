"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { DELIVERABLE_TYPE_LABELS, STATUS_LABELS, type DeliverableType, type ItemStatus } from "@/lib/constants";
import {
  addScheduleTaskAction,
  deleteScheduleTaskAction,
  setScheduleTaskPriorityAction,
  requestRevisionAction,
  setAvailabilityAction,
  setCotItemScheduleAction,
  setCotScheduleNoteAction,
  setDueDateAction,
  setScheduleNoteAction,
  toggleScheduleTaskAction,
} from "@/lib/work-items/actions";
import type { AvailabilityKind, BackjobEntry, ScheduleEntry, ScheduleTask, TaskPriority, StaffAvailability } from "@/lib/work-items/queries";
import { requestCotRevisionAction } from "@/app/(app)/cot/actions";
import type { InsetEntry } from "@/lib/inset/queries";
import { cn } from "@/lib/utils";
import { AvailabilityDialog } from "./availability-dialog";
import { AddInsetInline, InsetCard } from "./inset-card";

type ScheduleItem = ScheduleEntry;
type Option = { id: string; name: string };

// Staff non-working-day markers shown in a cell. `box` styles the banner; `cell`
// tints the whole day cell so it's obvious at a glance.
const AVAILABILITY: Record<AvailabilityKind, { label: string; emoji: string; box: string; cell: string }> = {
  day_off: {
    label: "Day off",
    emoji: "😴",
    box: "border-sky-300 bg-sky-200 text-sky-800 dark:border-sky-800 dark:bg-sky-900 dark:text-sky-100",
    cell: "bg-sky-100 dark:bg-sky-950/40",
  },
  vacation: {
    label: "Vacation",
    emoji: "🌴",
    box: "border-yellow-300 bg-yellow-200 text-yellow-800 dark:border-yellow-800 dark:bg-yellow-900 dark:text-yellow-100",
    cell: "bg-yellow-100 dark:bg-yellow-950/40",
  },
  school: {
    label: "School",
    emoji: "🎓",
    box: "border-purple-300 bg-purple-200 text-purple-800 dark:border-purple-800 dark:bg-purple-900 dark:text-purple-100",
    cell: "bg-purple-100 dark:bg-purple-950/40",
  },
  absent: {
    label: "Absent",
    emoji: "🚫",
    box: "border-red-300 bg-red-200 text-red-800 dark:border-red-800 dark:bg-red-900 dark:text-red-100",
    cell: "bg-red-100 dark:bg-red-950/40",
  },
};
const AVAILABILITY_KINDS = Object.keys(AVAILABILITY) as AvailabilityKind[];

const UNASSIGNED = "__unassigned__";

// How each logged schedule action reads in the card's history panel.
const ACTIVITY_META: Record<string, { label: string; emoji: string }> = {
  scheduled: { label: "Scheduled", emoji: "📅" },
  unscheduled: { label: "Removed from schedule", emoji: "📅" },
  assigned: { label: "Assigned editor", emoji: "👤" },
  claimed: { label: "Claimed", emoji: "✋" },
  revision: { label: "Sent back (revision)", emoji: "🔴" },
};
const activityFmt = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const dayNameFmt = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", weekday: "long" });
const dayShortFmt = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", weekday: "short" });
const dateFmt = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric" });
const rangeFmt = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" });

// Distinct, friendly accent per editor so a column is recognizable at a glance.
const EDITOR_COLORS = [
  "#2563eb", "#7c3aed", "#db2777", "#ea580c", "#0d9488",
  "#16a34a", "#0891b2", "#ca8a04", "#dc2626", "#4f46e5", "#9333ea", "#0284c7",
];

function colorFor(id: string): string {
  if (id === UNASSIGNED) return "#64748b";
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return EDITOR_COLORS[h % EDITOR_COLORS.length];
}

// Points formatter: whole numbers show plain (3), halves keep one decimal (2.5).
function fmtPts(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// Small deliverable-type badge colour (DLP/PPT/COT), kept subtle so status is
// the dominant signal on the card.
const TYPE_BADGE: Record<DeliverableType, string> = {
  DLP: "bg-blue-600 text-white",
  PPT: "bg-violet-600 text-white",
  COT_DLP: "bg-amber-500 text-white",
  COT_PPT: "bg-rose-600 text-white",
};

// Progress-status look: the card body/border tint, the left accent bar, and the
// status pill — so a glance down a column reads as available → uploaded.
const STATUS_STYLES: Record<ItemStatus, { card: string; bar: string; pill: string }> = {
  available: {
    card: "border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/40",
    bar: "bg-slate-400",
    pill: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
  claimed: {
    card: "border-blue-200 bg-blue-50/80 dark:border-blue-900 dark:bg-blue-950/40",
    bar: "bg-blue-500",
    pill: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  },
  in_review: {
    card: "border-amber-200 bg-amber-50/80 dark:border-amber-900 dark:bg-amber-950/40",
    bar: "bg-amber-500",
    pill: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  },
  // Sent back for revision = a back job. Red so it stands out down the column.
  revision: {
    card: "border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950/50",
    bar: "bg-red-600",
    pill: "bg-red-600 text-white dark:bg-red-600",
  },
  approved: {
    card: "border-green-200 bg-green-50/80 dark:border-green-900 dark:bg-green-950/40",
    bar: "bg-green-500",
    pill: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
  },
  uploaded: {
    card: "border-emerald-300 bg-emerald-50/80 dark:border-emerald-800 dark:bg-emerald-950/50",
    bar: "bg-emerald-600",
    pill: "bg-emerald-200 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-200",
  },
  cancelled: {
    card: "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/40",
    bar: "bg-slate-300",
    pill: "bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
  },
};

// Lifecycle order shown in the legend (cancelled work never reaches the grid).
const SCHEDULE_STATUSES: ItemStatus[] = ["available", "claimed", "in_review", "revision", "approved", "uploaded"];

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isWeekend(iso: string): boolean {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
}

/**
 * The staff non-working-day marker at the top of a cell. Shows a coloured
 * banner (Day off / Vacation / School / Absent) when set. Admins can pick a
 * status from a small menu, or clear the current one.
 */
function AvailabilityCell({
  editorId,
  date,
  current,
  isAdmin,
  onSet,
  pending,
}: {
  editorId: string;
  date: string;
  current: AvailabilityKind | null;
  isAdmin: boolean;
  onSet: (editorId: string, date: string, kind: AvailabilityKind | null) => void;
  pending: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  if (current) {
    const a = AVAILABILITY[current];
    return (
      <div className={cn("mb-1 flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-sm font-bold", a.box)}>
        <span aria-hidden className="text-base">
          {a.emoji}
        </span>
        <span className="uppercase tracking-wide">{a.label}</span>
        {isAdmin && (
          <button
            type="button"
            disabled={pending}
            onClick={() => onSet(editorId, date, null)}
            className="ml-auto text-sm opacity-70 hover:opacity-100"
            title="Clear"
          >
            ✕
          </button>
        )}
      </div>
    );
  }

  if (!isAdmin) return null;

  if (!menuOpen) {
    return (
      <button
        type="button"
        onClick={() => setMenuOpen(true)}
        className="mb-1 w-full rounded border border-dashed border-border/70 py-0.5 text-[10px] text-muted-foreground opacity-0 transition-opacity hover:bg-muted/50 focus:opacity-100 group-hover:opacity-100"
      >
        ＋ off
      </button>
    );
  }

  return (
    <div className="mb-1 flex flex-wrap gap-1 rounded-md border border-border bg-background p-1">
      {AVAILABILITY_KINDS.map((k) => (
        <button
          key={k}
          type="button"
          disabled={pending}
          onClick={() => {
            onSet(editorId, date, k);
            setMenuOpen(false);
          }}
          className={cn("rounded px-1 py-0.5 text-[10px] font-medium", AVAILABILITY[k].box)}
          title={AVAILABILITY[k].label}
        >
          {AVAILABILITY[k].emoji}
        </button>
      ))}
      <button
        type="button"
        onClick={() => setMenuOpen(false)}
        className="rounded px-1 py-0.5 text-[10px] text-muted-foreground"
      >
        ✕
      </button>
    </div>
  );
}

/**
 * One work item as a schedule card, colour-coded by progress status (available →
 * uploaded) via the card tint, left accent bar and status pill, so it's easy to
 * see at a glance what's claimed, in review, or done. A small type badge keeps
 * DLP/PPT/COT identifiable, and past-due items get an "overdue" flag. Admins get
 * an inline date control to move the deadline or clear it off the schedule.
 */
function ScheduleCard({
  item,
  isAdmin,
  showHistory,
  overdue,
  today,
  onReschedule,
  onSaveNote,
  onRequestRevision,
  pending,
}: {
  item: ScheduleItem;
  isAdmin: boolean;
  showHistory: boolean;
  overdue: boolean;
  today: string;
  onReschedule: (item: ScheduleItem, date: string | null) => void;
  onSaveNote: (item: ScheduleItem, note: string) => void;
  onRequestRevision: (item: ScheduleItem, note: string, date: string) => void;
  pending: boolean;
}) {
  const status = STATUS_STYLES[item.status];
  const isCot = item.kind === "cot";
  const isAlign = isCot && item.cotWorkKind === "align";
  const [noteOpen, setNoteOpen] = useState(false);
  const [reviseOpen, setReviseOpen] = useState(false);
  const [revNote, setRevNote] = useState("");
  const [revDate, setRevDate] = useState(item.dueDate || today);
  const [histOpen, setHistOpen] = useState(false);
  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-lg border pl-2.5 pr-2 py-2 shadow-sm transition-shadow hover:shadow-md",
        status.card,
        // Align-only COT (DLP only) gets an orange ring so it's spotted instantly.
        isAlign && "ring-2 ring-orange-400 dark:ring-orange-500",
        // Red alert wins the visual — a bold red ring around the whole card.
        item.redAlert && "ring-2 ring-red-500 dark:ring-red-500",
        pending && "opacity-50",
      )}
    >
      <span className={cn("absolute inset-y-0 left-0 w-1.5", isAlign ? "bg-orange-500" : status.bar)} />
      <div className="flex flex-wrap items-center gap-1">
        {isCot ? (
          <>
            <span className="rounded bg-purple-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
              COT
            </span>
            {item.cotWorkKind && (
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                  item.cotWorkKind === "align"
                    ? "bg-orange-500 text-white ring-1 ring-orange-600"
                    : "bg-emerald-600 text-white",
                )}
              >
                {item.cotWorkKind === "align" ? "⬦ Align only" : "New"}
              </span>
            )}
          </>
        ) : (
          <span className="rounded bg-foreground/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-foreground/80">
            {item.termName}
          </span>
        )}
        <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide", TYPE_BADGE[item.type])}>
          {DELIVERABLE_TYPE_LABELS[item.type]}
        </span>
        <span className={cn("ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-semibold", status.pill)}>
          {item.status === "revision" ? "Back job" : STATUS_LABELS[item.status]}
        </span>
      </div>
      <div className="mt-1.5 text-sm font-semibold leading-tight text-foreground">{item.title}</div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span>{item.subtitle}</span>
        {overdue && item.status !== "uploaded" && (
          <span className="rounded bg-destructive/15 px-1 py-0.5 text-[10px] font-semibold uppercase text-destructive">
            overdue
          </span>
        )}
      </div>

      {item.redAlert && (
        <div className="mt-1 rounded bg-red-600 px-1.5 py-1 text-[11px] font-bold leading-snug text-white">
          🚨 RED ALERT — customer waiting
          {item.redAlertNote && <span className="block font-normal">{item.redAlertNote}</span>}
        </div>
      )}

      {/* Paired deliverable's editor — e.g. a PPT card shows who has the DLP file. */}
      {item.counterpartType && (
        <div className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
          <span className={cn("rounded px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide", TYPE_BADGE[item.counterpartType])}>
            {DELIVERABLE_TYPE_LABELS[item.counterpartType]}
          </span>
          <span className={item.counterpartAssigneeName ? "font-medium text-foreground" : "italic"}>
            {item.counterpartAssigneeName ?? "Unassigned"}
          </span>
        </div>
      )}

      {item.scheduleNote && !noteOpen && (
        <div className="mt-1.5 flex items-start gap-1 rounded bg-background/70 px-1.5 py-1 text-[11px] leading-snug text-foreground">
          <span aria-hidden>📝</span>
          <span className="whitespace-pre-wrap break-words">{item.scheduleNote}</span>
        </div>
      )}

      {isAdmin && (
        <div className="mt-1.5 flex flex-col gap-1 border-t border-border/60 pt-1.5">
          <div className="flex items-center gap-1">
            <input
              type="date"
              defaultValue={item.dueDate}
              disabled={pending}
              onChange={(e) => onReschedule(item, e.target.value || null)}
              className="h-6 w-[7.5rem] rounded border border-input bg-background px-1 text-[11px]"
              aria-label="Deadline"
            />
            <button
              type="button"
              disabled={pending}
              onClick={() => onReschedule(item, null)}
              className="text-[11px] text-muted-foreground underline hover:text-destructive"
              title={isCot ? "Revert to the order deadline" : "Remove from schedule (clears the deadline)"}
            >
              clear
            </button>
            {!noteOpen && (
              <button
                type="button"
                onClick={() => setNoteOpen(true)}
                className="ml-auto text-[11px] text-primary underline"
              >
                {item.scheduleNote ? "Edit note" : "+ Note"}
              </button>
            )}
          </div>

          {/* Send a submitted item back to the editor as a red back job, right
              from the schedule — with a new deadline so it lands on a visible
              day. No need to open the Review Queue. */}
          {item.status === "in_review" &&
            (reviseOpen ? (
              <div className="flex flex-col gap-1 rounded border border-red-300 bg-red-50/60 p-1.5 dark:border-red-800 dark:bg-red-950/30">
                {!isCot && (
                  <textarea
                    value={revNote}
                    onChange={(e) => setRevNote(e.target.value)}
                    disabled={pending}
                    rows={2}
                    placeholder="What needs to change? (required)"
                    className="w-full rounded border border-input bg-background px-1.5 py-1 text-[11px] leading-snug"
                  />
                )}
                <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  New deadline
                  <input
                    type="date"
                    value={revDate}
                    disabled={pending}
                    onChange={(e) => setRevDate(e.target.value)}
                    className="h-6 w-[7.5rem] rounded border border-input bg-background px-1 text-[11px]"
                  />
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pending || (!isCot && !revNote.trim()) || !revDate}
                    onClick={() => {
                      onRequestRevision(item, revNote, revDate);
                      setReviseOpen(false);
                    }}
                    className="rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-medium text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    Send back
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviseOpen(false)}
                    className="text-[11px] text-muted-foreground underline"
                  >
                    cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={pending}
                onClick={() => setReviseOpen(true)}
                className="self-start text-[11px] text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-red-600 disabled:opacity-50"
              >
                Request revision
              </button>
            ))}
          {noteOpen && (
            <div className="flex flex-col gap-1">
              <textarea
                defaultValue={item.scheduleNote ?? ""}
                disabled={pending}
                rows={2}
                placeholder="Note for this project…"
                onBlur={(e) => {
                  if ((e.target.value.trim() || "") !== (item.scheduleNote ?? "")) {
                    onSaveNote(item, e.target.value);
                  }
                  setNoteOpen(false);
                }}
                autoFocus
                className="w-full rounded border border-input bg-background px-1.5 py-1 text-[11px] leading-snug"
              />
              <span className="text-[10px] text-muted-foreground">Click away to save.</span>
            </div>
          )}
        </div>
      )}

      {/* Who changed this on the schedule — revealed on click (button appears on
          hover). Owner/admin/editor. Shown even with no history yet, so it's
          discoverable; older items simply have nothing logged. */}
      {showHistory && (
        <div className="mt-1.5 border-t border-border/60 pt-1">
          <button
            type="button"
            onClick={() => setHistOpen((o) => !o)}
            className="text-[10px] text-muted-foreground underline decoration-dotted underline-offset-2 opacity-60 transition-opacity hover:text-foreground group-hover:opacity-100"
            aria-expanded={histOpen}
          >
            ⓘ {histOpen ? "Hide history" : "Who changed this?"}
          </button>
          {histOpen && (
            <ul className="mt-1 flex flex-col gap-1">
              {item.activity.length === 0 && (
                <li className="text-[10px] italic text-muted-foreground">No changes recorded yet.</li>
              )}
              {item.activity.map((a, i) => {
                const meta = ACTIVITY_META[a.action] ?? { label: a.action, emoji: "•" };
                return (
                  <li key={i} className="flex flex-col text-[11px] leading-snug">
                    <span>
                      <span aria-hidden>{meta.emoji}</span> <span className="font-medium">{meta.label}</span>
                      {a.detail ? <span className="text-muted-foreground"> — {a.detail}</span> : null}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {a.actorName ?? "Someone"} · {activityFmt.format(new Date(a.at))}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

const PRIORITY_RANK: Record<TaskPriority, number> = { high: 0, medium: 1, low: 2 };
const PRIORITY_ORDER: TaskPriority[] = ["high", "medium", "low"];
const PRIORITY_META: Record<TaskPriority, { label: string; badge: string; bar: string }> = {
  high: { label: "High", badge: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300", bar: "bg-red-500" },
  medium: { label: "Med", badge: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300", bar: "bg-amber-500" },
  low: { label: "Low", badge: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300", bar: "bg-slate-400" },
};

/** A personal checklist task card with a done/pending checkbox and priority. */
function TaskChip({
  task,
  canManage,
  onToggle,
  onDelete,
  onSetPriority,
  pending,
}: {
  task: ScheduleTask;
  canManage: boolean;
  onToggle: (id: string, done: boolean) => void;
  onDelete: (id: string) => void;
  onSetPriority: (id: string, priority: TaskPriority) => void;
  pending: boolean;
}) {
  const meta = PRIORITY_META[task.priority];
  // Clicking the priority badge cycles High → Med → Low.
  const nextPriority = PRIORITY_ORDER[(PRIORITY_ORDER.indexOf(task.priority) + 1) % PRIORITY_ORDER.length];
  return (
    <div
      className={cn(
        "relative flex items-start gap-1.5 overflow-hidden rounded-lg border pl-2.5 pr-1.5 py-1.5 text-xs shadow-sm",
        task.done
          ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30"
          : "border-violet-200 bg-violet-50/70 dark:border-violet-900 dark:bg-violet-950/30",
      )}
    >
      {/* Left accent shows the priority colour at a glance. */}
      {!task.done && <span className={cn("absolute inset-y-0 left-0 w-1", meta.bar)} />}
      <input
        type="checkbox"
        checked={task.done}
        disabled={!canManage || pending}
        onChange={(e) => onToggle(task.id, e.target.checked)}
        className="mt-0.5 h-3.5 w-3.5 shrink-0"
        aria-label={task.done ? "Mark pending" : "Mark done"}
      />
      <div className="flex min-w-0 flex-col gap-0.5 leading-tight">
        <span className="flex items-center gap-1">
          <span className="text-[9px] font-bold uppercase tracking-wide text-violet-600 dark:text-violet-300">Task</span>
          {!task.done &&
            (canManage ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => onSetPriority(task.id, nextPriority)}
                className={cn("rounded px-1 py-px text-[9px] font-bold uppercase", meta.badge)}
                title="Click to change priority"
              >
                {meta.label}
              </button>
            ) : (
              <span className={cn("rounded px-1 py-px text-[9px] font-bold uppercase", meta.badge)}>{meta.label}</span>
            ))}
        </span>
        <span className={cn("break-words", task.done && "text-muted-foreground line-through")}>{task.title}</span>
      </div>
      {canManage && (
        <button
          type="button"
          disabled={pending}
          onClick={() => onDelete(task.id)}
          className="ml-auto shrink-0 text-muted-foreground hover:text-destructive"
          aria-label="Delete task"
          title="Delete"
        >
          ×
        </button>
      )}
    </div>
  );
}

/** Inline "+ Task" adder shown in a staffer's column (own for admins, any for owner). */
function AddTaskInline({
  date,
  targetUserId,
  onAdd,
  pending,
}: {
  date: string;
  targetUserId: string;
  onAdd: (date: string, title: string, targetUserId: string, priority: TaskPriority) => void;
  pending: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="self-start text-[11px] text-muted-foreground opacity-0 transition-opacity hover:text-violet-600 group-hover:opacity-100"
      >
        + Task
      </button>
    );
  }
  const submit = () => {
    const v = value.trim();
    if (v) onAdd(date, v, targetUserId, priority);
    setValue("");
    setPriority("medium");
    setOpen(false);
  };
  return (
    <div className="flex flex-col gap-1">
      <input
        autoFocus
        value={value}
        disabled={pending}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") {
            setValue("");
            setOpen(false);
          }
        }}
        placeholder="Special task…"
        className="w-full rounded border border-input bg-background px-1.5 py-1 text-[11px]"
      />
      <div className="flex items-center gap-1">
        {PRIORITY_ORDER.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPriority(p)}
            className={cn(
              "rounded px-1 py-px text-[9px] font-bold uppercase",
              priority === p ? PRIORITY_META[p].badge : "bg-muted text-muted-foreground",
            )}
          >
            {PRIORITY_META[p].label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" disabled={pending || !value.trim()} onClick={submit} className="rounded bg-violet-600 px-1.5 py-0.5 text-[11px] font-medium text-white hover:bg-violet-700 disabled:opacity-50">
          Add
        </button>
        <button type="button" onClick={() => { setValue(""); setOpen(false); }} className="text-[11px] text-muted-foreground underline">
          cancel
        </button>
      </div>
    </div>
  );
}

export function ScheduleClient({
  items,
  availability,
  allStaff,
  dates,
  from,
  days,
  today,
  terms,
  termId,
  isAdmin,
  currentUserId,
  currentUserRole,
  tasks,
  backjobs,
  insets,
}: {
  items: ScheduleItem[];
  availability: StaffAvailability[];
  allStaff: Option[];
  dates: string[];
  from: string;
  days: number;
  today: string;
  terms: Option[];
  termId: string;
  isAdmin: boolean;
  currentUserId: string;
  currentUserRole: string;
  tasks: ScheduleTask[];
  backjobs: BackjobEntry[];
  insets: InsetEntry[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAllStaff, setShowAllStaff] = useState(false);
  const [q, setQ] = useState("");
  const [backjobsOpen, setBackjobsOpen] = useState(false);
  // Multi-staff filter — show only the picked staff columns.
  const [staffFilter, setStaffFilter] = useState<Set<string>>(new Set());
  const [staffMenuOpen, setStaffMenuOpen] = useState(false);
  function toggleStaff(id: string) {
    setStaffFilter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Back jobs (items in revision) — admins see all, editors only their own.
  // Shown regardless of the date window so a back job on a past deadline is
  // never missed.
  const visibleBackjobs = useMemo(
    () => (isAdmin ? backjobs : backjobs.filter((b) => b.assigneeId === currentUserId)),
    [backjobs, isAdmin, currentUserId],
  );

  // Text search across every card — handy for finding one COT in a long
  // Unassigned column. Matches customer/subject, grade/week, term, type and the
  // schedule note.
  const filteredItems = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return items;
    return items.filter((it) =>
      [
        it.title,
        it.subtitle,
        it.termName,
        it.scheduleNote,
        DELIVERABLE_TYPE_LABELS[it.type],
        it.kind === "cot" ? "cot" : "",
      ]
        .filter(Boolean)
        .some((s) => String(s).toLowerCase().includes(query)),
    );
  }, [items, q]);

  // When searching, a flat list of the matches sorted by their scheduled date —
  // so you see at a glance WHEN each subject/grade/week is scheduled, plus its
  // note, without scanning the grid.
  const matches = useMemo(() => {
    if (!q.trim()) return [];
    return [...filteredItems].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title));
  }, [filteredItems, q]);

  // key `${editorId}|${date}` -> kind
  const availByKey = useMemo(() => {
    const m = new Map<string, AvailabilityKind>();
    for (const a of availability) m.set(`${a.editorId}|${a.date}`, a.kind);
    return m;
  }, [availability]);

  function setAvailability(editorId: string, date: string, kind: AvailabilityKind | null) {
    setBusyId(`${editorId}|${date}`);
    setError(null);
    startTransition(async () => {
      const res = await setAvailabilityAction(editorId, date, kind);
      setBusyId(null);
      if (!res.ok) setError(res.message ?? "Could not update availability.");
    });
  }

  function setParam(patch: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") params.delete(k);
      else params.set(k, v);
    }
    router.push(`${pathname}?${params.toString()}`);
  }

  function reschedule(item: ScheduleItem, date: string | null) {
    setBusyId(item.id);
    setError(null);
    startTransition(async () => {
      const res =
        item.kind === "cot"
          ? await setCotItemScheduleAction(item.id, date) // per-deliverable day
          : await setDueDateAction(item.actionRefId, date);
      setBusyId(null);
      if (!res.ok) setError(res.message ?? "Could not update the schedule.");
    });
  }

  function saveNote(item: ScheduleItem, note: string) {
    setBusyId(item.id);
    setError(null);
    startTransition(async () => {
      const res =
        item.kind === "cot"
          ? await setCotScheduleNoteAction(item.actionRefId, note)
          : await setScheduleNoteAction(item.actionRefId, note);
      setBusyId(null);
      if (!res.ok) setError(res.message ?? "Could not save the note.");
    });
  }

  // Send an in-review item back for revision AND set a new deadline, so the red
  // "Back job" card lands on a day you can see. COT has no revision note (matches
  // the Review Queue); catalog requires one.
  function requestRevision(item: ScheduleItem, note: string, date: string) {
    setBusyId(item.id);
    setError(null);
    startTransition(async () => {
      if (item.kind === "cot") {
        const r1 = await requestCotRevisionAction(item.id);
        if (!r1.ok) {
          setBusyId(null);
          setError(r1.message ?? "Could not request a revision.");
          return;
        }
        if (date) {
          const r2 = await setCotItemScheduleAction(item.id, date);
          if (!r2.ok) {
            setBusyId(null);
            setError(r2.message ?? "Sent back, but could not set the new deadline.");
            return;
          }
        }
      } else {
        const r1 = await requestRevisionAction(item.actionRefId, note);
        if (!r1.ok) {
          setBusyId(null);
          setError(r1.error.message ?? "Could not request a revision.");
          return;
        }
        if (date) {
          const r2 = await setDueDateAction(item.actionRefId, date);
          if (!r2.ok) {
            setBusyId(null);
            setError(r2.message ?? "Sent back, but could not set the new deadline.");
            return;
          }
        }
      }
      setBusyId(null);
      router.refresh();
    });
  }

  // ── Personal admin checklist tasks ──────────────────────────────────────────
  function runTask(fn: () => Promise<{ ok: boolean; message?: string }>) {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) setError(res.message ?? "Could not update the task.");
      else router.refresh();
    });
  }
  const addTask = (date: string, title: string, targetUserId: string, priority: TaskPriority) =>
    runTask(() => addScheduleTaskAction(date, title, targetUserId, priority));
  const toggleTask = (id: string, done: boolean) => runTask(() => toggleScheduleTaskAction(id, done));
  const deleteTask = (id: string) => runTask(() => deleteScheduleTaskAction(id));
  const setTaskPriority = (id: string, priority: TaskPriority) =>
    runTask(() => setScheduleTaskPriorityAction(id, priority));

  // date -> userId -> tasks
  const taskGrid = useMemo(() => {
    const m = new Map<string, Map<string, ScheduleTask[]>>();
    for (const t of tasks) {
      const byUser = m.get(t.date) ?? new Map<string, ScheduleTask[]>();
      const list = byUser.get(t.userId) ?? [];
      list.push(t);
      byUser.set(t.userId, list);
      m.set(t.date, byUser);
    }
    return m;
  }, [tasks]);
  const canManageTask = (ownerId: string) => currentUserRole === "owner" || ownerId === currentUserId;
  // Who can see the "Who changed this?" history — owner, admin, and editors.
  const canSeeHistory = ["owner", "admin", "editor"].includes(currentUserRole);

  // date -> editorId -> INSET tasks
  const insetGrid = useMemo(() => {
    const m = new Map<string, Map<string, InsetEntry[]>>();
    for (const it of insets) {
      const byUser = m.get(it.scheduledFor) ?? new Map<string, InsetEntry[]>();
      const list = byUser.get(it.assigneeId) ?? [];
      list.push(it);
      byUser.set(it.assigneeId, list);
      m.set(it.scheduledFor, byUser);
    }
    return m;
  }, [insets]);
  // Potential points from INSET per editor over the window, added to the header.
  const insetPointsByUser = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of insets) m.set(it.assigneeId, Math.round(((m.get(it.assigneeId) ?? 0) + it.points) * 100) / 100);
    return m;
  }, [insets]);

  // Columns: staff with work or a day-off marker in the window (or every active
  // staffer when "Show all staff" is on, so anyone can be marked off), plus an
  // Unassigned bucket when needed. The current user's own column sorts first.
  const columns = useMemo(() => {
    const nameById = new Map<string, string>();
    for (const s of allStaff) nameById.set(s.id, s.name);
    for (const it of items) if (it.assigneeId && it.assigneeName) nameById.set(it.assigneeId, it.assigneeName);
    for (const a of availability) nameById.set(a.editorId, a.editorName);

    let hasUnassigned = false;
    const present = new Set<string>();
    for (const it of filteredItems) {
      if (it.assigneeId) present.add(it.assigneeId);
      else hasUnassigned = true;
    }
    for (const a of availability) present.add(a.editorId);
    // Show a column for anyone with a checklist task, and always show the
    // current admin's own column so they can add tasks even without work.
    for (const t of tasks) present.add(t.userId);
    // Show a column for anyone with an INSET scheduled in the window.
    for (const ins of insets) present.add(ins.assigneeId);
    if (isAdmin) present.add(currentUserId);
    // Picked staff always get a column (even with no work in the window).
    for (const id of staffFilter) if (id !== UNASSIGNED) present.add(id);
    if (staffFilter.has(UNASSIGNED)) hasUnassigned = true;

    const ids = showAllStaff ? allStaff.map((s) => s.id) : [...present];
    const cols = [...new Set(ids)]
      .map((id) => ({ id, name: nameById.get(id) ?? "—" }))
      .sort((a, b) => {
        if (a.id === currentUserId) return -1;
        if (b.id === currentUserId) return 1;
        return a.name.localeCompare(b.name);
      });
    if (hasUnassigned) cols.push({ id: UNASSIGNED, name: "Unassigned" });
    // Multi-staff filter: when the owner has picked specific staff, show only
    // those columns (Unassigned included only if explicitly picked).
    if (staffFilter.size > 0) return cols.filter((c) => staffFilter.has(c.id));
    return cols;
  }, [items, filteredItems, availability, allStaff, showAllStaff, currentUserId, tasks, isAdmin, staffFilter, insets]);

  // date -> column -> items
  const grid = useMemo(() => {
    const m = new Map<string, Map<string, ScheduleItem[]>>();
    for (const it of filteredItems) {
      const col = it.assigneeId ?? UNASSIGNED;
      const byCol = m.get(it.dueDate) ?? new Map<string, ScheduleItem[]>();
      const list = byCol.get(col) ?? [];
      list.push(it);
      byCol.set(col, list);
      m.set(it.dueDate, byCol);
    }
    return m;
  }, [filteredItems]);

  const perColumnCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of filteredItems) {
      const col = it.assigneeId ?? UNASSIGNED;
      m.set(col, (m.get(col) ?? 0) + 1);
    }
    return m;
  }, [filteredItems]);

  // Total potential points per column in the whole window, so the owner sees at
  // a glance how much each editor could earn from everything assigned to them.
  const perColumnPoints = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of filteredItems) {
      const col = it.assigneeId ?? UNASSIGNED;
      m.set(col, Math.round(((m.get(col) ?? 0) + it.points) * 100) / 100);
    }
    return m;
  }, [filteredItems]);

  const rangeLabel = `${rangeFmt.format(new Date(`${from}T00:00:00`))} – ${rangeFmt.format(new Date(`${dates[dates.length - 1]}T00:00:00`))}`;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">📅 Project Schedule</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {isAdmin
              ? "All terms and COT orders in one calendar, on their deadline. Set a deadline when assigning on the Work Board, or move a card here to change it."
              : "What to prioritize each day — all terms and COT in one view; your own column is highlighted."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-2 shadow-sm">
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-sm font-medium"
            value={termId}
            onChange={(e) => setParam({ term: e.target.value || null })}
          >
            <option value="">All terms</option>
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <div className="flex items-center overflow-hidden rounded-md border border-input">
            <button
              className="px-2.5 py-1.5 text-sm hover:bg-accent"
              onClick={() => setParam({ from: addDays(from, -days) })}
              aria-label="Previous"
            >
              ←
            </button>
            <button
              className="border-x border-input px-2.5 py-1.5 text-sm font-medium hover:bg-accent"
              onClick={() => setParam({ from: today })}
            >
              Today
            </button>
            <button
              className="px-2.5 py-1.5 text-sm hover:bg-accent"
              onClick={() => setParam({ from: addDays(from, days) })}
              aria-label="Next"
            >
              →
            </button>
          </div>
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
            Jump to
            <input
              type="date"
              value={from}
              onChange={(e) => setParam({ from: e.target.value || null })}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              aria-label="Jump to a start date"
            />
          </label>
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={days}
            onChange={(e) => setParam({ days: e.target.value })}
          >
            <option value="7">7 days</option>
            <option value="14">14 days</option>
            <option value="30">30 days</option>
          </select>
          {isAdmin && (
            <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={showAllStaff}
                onChange={(e) => setShowAllStaff(e.target.checked)}
                className="h-4 w-4 rounded border-input"
              />
              Show all staff
            </label>
          )}
          {isAdmin && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setStaffMenuOpen((o) => !o)}
                className={`h-9 rounded-md border px-2.5 text-sm ${
                  staffFilter.size > 0 ? "border-foreground bg-foreground text-background" : "border-input hover:bg-accent"
                }`}
                aria-expanded={staffMenuOpen}
              >
                {staffFilter.size > 0 ? `Staff: ${staffFilter.size} selected` : "Filter staff"} ▾
              </button>
              {staffMenuOpen && (
                <div className="absolute z-40 mt-1 max-h-72 w-56 overflow-auto rounded-md border border-border bg-card p-1 shadow-lg">
                  <div className="flex items-center justify-between px-2 py-1 text-xs text-muted-foreground">
                    <span>Show only these staff</span>
                    {staffFilter.size > 0 && (
                      <button type="button" className="text-primary underline" onClick={() => setStaffFilter(new Set())}>
                        Clear
                      </button>
                    )}
                  </div>
                  {allStaff.map((s) => (
                    <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-accent">
                      <input
                        type="checkbox"
                        checked={staffFilter.has(s.id)}
                        onChange={() => toggleStaff(s.id)}
                        className="h-4 w-4 rounded border-input"
                      />
                      {s.name}
                    </label>
                  ))}
                  <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-accent">
                    <input
                      type="checkbox"
                      checked={staffFilter.has(UNASSIGNED)}
                      onChange={() => toggleStaff(UNASSIGNED)}
                      className="h-4 w-4 rounded border-input"
                    />
                    Unassigned
                  </label>
                </div>
              )}
            </div>
          )}
          {isAdmin && <AvailabilityDialog allStaff={allStaff} defaultFrom={from} />}
          <div className="relative">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search customer, subject…"
              className="h-9 w-56 rounded-md border border-input bg-background pl-2 pr-6 text-sm"
              aria-label="Search schedule"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="text-sm font-medium text-muted-foreground">
        {rangeLabel}
        {q && <span className="ml-2 text-primary">· filtered by “{q}”</span>}
      </div>

      {visibleBackjobs.length > 0 && (
        <div className="rounded-xl border border-red-300 bg-red-50 shadow-sm dark:border-red-900/60 dark:bg-red-950/20">
          <button
            type="button"
            onClick={() => setBackjobsOpen((o) => !o)}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
            aria-expanded={backjobsOpen}
          >
            <span className="text-sm font-semibold text-red-700 dark:text-red-300">
              🔴 Back jobs — {visibleBackjobs.length} item{visibleBackjobs.length === 1 ? "" : "s"} in revision
            </span>
            <span className="text-xs text-red-700/80 dark:text-red-300/80">{backjobsOpen ? "Hide ▲" : "Show ▼"}</span>
          </button>
          {backjobsOpen && (
            <ul className="max-h-64 divide-y divide-red-200/70 overflow-auto border-t border-red-200/70 dark:divide-red-900/50 dark:border-red-900/50">
              {visibleBackjobs.map((b) => (
                <li key={b.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-sm">
                  <span className="rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                    {DELIVERABLE_TYPE_LABELS[b.type]}
                  </span>
                  <span className="font-medium">{b.title}</span>
                  <span className="text-muted-foreground">{b.subtitle}</span>
                  {isAdmin && <span className="text-xs text-muted-foreground">· {b.assigneeName ?? "Unassigned"}</span>}
                  {b.date ? (
                    <button
                      type="button"
                      onClick={() => setParam({ from: b.date, days: String(days) })}
                      className="text-xs font-medium text-primary underline hover:no-underline"
                    >
                      {dateFmt.format(new Date(`${b.date}T00:00:00+08:00`))} → go to date
                    </button>
                  ) : (
                    <span className="text-xs text-muted-foreground">(no deadline set)</span>
                  )}
                  {b.scheduleNote && (
                    <span className="w-full text-xs italic text-amber-700 dark:text-amber-400">📝 {b.scheduleNote}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {q.trim() && (
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {matches.length} match{matches.length === 1 ? "" : "es"} for “{q.trim()}” — scheduled date, staff & note
          </div>
          {matches.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              Nothing in this date range matches. Try a wider range (14 / 30 days) or the Next arrow.
            </p>
          ) : (
            <ul className="max-h-64 divide-y divide-border/60 overflow-auto">
              {matches.map((it) => (
                <li key={it.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-sm">
                  <span className="w-24 shrink-0 font-semibold tabular-nums">
                    {dateFmt.format(new Date(`${it.dueDate}T00:00:00+08:00`))}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      {dayShortFmt.format(new Date(`${it.dueDate}T00:00:00+08:00`))}
                    </span>
                  </span>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium">
                    {DELIVERABLE_TYPE_LABELS[it.type]}
                  </span>
                  <span className="font-medium">{it.title}</span>
                  <span className="text-muted-foreground">{it.subtitle}</span>
                  <span className="text-xs text-muted-foreground">· {it.assigneeName ?? "Unassigned"}</span>
                  {it.overdue && <span className="text-xs font-semibold text-destructive">· OVERDUE</span>}
                  {it.scheduleNote && (
                    <span className="w-full pl-24 text-xs italic text-amber-700 dark:text-amber-400">
                      📝 {it.scheduleNote}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
          <button className="ml-2 underline" onClick={() => setError(null)}>
            dismiss
          </button>
        </div>
      )}

      {columns.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-muted/30 px-3 py-16 text-center">
          <span className="text-4xl">🗓️</span>
          <p className="text-sm font-medium text-muted-foreground">Nothing scheduled in this range.</p>
          <p className="text-xs text-muted-foreground">Try the Next arrow, or set deadlines when you assign work on the Work Board.</p>
        </div>
      ) : (
        <div className="max-h-[calc(100vh-11rem)] overflow-auto rounded-xl border border-border shadow-sm">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-30 min-w-[7rem] border-b border-r border-border bg-muted p-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Date
                </th>
                {columns.map((c) => {
                  const color = colorFor(c.id);
                  const isMe = c.id === currentUserId;
                  return (
                    <th
                      key={c.id}
                      className="sticky top-0 z-10 min-w-[12rem] border-b border-l border-border bg-card p-2.5 text-left align-middle"
                      style={{ borderBottomWidth: 3, borderBottomColor: color }}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-sm"
                          style={{ backgroundColor: color }}
                        >
                          {initials(c.name)}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold leading-tight">
                            {c.name}
                            {isMe && <span className="ml-1 text-[10px] font-bold uppercase text-primary">you</span>}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {perColumnCount.get(c.id) ?? 0} item{(perColumnCount.get(c.id) ?? 0) === 1 ? "" : "s"}
                            {(() => {
                              const totalPts =
                                Math.round(
                                  ((perColumnPoints.get(c.id) ?? 0) + (insetPointsByUser.get(c.id) ?? 0)) * 100,
                                ) / 100;
                              return totalPts > 0 ? (
                                <span className="ml-1 font-semibold text-foreground">· {fmtPts(totalPts)} pts</span>
                              ) : null;
                            })()}
                          </div>
                        </div>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {dates.map((date) => {
                const isToday = date === today;
                const weekend = isWeekend(date);
                const byCol = grid.get(date);
                const past = date < today;
                return (
                  <tr key={date} className={cn(isToday && "bg-primary/[0.04]")}>
                    <th
                      scope="row"
                      className={cn(
                        "sticky left-0 z-20 min-w-[7rem] border-b border-r border-border p-3 text-left align-top font-normal",
                        isToday ? "bg-primary text-primary-foreground" : weekend ? "bg-muted/70" : "bg-card",
                      )}
                    >
                      <div className={cn("text-lg font-bold leading-none", !isToday && "text-foreground")}>
                        {dateFmt.format(new Date(`${date}T00:00:00`))}
                      </div>
                      <div className={cn("mt-1 text-xs font-medium", isToday ? "text-primary-foreground/80" : "text-muted-foreground")}>
                        <span className="md:hidden">{dayShortFmt.format(new Date(`${date}T00:00:00`))}</span>
                        <span className="hidden md:inline">{dayNameFmt.format(new Date(`${date}T00:00:00`))}</span>
                      </div>
                      {isToday && (
                        <div className="mt-1 inline-block rounded-full bg-primary-foreground/20 px-2 py-0.5 text-[10px] font-bold uppercase">
                          Today
                        </div>
                      )}
                    </th>
                    {columns.map((c) => {
                      const color = colorFor(c.id);
                      // Red-alert items float to the top of the cell so they're
                      // the first card seen for that day/editor.
                      const cell = (byCol?.get(c.id) ?? [])
                        .slice()
                        .sort((a, b) => Number(b.redAlert) - Number(a.redAlert));
                      const isMe = c.id === currentUserId;
                      const availKey = `${c.id}|${date}`;
                      const avail = c.id === UNASSIGNED ? null : availByKey.get(availKey) ?? null;
                      const cellTasks = (c.id === UNASSIGNED ? [] : taskGrid.get(date)?.get(c.id) ?? [])
                        .slice()
                        // Undone first, then by priority (high → low).
                        .sort(
                          (a, b) =>
                            Number(a.done) - Number(b.done) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
                        );
                      // Admins add to their own column; the owner can add to any
                      // staffer's column (assign a task to that person).
                      const canAddTask =
                        c.id !== UNASSIGNED && (currentUserRole === "owner" || (isMe && isAdmin));
                      const cellInsets = c.id === UNASSIGNED ? [] : insetGrid.get(date)?.get(c.id) ?? [];
                      // Admins can add an INSET to any editor's column.
                      const canAddInset = c.id !== UNASSIGNED && isAdmin;
                      return (
                        <td
                          key={c.id}
                          className={cn(
                            "group border-b border-l border-border p-2 align-top",
                            weekend && "bg-muted/20",
                            isMe && "bg-primary/[0.03]",
                            // Whole-cell tint when the staffer is off this day — wins over the above.
                            avail && AVAILABILITY[avail].cell,
                          )}
                          style={{ borderLeftColor: `${color}33` }}
                        >
                          {c.id !== UNASSIGNED && (
                            <AvailabilityCell
                              editorId={c.id}
                              date={date}
                              current={avail}
                              isAdmin={isAdmin}
                              onSet={setAvailability}
                              pending={pending && busyId === availKey}
                            />
                          )}
                          {cell.length === 0 && cellTasks.length === 0 && cellInsets.length === 0 && !canAddTask && !canAddInset ? (
                            <div className="min-h-[1.5rem]" />
                          ) : (
                            <div className="flex flex-col gap-2">
                              {/* Potential points this editor could earn from
                                  everything assigned on this day (incl. INSET). */}
                              {(cell.length > 0 || cellInsets.length > 0) &&
                                (() => {
                                  const cellPoints =
                                    Math.round(
                                      (cell.reduce((s, it) => s + it.points, 0) +
                                        cellInsets.reduce((s, it) => s + it.points, 0)) *
                                        100,
                                    ) / 100;
                                  return cellPoints > 0 ? (
                                    <div
                                      className="flex items-center justify-between rounded-md border border-dashed px-1.5 py-0.5 text-[11px] font-semibold"
                                      style={{ borderColor: `${color}66`, color }}
                                      title="Potential points from everything assigned to this editor on this day"
                                    >
                                      <span>⭐ {fmtPts(cellPoints)} pts</span>
                                      <span className="font-normal text-muted-foreground">
                                        {cell.length + cellInsets.length} item
                                        {cell.length + cellInsets.length === 1 ? "" : "s"}
                                      </span>
                                    </div>
                                  ) : null;
                                })()}
                              {/* INSET cards float to the top of the editor's day. */}
                              {cellInsets.map((ins) => (
                                <InsetCard key={ins.id} inset={ins} isAdmin={isAdmin} currentUserId={currentUserId} />
                              ))}
                              {canAddInset && <AddInsetInline date={date} editorId={c.id} />}
                              {cell.map((it) => (
                                <ScheduleCard
                                  key={it.id}
                                  item={it}
                                  isAdmin={isAdmin}
                                  showHistory={canSeeHistory}
                                  overdue={(past || it.overdue) && it.status !== "approved" && it.status !== "uploaded"}
                                  today={today}
                                  onReschedule={reschedule}
                                  onSaveNote={saveNote}
                                  onRequestRevision={requestRevision}
                                  pending={pending && busyId === it.id}
                                />
                              ))}
                              {cellTasks.map((t) => (
                                <TaskChip
                                  key={t.id}
                                  task={t}
                                  canManage={canManageTask(t.userId)}
                                  onToggle={toggleTask}
                                  onDelete={deleteTask}
                                  onSetPriority={setTaskPriority}
                                  pending={pending}
                                />
                              ))}
                              {canAddTask && (
                                <AddTaskInline date={date} targetUserId={c.id} onAdd={addTask} pending={pending} />
                              )}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-border bg-card p-3 text-xs">
        <span className="font-semibold uppercase tracking-wide text-muted-foreground">Status</span>
        {SCHEDULE_STATUSES.map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <span className={cn("h-3 w-3 rounded", STATUS_STYLES[s].bar)} />
            {STATUS_LABELS[s]}
          </span>
        ))}
        <span className="flex items-center gap-1.5 text-destructive">
          <span className="h-3 w-3 rounded bg-destructive/70" /> Overdue tag = past deadline
        </span>
        <span className="ml-2 border-l border-border pl-3 font-semibold uppercase tracking-wide text-muted-foreground">
          Off
        </span>
        {AVAILABILITY_KINDS.map((k) => (
          <span key={k} className="flex items-center gap-1">
            <span aria-hidden>{AVAILABILITY[k].emoji}</span>
            {AVAILABILITY[k].label}
          </span>
        ))}
      </div>
    </div>
  );
}
