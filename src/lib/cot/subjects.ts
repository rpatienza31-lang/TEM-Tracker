/**
 * COT subject names are free text, so the same subject appears under many
 * spellings and abbreviations ("Araling Panlipunan", "Aralling Panlipunan",
 * "AP", "Arpan", …). This clusters those variants into one canonical subject so
 * the Available Library filter shows each real subject once.
 */

// Known abbreviations / shorthand → canonical label. The despaced, lowercased
// normalized form is the key. Add to this as new shorthand turns up.
const ALIASES: Record<string, string> = {
  ap: "Araling Panlipunan",
  arpan: "Araling Panlipunan",
  aralpan: "Araling Panlipunan",
  arpn: "Araling Panlipunan",
  esp: "Edukasyon sa Pagpapakatao",
  afa: "Agriculture and Fishery Arts",
  tle: "TLE",
  epp: "EPP",
  ict: "ICT",
  mapeh: "MAPEH",
  gmrc: "GMRC",
  math: "Mathematics",
  mathematics: "Mathematics",
  mtb: "MTB-MLE",
  mtbmle: "MTB-MLE",
  ap4: "Araling Panlipunan",
};

/** lowercase, drop a trailing grade number, keep letters/digits/ñ and single spaces. */
function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s*\d+\s*$/, "")
    .replace(/[^a-z0-9ñ ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A clean, human spelling of a raw subject (trimmed, trailing grade number removed). */
export function cleanSubjectDisplay(s: string): string {
  return s.replace(/\s*\d+\s*$/, "").replace(/\s+/g, " ").trim() || s.trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

/** Two normalized subjects are "the same" when they're close enough to be typos. */
function sameSubject(a: string, b: string): boolean {
  if (a === b) return true;
  // Short strings (codes like AP/ESP/EPP) only merge via the alias table, never fuzzily.
  if (a.replace(/ /g, "").length < 5 || b.replace(/ /g, "").length < 5) return false;
  const d = levenshtein(a, b);
  return d <= Math.max(2, Math.floor(Math.max(a.length, b.length) * 0.2));
}

export type SubjectClusters = {
  /** Exact raw subject string → cluster key. */
  keyOf: Map<string, string>;
  /** Cluster key → display label. */
  label: Map<string, string>;
  /** Sorted { key, label } for a dropdown. */
  options: { key: string; label: string }[];
};

/** Clusters all the raw subject strings into canonical subjects. */
export function buildSubjectClusters(raws: (string | null | undefined)[]): SubjectClusters {
  const rawList = [...new Set(raws.map((r) => (r ?? "").trim()).filter(Boolean))];

  // Each raw maps to a "seed" normalized string: the alias canonical when known,
  // otherwise its own normalized form.
  const seedOf = new Map<string, string>();
  for (const raw of rawList) {
    const n = norm(raw);
    const despaced = n.replace(/ /g, "");
    const alias = ALIASES[despaced];
    seedOf.set(raw, alias ? norm(alias) : n);
  }

  // Greedily cluster the distinct seeds (longest first, so the full name anchors).
  const seeds = [...new Set(seedOf.values())].sort((a, b) => b.length - a.length);
  const clusters: { rep: string; members: Set<string> }[] = [];
  for (const seed of seeds) {
    const hit = clusters.find((c) => sameSubject(seed, c.rep));
    if (hit) hit.members.add(seed);
    else clusters.push({ rep: seed, members: new Set([seed]) });
  }
  const clusterKeyOfSeed = new Map<string, string>();
  for (const c of clusters) for (const m of c.members) clusterKeyOfSeed.set(m, c.rep);

  const keyOf = new Map<string, string>();
  const labelCounts = new Map<string, Map<string, number>>();
  const aliasLabelOf = new Map<string, string>();
  for (const raw of rawList) {
    const ck = clusterKeyOfSeed.get(seedOf.get(raw)!)!;
    keyOf.set(raw, ck);
    const despaced = norm(raw).replace(/ /g, "");
    if (ALIASES[despaced]) aliasLabelOf.set(ck, ALIASES[despaced]);
    const disp = cleanSubjectDisplay(raw);
    const m = labelCounts.get(ck) ?? new Map<string, number>();
    m.set(disp, (m.get(disp) ?? 0) + 1);
    labelCounts.set(ck, m);
  }

  const label = new Map<string, string>();
  for (const [ck, m] of labelCounts) {
    const alias = aliasLabelOf.get(ck);
    if (alias) {
      label.set(ck, alias);
      continue;
    }
    // Most common clean spelling, tie-break by shortest then alphabetical.
    const best = [...m.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]),
    )[0][0];
    label.set(ck, best);
  }

  const options = [...label.entries()]
    .map(([key, l]) => ({ key, label: l }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return { keyOf, label, options };
}
