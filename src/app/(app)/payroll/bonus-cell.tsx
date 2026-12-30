"use client";

import { useActionState, useEffect, useState } from "react";

import { setUserBonusAction, type SetRateState } from "./actions";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

const initial: SetRateState = { status: "idle" };

/** Inline editor for a staff member's bonus / added pay (added to their payout) —
 * e.g. change owed ("sukli") or the owner repaying a debt to the staffer. */
export function BonusCell({ userId, amount, note }: { userId: string; amount: number; note?: string | null }) {
  const [state, formAction, pending] = useActionState(setUserBonusAction, initial);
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

  return (
    <form action={formAction} className="flex flex-col gap-1.5">
      <input type="hidden" name="userId" value={userId} />
      <div className="flex items-center gap-2">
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
            className="w-28"
            aria-label="Bonus / added pay in pesos"
          />
        </div>
        {dirty && (
          <Button type="submit" size="sm" variant="secondary" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        )}
        {!dirty && justSaved && <span className="text-xs text-status-approved">Saved ✓</span>}
      </div>
      <Input
        name="note"
        type="text"
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        placeholder="What is this bonus for? (shows on payslip)"
        className="h-8 w-56 text-xs"
        aria-label="Bonus description"
      />
      {state.status === "error" && <span className="text-xs text-destructive">{state.message}</span>}
    </form>
  );
}
