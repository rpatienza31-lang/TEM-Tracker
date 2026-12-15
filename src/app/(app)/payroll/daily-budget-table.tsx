import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { DailyBudgetRow } from "@/lib/payroll/daily-budget";

const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
const fmtPts = (n: number) => String(Math.round(n * 100) / 100);

/**
 * Point-funded daily budget: points each editor earned in the window × the
 * per-point rate, an allowance given on top of normal pay on salary day. The
 * window and rate are set via the form; totals are read from approved work, so
 * they're correct even after a salary was already paid.
 */
export function DailyBudgetTable({
  rows,
  rate,
  budgetFrom,
  budgetTo,
  from,
  to,
}: {
  rows: DailyBudgetRow[];
  rate: number;
  budgetFrom: string;
  budgetTo: string;
  from: string;
  to: string;
}) {
  const totalPoints = Math.round(rows.reduce((s, r) => s + r.points, 0) * 100) / 100;
  const totalAmount = Math.round(rows.reduce((s, r) => s + r.points * rate, 0) * 100) / 100;

  return (
    <div className="flex flex-col gap-3">
      {/* Keep the main payroll period (from/to) when updating the budget window. */}
      <form className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="from" value={from} />
        <input type="hidden" name="to" value={to} />
        <div className="flex flex-col gap-1">
          <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="budgetFrom">
            Points earned from
          </label>
          <Input id="budgetFrom" name="budgetFrom" type="date" defaultValue={budgetFrom} className="w-40" />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="budgetTo">
            To
          </label>
          <Input id="budgetTo" name="budgetTo" type="date" defaultValue={budgetTo} className="w-40" />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground" htmlFor="budgetRate">
            ₱ / point
          </label>
          <Input id="budgetRate" name="budgetRate" type="number" step="0.01" min="0" defaultValue={rate} className="w-28" />
        </div>
        <Button type="submit" variant="secondary">
          Update
        </Button>
      </form>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Editor</TableHead>
              <TableHead className="text-right">Points earned</TableHead>
              <TableHead className="text-right">₱ / point</TableHead>
              <TableHead className="text-right">Daily budget</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.editorId}>
                <TableCell className="font-medium">{r.fullName}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtPts(r.points)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{peso.format(rate)}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">
                  {peso.format(Math.round(r.points * rate * 100) / 100)}
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  No points earned in this window.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
          {rows.length > 0 && (
            <tfoot>
              <TableRow className="border-t-2 border-border bg-muted/40 font-semibold">
                <TableCell>Total</TableCell>
                <TableCell className="text-right tabular-nums">{fmtPts(totalPoints)}</TableCell>
                <TableCell />
                <TableCell className="text-right tabular-nums">{peso.format(totalAmount)}</TableCell>
              </TableRow>
            </tfoot>
          )}
        </Table>
      </div>
    </div>
  );
}
