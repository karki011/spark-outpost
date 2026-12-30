export interface PlaceForm {
  id: string;
  message: string;
  lines: (text: string) => number[];
}

export type PlaceFormCounts = Record<string, Record<string, number>>;

export interface PlaceFormViolation {
  file: string;
  line: number;
  message: string;
}

const WEB_SOURCE = /^apps\/web\/src\/.*\.tsx?$/;
const EXEMPT =
  /^apps\/web\/src\/(places\/|test\/|phone\/use-remote-client\.ts$)|\.test\.|test-support|test-kit/;
const PLAN = 'docs/architecture/PLACE_SCOPED_CLIENT.md';
const RELATIVE_IMPORT = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*'\.[^']*'/g;
const LOCAL_BINDING = /^(?:api|request|LOCAL_CONNECTION|(?!use[A-Z]|create[A-Z])[a-z]\w*Api)$/;

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

function matchLines(pattern: RegExp): (text: string) => number[] {
  return (text) => [...text.matchAll(pattern)].map((match) => lineOf(text, match.index));
}

function localBindingImports(text: string): number[] {
  return [...text.matchAll(RELATIVE_IMPORT)]
    .filter((match) =>
      (match[1] ?? '')
        .split(',')
        .some((name) => LOCAL_BINDING.test(name.trim().split(/\s+/)[0] ?? '')),
    )
    .map((match) => lineOf(text, match.index));
}

export const PLACE_FORMS: readonly PlaceForm[] = [
  {
    id: 'local-api',
    message:
      'api or request imported from api/client.ts; use useApi(), apiOf(client) or the place connection',
    lines: localBindingImports,
  },
  {
    id: 'same-origin-path',
    message: 'A /api path written out; ask the place connection for it',
    lines: matchLines(/['"`]\/api(?=[/'"`?$])/g),
  },
  {
    id: 'own-stream',
    message: 'EventSource or WebSocket opened directly; open it through the place connection',
    lines: matchLines(/\bnew (?:EventSource|WebSocket)\(/g),
  },
  {
    id: 'page-remote',
    message: 'useRemoteClient() answers for the whole page; use usePaneRemote()',
    lines: matchLines(/\buseRemoteClient\(/g),
  },
  {
    id: 'unplaced-cache',
    message: 'QueryClient made without a place; use createPlaceQueries()',
    lines: matchLines(/\bnew QueryClient\(/g),
  },
];

export function placeFormLines(file: string, text: string): Record<string, number[]> {
  if (!WEB_SOURCE.test(file) || EXEMPT.test(file)) return {};
  const found: Record<string, number[]> = {};
  for (const form of PLACE_FORMS) {
    const lines = form.lines(text);
    if (lines.length > 0) found[form.id] = lines;
  }
  return found;
}

export function countPlaceForms(sources: ReadonlyMap<string, string>): PlaceFormCounts {
  const counts: PlaceFormCounts = {};
  for (const file of [...sources.keys()].sort()) {
    const entries = Object.entries(placeFormLines(file, sources.get(file) ?? ''));
    if (entries.length === 0) continue;
    counts[file] = Object.fromEntries(entries.map(([id, lines]) => [id, lines.length]));
  }
  return counts;
}

export function placeFormTotals(counts: PlaceFormCounts): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const form of PLACE_FORMS) totals[form.id] = 0;
  for (const forms of Object.values(counts)) {
    for (const [id, count] of Object.entries(forms)) totals[id] = (totals[id] ?? 0) + count;
  }
  return totals;
}

export function checkPlaceForms(
  sources: ReadonlyMap<string, string>,
  baseline: PlaceFormCounts,
): PlaceFormViolation[] {
  const violations: PlaceFormViolation[] = [];
  for (const [file, text] of sources) {
    const found = placeFormLines(file, text);
    for (const form of PLACE_FORMS) {
      const lines = found[form.id] ?? [];
      const allowed = baseline[file]?.[form.id] ?? 0;
      if (lines.length > allowed) {
        violations.push({
          file,
          line: lines[allowed] ?? 1,
          message: `${form.message} (${lines.length} here, ${allowed} allowed); see ${PLAN}`,
        });
      }
      if (lines.length < allowed) {
        violations.push({
          file,
          line: 1,
          message: `${form.id} is down to ${lines.length} from ${allowed}; run pnpm check:source --lower-places`,
        });
      }
    }
  }
  for (const file of Object.keys(baseline)) {
    if (sources.has(file)) continue;
    violations.push({
      file,
      line: 1,
      message: 'Listed in the place baseline but gone; run pnpm check:source --lower-places',
    });
  }
  return violations;
}

export function onlyLowered(next: PlaceFormCounts, baseline: PlaceFormCounts): boolean {
  return Object.entries(next).every(([file, forms]) =>
    Object.entries(forms).every(([id, count]) => count <= (baseline[file]?.[id] ?? 0)),
  );
}
