"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { submitCotAction } from "../cot/actions";

/** Lets the assigned staff submit a finished COT deliverable for admin review.
    For a PPT deliverable we surface the link the DLP editor already submitted on
    the same order — the PPT is uploaded into that same folder — and pre-fill it. */
export function CotSubmitDialog({
  itemId,
  itemType,
  dlpFileUrl,
}: {
  itemId: string;
  itemType?: string;
  dlpFileUrl?: string | null;
}) {
  const isPpt = itemType === "COT_PPT";
  const [open, setOpen] = useState(false);
  const [fileUrl, setFileUrl] = useState(isPpt && dlpFileUrl ? dlpFileUrl : "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await submitCotAction(itemId, fileUrl.trim());
      if (!result.ok) {
        setError(result.message ?? "Could not submit.");
        return;
      }
      setOpen(false);
      setFileUrl("");
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary">
          Submit / Done
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Submit COT deliverable</DialogTitle>
          <DialogDescription>
            Paste the link to the finished file (Google Drive, etc.). An admin approves it before it counts.
          </DialogDescription>
        </DialogHeader>
        {dlpFileUrl && (
          <div className="rounded-md border border-indigo-300 bg-indigo-50 p-2 text-sm dark:border-indigo-800 dark:bg-indigo-950/30">
            <div className="font-medium text-indigo-700 dark:text-indigo-300">📎 DLP file link</div>
            <a
              href={dlpFileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-primary underline hover:no-underline"
            >
              {dlpFileUrl}
            </a>
            {isPpt && (
              <p className="mt-1 text-xs text-muted-foreground">
                I-upload ang PPT mo sa parehong folder/link na ito, tapos i-submit ang link.
              </p>
            )}
          </div>
        )}
        <div className="flex flex-col gap-1">
          <Label htmlFor="cotFileUrl">File link</Label>
          <Input
            id="cotFileUrl"
            value={fileUrl}
            onChange={(e) => setFileUrl(e.target.value)}
            placeholder="https://drive.google.com/…"
          />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button onClick={submit} disabled={isPending || !fileUrl.trim()}>
            {isPending ? "Submitting…" : "Submit for review"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
