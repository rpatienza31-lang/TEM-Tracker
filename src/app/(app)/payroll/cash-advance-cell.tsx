"use client";

import { useActionState, useEffect, useState } from "react";

import { setUserCashAdvanceAction, type SetRateState } from "./actions";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

const initial: SetRateState = { status: "idle" };

/** Inline editor for a staff member's cash advance (deducted from their payout). */
export function CashAdvanceCell({ userId, amount, note }: { userId: string; amount: number; note?: string | null }) {
  const [state, formAction, pending] = useActionState(setUserCashAdvanceAction, initial);
  const [value, setValue] = useState(amount.toString());
  const [desc, setDesc] = useState(note ?? "");
  const dirty = value.trim() !== amount.toString() || desc !== (note ?? "");

  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => {
    if (state.status === "ok") {
      setJustSaved(true);
      const t = setTimeout(() => setJustSaved(false), 1600);
      return () => clearTimeout(t);
    }
  }, [state]);

  // Keep the row narrow: only show the note box once there's an amount (or an
  // existing note), so the many ₱0 rows stay compact.
  const showNote = Number(value) > 0 || desc.trim() !== "";

  return (
    <form action={formAction} className="flex flex-col gap-1.5">
      <input type="hidden" name="userId" value={userId} />
      <div className="flex items-center gap-1.5">
        <div className="flex items-center gap-1">
          <span className="text-muted-foreground">₱</span>
          <Input
            name="rate"
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="h-8 w-20"
            aria-label="Cash advance in pesos"
          />
        </div>
        {dirty && (
          <Button type="submit" size="sm" variant="secondary" disabled={pending}>
            {pending ? "…" : "Save"}
          </Button>
        )}
        {!dirty && justSaved && <span className="text-xs text-status-approved">✓</span>}
      </div>
      {showNote && (
        <Input
          name="note"
          type="text"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          placeholder="Para saan? (payslip)"
          className="h-8 w-40 text-xs"
          aria-label="Cash advance description"
        />
      )}
      {state.status === "error" && <span className="text-xs text-destructive">{state.message}</span>}
    </form>
  );
}
