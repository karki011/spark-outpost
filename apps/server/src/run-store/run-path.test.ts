import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = new URL('..', import.meta.url).pathname;

const RUN_PATH = [
  'workflow/job-executor.ts',
  'workflow/chat-turn.ts',
  'workflow/chat-turn-steps.ts',
  'workflow/agent-turn.ts',
  'workflow/approval-gate.ts',
  'workflow/do-run.ts',
  'workflow/execute-run.ts',
  'workflow/run-control.ts',
  'workflow/kept-record.ts',
  'workflow/mode-requests.ts',
  'workflow/background-task-bridge.ts',
  'workflow/turn-session.ts',
  'workflow/member-inbox.ts',
];

const LEFT_IN_RUN_PATH: { file: string; line: string }[] = [];

const PG_STORE_BUILDERS = [
  'workflow/executor-deps.ts',
  'companion/assistant-idle.ts',
  'spark-mcp/tools/terminal-run-start.ts',
];

const DATABASE_USE = [
  /^import\s+(?!type\b)[^;]*?from\s+'[^']*\/persistence\/[^']*';/gm,
  /^import\s+(?!type\b)[^;]*?from\s+'[^']*pg-run-store[^']*';/gm,
  /\b[\w.]+\.db\b/g,
  /\.query\s*[<(]/g,
  /\bwithTransaction\(/g,
  /:\s*Db\b/g,
];

interface Use {
  file: string;
  text: string;
}

function databaseUses(file: string): Use[] {
  const source = readFileSync(join(SRC, file), 'utf8');
  const lines = source.split('\n');
  return DATABASE_USE.flatMap((pattern) =>
    [...source.matchAll(pattern)].map((match) => {
      const end = (match.index ?? 0) + match[0].length;
      const line = source.slice(0, end).split('\n').length;
      return { file, text: lines[line - 1] ?? '' };
    }),
  );
}

function left(use: Use): boolean {
  return LEFT_IN_RUN_PATH.some((kept) => kept.file === use.file && use.text.includes(kept.line));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('the run path', () => {
  it('reaches the database only through the run store', () => {
    const uses = RUN_PATH.flatMap(databaseUses).filter((use) => !left(use));
    expect(uses).toEqual([]);
  });

  it('lists nothing as left that is no longer there', () => {
    const uses = RUN_PATH.flatMap(databaseUses);
    const stale = LEFT_IN_RUN_PATH.filter(
      (kept) => !uses.some((use) => use.file === kept.file && use.text.includes(kept.line)),
    );
    expect(stale).toEqual([]);
  });

  it('builds the PostgreSQL run store only at its composition roots', () => {
    const builders = sourceFiles(SRC)
      .map((path) => relative(SRC, path))
      .filter((file) => !file.startsWith('run-store/'))
      .filter((file) => /from '[^']*pg-run-store\.ts'/.test(readFileSync(join(SRC, file), 'utf8')));
    expect(builders.sort()).toEqual([...PG_STORE_BUILDERS].sort());
  });
});
