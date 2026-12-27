"use client";

import { useMemo, useState } from "react";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Row = {
  id: string;
  userName: string;
  workDate: string;
  timeOut: string | null;
  hours: string | null;
  productivity: string;
};

/** Admin view of the productivity reports staff submit at clock-out — collapsed
 * by default (the list gets long), with filters by staff and date. */
export function ProductivityLog({ rows }: { rows: Row[] }) {
  const [open, setOpen] = useState(false);
  const [staff, setStaff] = useState("all");
  const [date, setDate] = useState("");

  const staffOptions = useMemo(
    () => [...new Set(rows.map((r) => r.userName))].sort((a, b) => a.localeCompare(b)),
    [rows],
  );

  const filtered = useMemo(
    () => rows.filter((r) => (staff === "all" || r.userName === staff) && (!date || r.workDate === date)),
    [rows, staff, date],
  );

  const selectClass = "h-9 rounded-md border border-input bg-background px-2 text-sm";

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex w-fit items-center gap-1.5 rounded-md text-sm font-medium text-primary underline decoration-dotted underline-offset-2 hover:decoration-solid"
        aria-expanded={open}
      >
        {open ? "Hide" : "Show"} reports
        <span className="text-xs text-muted-foreground">
          ({rows.length}) {open ? "▲" : "▼"}
        </span>
      </button>

      {open && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select value={staff} onChange={(e) => setStaff(e.target.value)} className={selectClass} aria-label="Filter by staff">
              <option value="all">All staff</option>
              {staffOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={selectClass}
              aria-label="Filter by date"
            />
            {(staff !== "all" || date) && (
              <button
                type="button"
                onClick={() => {
                  setStaff("all");
                  setDate("");
                }}
                className="text-xs text-primary underline"
              >
                Clear filters
              </button>
            )}
            <span className="text-xs text-muted-foreground">
              {filtered.length} of {rows.length}
            </span>
          </div>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-40">Staff</TableHead>
                  <TableHead className="w-28">Date</TableHead>
                  <TableHead className="w-24">Clock out</TableHead>
                  <TableHead className="w-20">Hours</TableHead>
                  <TableHead>What they did</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.userName}</TableCell>
                    <TableCell className="text-muted-foreground">{r.workDate}</TableCell>
                    <TableCell className="text-muted-foreground">{r.timeOut ?? "—"}</TableCell>
                    <TableCell className="tabular-nums">{r.hours ?? "—"}</TableCell>
                    <TableCell className="whitespace-pre-wrap">{r.productivity}</TableCell>
                  </TableRow>
                ))}
                {filtered.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground">
                      {rows.length === 0 ? "No productivity reports for this date range." : "No reports match the filters."}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
