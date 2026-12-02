import type { OutputSummary } from './background-tasks.ts';

const SHOWN_MAX = 200;
const ANSI = new RegExp(
  String.raw`\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007]*(?:\u0007|\u001b\\)`,
  'g',
);
const TESTS_LINE = /^\s*Tests\s+(.+?)\s*\((\d+)\)\s*$/;
const COUNTED_PART = /(\d+)\s+(failed|passed|skipped|todo)/g;
const PLAYWRIGHT_PROGRESS = /\[(\d+)\/(\d+)\]/;
const PLAYWRIGHT_RESULT = /^\s*(\d+)\s+(passed|failed|flaky|skipped)\b/;
const CHECK_LINE = /\t(pass|fail|pending|skipping|cancel)\t/;
const READY =
  /\b(?:ready|listening|running|started|serving|local)\b.*?((?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):\d{2,5})/i;
const OUT_OF = /\b(\d+)\s*(?:\/|of)\s*(\d+)\b/;

export function plainOutputLines(text: string): string[] {
  return text
    .replace(ANSI, '')
    .split('\n')
    .map((line) => {
      const shown = line.split('\r').filter((part) => part !== '');
      return (shown.at(-1) ?? '').trimEnd();
    });
}

function shown(text: string): string {
  return text.length > SHOWN_MAX ? `${text.slice(0, SHOWN_MAX - 1)}…` : text;
}

function vitest(lines: readonly string[]): OutputSummary | null {
  const line = lines.findLast((entry) => TESTS_LINE.test(entry));
  const found = line ? TESTS_LINE.exec(line) : null;
  if (!found) return null;
  const parts = [...found[1]!.matchAll(COUNTED_PART)];
  if (parts.length === 0) return null;
  const total = Number(found[2]);
  const text = parts.map((part) => `${part[1]} ${part[2]}`).join(', ');
  return { text: total > 0 ? `${text} of ${total} tests` : text };
}

function playwright(lines: readonly string[]): OutputSummary | null {
  const results = lines.filter((line) => PLAYWRIGHT_RESULT.test(line));
  if (results.length > 0) {
    const text = results.map((line) => line.trim().split(/\s+\(/)[0]!).join(', ');
    return { text };
  }
  const progress = lines.findLast((line) => PLAYWRIGHT_PROGRESS.test(line));
  const found = progress ? PLAYWRIGHT_PROGRESS.exec(progress) : null;
  if (!found) return null;
  const done = Number(found[1]);
  const total = Number(found[2]);
  if (total === 0 || done > total) return null;
  return { text: `${done} of ${total} tests`, done, total };
}

function prChecks(lines: readonly string[]): OutputSummary | null {
  const states = lines.flatMap((line) => {
    const found = CHECK_LINE.exec(line);
    return found ? [found[1]!] : [];
  });
  if (states.length === 0) return null;
  const count = (state: string) => states.filter((entry) => entry === state).length;
  const parts = [
    [count('pass'), 'passing'],
    [count('fail'), 'failing'],
    [count('pending'), 'pending'],
  ] as const;
  const text = parts
    .filter(([counted]) => counted > 0)
    .map(([counted, word]) => `${counted} ${word}`)
    .join(' · ');
  const settled = states.length - count('pending');
  return { text: `Checks: ${text}`, done: settled, total: states.length };
}

function ready(lines: readonly string[]): OutputSummary | null {
  const line = lines.findLast((entry) => READY.test(entry));
  const found = line ? READY.exec(line) : null;
  return found ? { text: `Ready on ${found[1]!.replace(/^https?:\/\//, '')}` } : null;
}

function lastLine(lines: readonly string[]): OutputSummary | null {
  const last = lines.findLast((line) => line.trim() !== '');
  if (last === undefined) return null;
  const counted = OUT_OF.exec(last);
  const done = counted ? Number(counted[1]) : 0;
  const total = counted ? Number(counted[2]) : 0;
  const text = shown(last.trim());
  return total > 0 && done <= total ? { text, done, total } : { text };
}

export function outputSummary(lines: readonly string[]): OutputSummary | null {
  return vitest(lines) ?? playwright(lines) ?? prChecks(lines) ?? ready(lines) ?? lastLine(lines);
}
