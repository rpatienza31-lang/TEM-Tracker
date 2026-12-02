"use client";

import { useEffect, useState } from "react";

/** Shows the public shareable Available Library link with a copy button (admins). */
export function ShareLibraryLink() {
  const [url, setUrl] = useState("/library");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      setUrl(`${window.location.origin}/library`);
    } catch {
      /* ignore */
    }
  }, []);

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-teal-300 bg-teal-50 p-3 dark:border-teal-800 dark:bg-teal-950/30">
      <div className="text-sm font-semibold text-teal-800 dark:text-teal-200">🔗 Public shareable link</div>
      <p className="text-xs text-muted-foreground">
        Anyone with this link can browse the finished lessons (Term, Grade, Subject, Topic, Competency, Indicator). No
        customer names, payments, editors, or files are shown.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className="h-8 min-w-0 flex-1 rounded border border-input bg-background px-2 text-xs"
          aria-label="Public library link"
        />
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(url).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              },
              () => {},
            );
          }}
          className="rounded border border-teal-400 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-100 dark:text-teal-300 dark:hover:bg-teal-900"
        >
          {copied ? "Copied ✓" : "Copy link"}
        </button>
        <a
          href="/library"
          target="_blank"
          rel="noopener"
          className="rounded border border-input px-2.5 py-1 text-xs font-medium hover:bg-accent"
        >
          Open ↗
        </a>
      </div>
    </div>
  );
}
