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
  'sub-chats/steered-ask.ts',
  'orchestration/spark-child.ts',
];

const LEFT_IN_RUN_PATH = [
  ['workflow/chat-turn.ts', '? await hooks.planTurn(deps.db, asked)'],
  ['workflow/chat-turn.ts', 'await noteProjectMove(deps.db, input, append, deps.chatFolders)'],
  ['workflow/chat-turn.ts', 'await noteRevertedFiles(deps.db, prepared)'],
  ['workflow/chat-turn-steps.ts', '{ db: deps.db, cards: deps.runStore, append },'],
  ['workflow/chat-turn-steps.ts', 'deps.db,'],
  ['workflow/agent-turn.ts', 'db: Db;'],
  ['workflow/agent-turn.ts', 'createTaskRecorder(deps.db, lease.runId, input.prompt, append, {'],
  ['workflow/agent-turn.ts', 'db: deps.db,'],
  ['workflow/agent-turn.ts', 'db: deps.db,'],
  ['workflow/agent-turn.ts', 'db: deps.db,'],
  ['workflow/agent-turn.ts', 'db: deps.db,'],
  ['workflow/agent-turn.ts', 'deps.db,'],
  ['workflow/agent-turn.ts', 'startTurnReads(deps.db, input, options.prefs)'],
  [
    'workflow/agent-turn.ts',
    'const watch = { ...input, db: deps.db, runId: lease.runId, observations };',
  ],
  [
    'workflow/agent-turn.ts',
    'const guard = { ...input, db: deps.db, runId: lease.runId, append };',
  ],
  ['workflow/agent-turn.ts', 'doBaseline({ ...input, db: deps.db, runId: lease.runId, audit }'],
  ['workflow/agent-turn.ts', 'publishScope(deps.db, input),'],
  ['workflow/agent-turn.ts', 'sparkCommandScope(deps.db, lease.runId, input, { observations }),'],
  ['workflow/do-run.ts', "from '../persistence/run-snapshots.ts';"],
  ['workflow/do-run.ts', 'db: Db;'],
  ['workflow/do-run.ts', 'db: Db,'],
  ['workflow/do-run.ts', 'export async function takeSnapshot(db: Db, runId: string, root: string)'],
  ['workflow/do-run.ts', 'db: options.db,'],
  ['workflow/do-run.ts', 'db: options.db,'],
  ['workflow/do-run.ts', '(await savedSnapshot(options.db, options.runId, root)) ??'],
  ['workflow/do-run.ts', '(await takeSnapshot(options.db, options.runId, root))'],
  ['workflow/do-run.ts', 'snapshotOtherRoots(options.db, options.runId, options.projectRoots),'],
  ['workflow/do-run.ts', 'backupEverywhere(options.db, runIds, snapshots, paths)'],
  ['workflow/do-run.ts', 'return await snapshotRun(db, runId, root);'],
  ['workflow/do-run.ts', 'await saveSnapshot(db, runId, snapshot);'],
  ['workflow/do-run.ts', 'await backupBeforeEdit(db, runId, snapshot, paths);'],
  ['workflow/do-run.ts', 'recordStepRefusal(options.db, options.runId, { what, reason });'],
  ['workflow/member-inbox.ts', "import { newId } from '../persistence/ids.ts';"],
  [
    'workflow/member-inbox.ts',
    "import { shotAnchor } from '../persistence/browser-screenshots.ts';",
  ],
] as const;

const PG_STORE_BUILDERS = [
  'workflow/executor-deps.ts',
  'companion/assistant-idle.ts',
  'spark-mcp/tools/terminal-run-start.ts',
  'terminal/chat-record.ts',
];

const DATABASE_USE = [
  /^import\s+(?!type\b)[^;]*?from\s+'[^']*\/persistence\/[^']*';/gm,
  /^import\s+(?!type\b)[^;]*?from\s+'[^']*pg-run-store[^']*';/gm,
  /\b[\w.]+\.db\b/g,
  /\.query\s*[<(]/g,
  /\bwithTransaction\(/g,
  /:\s*Db\b/g,
  /\bdb\b(?![.'])/g,
];

interface Use {
  file: string;
  line: number;
  text: string;
}

function databaseUses(file: string): Use[] {
  const source = readFileSync(join(SRC, file), 'utf8');
  const lines = source.split('\n');
  const found = new Map<number, Use>();
  for (const pattern of DATABASE_USE) {
    for (const match of source.matchAll(pattern)) {
      const end = (match.index ?? 0) + match[0].length;
      const line = source.slice(0, end).split('\n').length;
      found.set(line, { file, line, text: lines[line - 1] ?? '' });
    }
  }
  return [...found.values()];
}

function unexplained(uses: readonly Use[]) {
  const left = [...LEFT_IN_RUN_PATH];
  const take = (use: Use, fits: (text: string) => boolean) => {
    const at = left.findIndex(([file, text]) => file === use.file && fits(text));
    if (at !== -1) left.splice(at, 1);
    return at !== -1;
  };
  const inexact = uses.filter((use) => !take(use, (text) => use.text.trim() === text));
  const unlisted = inexact.filter((use) => !take(use, (text) => use.text.includes(text)));
  return { unlisted, stale: left };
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
    expect(unexplained(RUN_PATH.flatMap(databaseUses)).unlisted).toEqual([]);
  });

  it('lists nothing as left that is no longer there', () => {
    expect(unexplained(RUN_PATH.flatMap(databaseUses)).stale).toEqual([]);
  });

  it('builds the PostgreSQL run store only at its composition roots', () => {
    const builders = sourceFiles(SRC)
      .map((path) => relative(SRC, path))
      .filter((file) => !file.startsWith('run-store/'))
      .filter((file) => /from '[^']*pg-run-store\.ts'/.test(readFileSync(join(SRC, file), 'utf8')));
    expect(builders.sort()).toEqual([...PG_STORE_BUILDERS].sort());
  });
});
