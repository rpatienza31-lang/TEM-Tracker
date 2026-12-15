"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { DailyBudgetRow } from "@/lib/payroll/daily-budget";
import { setDailyBudgetPointsAction, setDailyBudgetRateAction } from "./actions";

const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
const fmtPts = (n: number) => String(Math.round(n * 100) / 100);

/** Inline editor for one staffer's daily-budget points (override, or auto). */
function PointsCell({ row, rate }: { row: DailyBudgetRow; rate: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [value, setValue] = useState(String(row.points));
  const [error, setError] = useState<string | null>(null);
  const dirty = value.trim() !== String(row.points);

  function save(points: number | null) {
    setError(null);
    startTransition(async () => {
      const res = await setDailyBudgetPointsAction(row.userId, points);
      if (!res.ok) setError(res.message ?? "Could not save.");
      else router.refresh();
    });
  }

  return (
    <div className="flex items-center justify-end gap-1.5">
      <Input
        type="number"
        step="0.01"
        min="0"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="h-8 w-20 text-right tabular-nums"
        aria-label={`Daily budget points for ${row.fullName}`}
      />
      {dirty && (
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => save(Number(value))}>
          Save
        </Button>
      )}
      {!dirty && row.overridePoints != null && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setValue(String(row.autoPoints));
            save(null);
          }}
          title={`Clear override — use the auto count (${fmtPts(row.autoPoints)})`}
          className="text-[11px] text-primary underline"
        >
          auto
        </button>
      )}
      {error && <span className="text-[11px] text-destructive">{error}</span>}
    </div>
  );
}

/** Editable peso-per-point rate for the daily budget. */
function RateEditor({ rate }: { rate: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [value, setValue] = useState(String(rate));
  const dirty = value.trim() !== String(rate);
  return (
    <div className="flex items-end gap-2">
      <div className="flex flex-col gap-1">
        <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="dbRate">
          ₱ / point
        </label>
        <Input
          id="dbRate"
          type="number"
          step="0.01"
          min="0"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-9 w-28"
        />
      </div>
      {dirty && (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const res = await setDailyBudgetRateAction(Number(value));
              if (res.ok) router.refresh();
            })
          }
        >
          Save rate
        </Button>
      )}
    </div>
  );
}

export function DailyBudgetTable({ rows, rate }: { rows: DailyBudgetRow[]; rate: number }) {
  const totalAmount = Math.round(rows.reduce((s, r) => s + r.amount, 0) * 100) / 100;

  return (
    <div className="flex flex-col gap-3">
      <RateEditor rate={rate} />
      <p className="text-xs text-muted-foreground">
        Points default to each staffer&apos;s approved points for the period (from Dec 12) — edit to override, or press
        <b> auto</b> to revert. The amount is added to their pay and shown on the payslip.
      </p>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Staff</TableHead>
              <TableHead className="text-right">Auto points</TableHead>
              <TableHead className="text-right">Points (editable)</TableHead>
              <TableHead className="text-right">Daily budget</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.userId}>
                <TableCell className="font-medium">{r.fullName}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{fmtPts(r.autoPoints)}</TableCell>
                <TableCell className="text-right">
                  <PointsCell row={r} rate={rate} />
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{peso.format(r.amount)}</TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  No staff to show.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
          {rows.length > 0 && (
            <tfoot>
              <TableRow className="border-t-2 border-border bg-muted/40 font-semibold">
                <TableCell colSpan={3}>Total</TableCell>
                <TableCell className="text-right tabular-nums">{peso.format(totalAmount)}</TableCell>
              </TableRow>
            </tfoot>
          )}
        </Table>
      </div>
    </div>
  );
}
