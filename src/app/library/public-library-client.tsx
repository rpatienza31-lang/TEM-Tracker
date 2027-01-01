"use client";

import { useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import type { PublicCotLesson } from "@/lib/cot/queries";
import { buildSubjectClusters } from "@/lib/cot/subjects";

function lessonForClass(lf: string | null): string {
  const v = (lf ?? "").toLowerCase();
  if (v === "demo") return "bg-violet-100 text-violet-700";
  if (v === "reclass") return "bg-sky-100 text-sky-700";
  if (v === "rqa") return "bg-amber-100 text-amber-700";
  return "bg-slate-100 text-slate-600";
}

type Group = { term: string; termSortKey: string; lessons: PublicCotLesson[] };

export function PublicLibraryClient({ lessons }: { lessons: PublicCotLesson[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // All filters live in the URL, so any view can be shared as a link.
  const term = params.get("term") ?? "all";
  const grade = params.get("grade") ?? "all";
  const subject = params.get("subject") ?? "all";
  const week = params.get("week") ?? "all";
  const lessonFor = params.get("for") ?? "all";
  const q = params.get("q") ?? "";

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    router.replace(next.toString() ? `${pathname}?${next.toString()}` : pathname, { scroll: false });
  }

  // Option lists. Terms are ordered by their sort key; grades numeric; subjects
  // alphabetical. The subject list reflects the chosen term/grade so it stays
  // relevant.
  const terms = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of lessons) if (!m.has(l.termName)) m.set(l.termName, l.termSortKey);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0])).map(([t]) => t);
  }, [lessons]);

  const grades = useMemo(
    () => [...new Set(lessons.map((l) => l.grade).filter((g): g is number => g != null))].sort((a, b) => a - b),
    [lessons],
  );

  // Distinct weeks, sorted numerically (they come from the order form as "1".."14").
  const weeks = useMemo(() => {
    const present = new Set(lessons.map((l) => (l.week ?? "").trim()).filter(Boolean));
    return [...present].sort((a, b) => (Number(a) || 0) - (Number(b) || 0) || a.localeCompare(b));
  }, [lessons]);

  // Distinct "Lesson for" values (Demo / Reclass / RQA / …), in stable order.
  const lessonForOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of lessons) {
      const raw = (l.lessonFor ?? "").trim();
      if (raw) m.set(raw.toLowerCase(), raw);
    }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [lessons]);

  // Fuzzy-cluster free-text subjects/typos into one subject each.
  const subjectClusters = useMemo(() => buildSubjectClusters(lessons.map((l) => l.subjectName)), [lessons]);
  // The clustered subjects present in the chosen term/grade, so the list stays relevant.
  const subjects = useMemo(() => {
    const pool = lessons.filter(
      (l) => (term === "all" || l.termName === term) && (grade === "all" || String(l.grade) === grade),
    );
    const present = new Set(
      pool.map((l) => subjectClusters.keyOf.get((l.subjectName ?? "").trim())).filter((k): k is string => !!k),
    );
    return subjectClusters.options.filter((o) => present.has(o.key));
  }, [lessons, term, grade, subjectClusters]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return lessons.filter((l) => {
      if (term !== "all" && l.termName !== term) return false;
      if (grade !== "all" && String(l.grade) !== grade) return false;
      if (subject !== "all" && subjectClusters.keyOf.get((l.subjectName ?? "").trim()) !== subject) return false;
      if (week !== "all" && (l.week ?? "").trim() !== week) return false;
      if (lessonFor !== "all" && (l.lessonFor ?? "").trim().toLowerCase() !== lessonFor) return false;
      if (!query) return true;
      return [l.subjectName, l.topic, l.competency, l.indicator, l.grade ? `grade ${l.grade}` : ""]
        .filter(Boolean)
        .some((f) => String(f).toLowerCase().includes(query));
    });
  }, [lessons, term, grade, subject, week, lessonFor, q, subjectClusters]);

  const groups = useMemo(() => {
    const byTerm = new Map<string, Group>();
    for (const l of filtered) {
      const g = byTerm.get(l.termName) ?? { term: l.termName, termSortKey: l.termSortKey, lessons: [] };
      g.lessons.push(l);
      byTerm.set(l.termName, g);
    }
    const arr = [...byTerm.values()];
    arr.sort((a, b) => a.termSortKey.localeCompare(b.termSortKey) || a.term.localeCompare(b.term));
    for (const g of arr) {
      g.lessons.sort(
        (a, b) =>
          (a.grade ?? 99) - (b.grade ?? 99) ||
          (a.subjectName ?? "").localeCompare(b.subjectName ?? "") ||
          (a.topic ?? "").localeCompare(b.topic ?? ""),
      );
    }
    return arr;
  }, [filtered]);

  const anyFilter =
    term !== "all" || grade !== "all" || subject !== "all" || week !== "all" || lessonFor !== "all" || q.trim() !== "";

  const selectClass = "h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900";

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8">
      <header className="text-center">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Available Lessons (COT)</h1>
        <p className="mt-1 text-sm text-slate-500">
          Teacher Eva &amp; Manuel Educational Services — ready-made lessons you can request.
        </p>
      </header>

      <div className="flex flex-col gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setParam("q", e.target.value)}
          placeholder="Search topic, competency…"
          className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400"
          aria-label="Search lessons"
        />
        <div className="flex flex-wrap items-center gap-2">
          <select value={term} onChange={(e) => setParam("term", e.target.value)} className={selectClass} aria-label="Filter by term">
            <option value="all">All terms</option>
            {terms.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select value={grade} onChange={(e) => setParam("grade", e.target.value)} className={selectClass} aria-label="Filter by grade">
            <option value="all">All grades</option>
            {grades.map((g) => (
              <option key={g} value={String(g)}>
                Grade {g}
              </option>
            ))}
          </select>
          <select value={subject} onChange={(e) => setParam("subject", e.target.value)} className={selectClass} aria-label="Filter by subject">
            <option value="all">All subjects</option>
            {subjects.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          {weeks.length > 0 && (
            <select value={week} onChange={(e) => setParam("week", e.target.value)} className={selectClass} aria-label="Filter by week">
              <option value="all">All weeks</option>
              {weeks.map((w) => (
                <option key={w} value={w}>
                  Week {w}
                </option>
              ))}
            </select>
          )}
          {lessonForOptions.length > 0 && (
            <select value={lessonFor} onChange={(e) => setParam("for", e.target.value)} className={selectClass} aria-label="Filter by lesson for">
              <option value="all">All types</option>
              {lessonForOptions.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          )}
          {anyFilter && (
            <button
              type="button"
              onClick={() => router.replace(pathname, { scroll: false })}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-600 hover:bg-slate-50"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      <p className="text-xs text-slate-500">
        {filtered.length} lesson{filtered.length === 1 ? "" : "s"} available
      </p>

      {groups.length === 0 && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">
          No lessons match your filters.
        </p>
      )}

      <div className="flex flex-col gap-6">
        {groups.map((g) => (
          <section key={g.term} className="flex flex-col gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wide text-teal-700">{g.term}</h2>

            {/* Mobile: stacked cards so nothing gets clipped on the right. */}
            <div className="flex flex-col gap-3 sm:hidden">
              {g.lessons.map((l) => (
                <div key={l.id} className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-600">
                      {l.grade != null ? `Grade ${l.grade}` : "—"}
                      {l.subjectName ? ` · ${l.subjectName}` : ""}
                      {l.week ? ` · Week ${l.week}` : ""}
                    </div>
                    {l.lessonFor && (
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${lessonForClass(l.lessonFor)}`}>
                        {l.lessonFor}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 break-words font-medium text-slate-800">{l.topic ?? l.competency ?? "—"}</div>
                  {l.topic && l.competency && <div className="mt-0.5 break-words text-xs text-slate-500">{l.competency}</div>}
                  {l.indicator && (
                    <div className="mt-1.5 inline-block break-words rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                      🎯 Indicator: {l.indicator}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop/tablet: full table. */}
            <div className="hidden overflow-hidden rounded-xl border border-slate-200 sm:block">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Grade</th>
                    <th className="px-3 py-2 font-semibold">Subject</th>
                    <th className="px-3 py-2 font-semibold">Week</th>
                    <th className="px-3 py-2 font-semibold">Topic / Competency</th>
                    <th className="px-3 py-2 font-semibold">Type</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {g.lessons.map((l) => (
                    <tr key={l.id} className="align-top">
                      <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-700">
                        {l.grade != null ? `Grade ${l.grade}` : "—"}
                      </td>
                      <td className="px-3 py-2 text-slate-700">{l.subjectName ?? "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-700">{l.week ? `Week ${l.week}` : "—"}</td>
                      <td className="px-3 py-2 text-slate-800">
                        <div className="font-medium">{l.topic ?? l.competency ?? "—"}</div>
                        {l.topic && l.competency && <div className="text-xs text-slate-500">{l.competency}</div>}
                        {l.indicator && (
                          <div className="mt-1 inline-block rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                            🎯 Indicator: {l.indicator}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {l.lessonFor && (
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${lessonForClass(l.lessonFor)}`}>
                            {l.lessonFor}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>

      <footer className="mt-4 border-t border-slate-200 pt-4 text-center text-xs text-slate-400">
        To request a lesson, contact Teacher Eva &amp; Manuel Educational Services. This list is for browsing only.
      </footer>
    </main>
  );
}
