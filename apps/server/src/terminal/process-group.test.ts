import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { describe, expect, it } from 'vitest';
import {
  commandLabel,
  descendantsOf,
  isAlive,
  killProcessTree,
  processKillsSent,
  processTable,
  processTreeNow,
  runningCommand,
  signalGroup,
  withoutStaleParents,
  type ProcessRow,
} from './process-group.ts';

async function treeWithStrayJob(): Promise<{ root: number; job: number; stop: () => void }> {
  const child = spawn('/bin/sh', ['-c', 'set -m; sleep 300 & echo $!; wait'], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const [line] = (await once(child.stdout, 'data')) as [Buffer];
  const root = child.pid!;
  const job = Number(line.toString().trim());
  const stop = () => {
    for (const pid of [root, job]) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        continue;
      }
    }
  };
  return { root, job, stop };
}

const IDLE = 'setInterval(() => {}, 1000)';

async function treeWithGrandchild(): Promise<{ root: number; grandchild: number }> {
  const parent = `const c = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(IDLE)}], { stdio: 'ignore' }); console.log(c.pid); ${IDLE}`;
  const child = spawn(process.execPath, ['-e', parent], { stdio: ['ignore', 'pipe', 'ignore'] });
  const [line] = (await once(child.stdout, 'data')) as [Buffer];
  return { root: child.pid!, grandchild: Number(line.toString().trim()) };
}

async function gone(pid: number): Promise<boolean> {
  for (let tries = 0; tries < 100 && isAlive(pid); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return !isAlive(pid);
}

describe('ending a process and what it started', () => {
  it('ends the root and its grandchild on every platform', async () => {
    const tree = await treeWithGrandchild();
    try {
      expect(processTreeNow(tree.root)).toContain(tree.grandchild);
      await killProcessTree(tree.root, 50);
      expect(await gone(tree.grandchild)).toBe(true);
      expect(await gone(tree.root)).toBe(true);
    } finally {
      for (const pid of [tree.grandchild, tree.root]) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          continue;
        }
      }
    }
  });
});

describe.skipIf(process.platform === 'win32')('killing a process tree (POSIX job control)', () => {
  it('finds a job in its own process group and signals it with the root', async () => {
    const tree = await treeWithStrayJob();
    try {
      expect(processTreeNow(tree.root)).toContain(tree.job);
      await killProcessTree(tree.root, 50);
      expect(await gone(tree.job)).toBe(true);
      expect(await gone(tree.root)).toBe(true);
    } finally {
      tree.stop();
    }
  });

  it('reads the process table before signalling, and shutdown waits for that', async () => {
    const tree = await treeWithStrayJob();
    try {
      void killProcessTree(tree.root, 50);
      expect(isAlive(tree.root)).toBe(true);
      await processKillsSent();
      expect(await gone(tree.job)).toBe(true);
      expect(await gone(tree.root)).toBe(true);
    } finally {
      tree.stop();
    }
  });
});

function row(pid: number, ppid: number, args: string, foregroundGroup = 0): ProcessRow {
  return { pid, ppid, foregroundGroup, args };
}

describe('processTable', () => {
  it('lists this process with its parent', async () => {
    const row = (await processTable()).find((entry) => entry.pid === process.pid);
    expect(row?.ppid).toBe(process.ppid);
    expect(row?.args).toContain('node');
  }, 20_000);
});

describe.skipIf(process.platform === 'win32')('a process list over 1 MB', () => {
  const PADDING = Array.from({ length: 2 }, () => 'x'.repeat(60_000));

  function longCommands(count: number) {
    const children = Array.from({ length: count }, () =>
      spawn('/bin/sh', ['-c', 'echo up; read line', ...PADDING], {
        stdio: ['pipe', 'pipe', 'ignore'],
      }),
    );
    return {
      up: Promise.all(children.map((child) => once(child.stdout, 'data'))),
      pids: children.map((child) => child.pid!),
      stop: () => children.forEach((child) => child.kill('SIGKILL')),
    };
  }

  it('is read whole, at once and in the background', async () => {
    const long = longCommands(12);
    try {
      await long.up;
      const table = await processTable();
      const listed = table.reduce((total, entry) => total + entry.args.length, 0);
      expect(listed).toBeGreaterThan(1024 * 1024);
      expect(table.map((entry) => entry.pid)).toEqual(expect.arrayContaining(long.pids));
      expect(processTreeNow(process.pid)).toEqual(expect.arrayContaining(long.pids));
    } finally {
      long.stop();
    }
  }, 20_000);
});

describe('withoutStaleParents', () => {
  it('drops a parent link to a process that started after the child', () => {
    const rows = [
      { pid: 100, ppid: 1, foregroundGroup: 5_000, args: 'new root' },
      { pid: 200, ppid: 100, foregroundGroup: 1_000, args: 'old orphan' },
      { pid: 300, ppid: 100, foregroundGroup: 6_000, args: 'real child' },
    ];
    expect(descendantsOf(100, withoutStaleParents(rows))).toEqual([300]);
  });
});

describe('signalGroup', () => {
  it('reports a process that is already gone on Windows', () => {
    expect(signalGroup(2 ** 22 + 7, 'SIGTERM', 'win32')).toBe(false);
  });
});

describe('descendantsOf', () => {
  it('finds children and grandchildren but not unrelated processes', () => {
    const table = [row(10, 1, 'a'), row(11, 10, 'b'), row(12, 11, 'c'), row(13, 10, 'd')];
    expect(descendantsOf(10, [...table, row(20, 1, 'e')]).sort()).toEqual([11, 12, 13]);
  });
});

describe('runningCommand', () => {
  it('is null for a shell waiting at its prompt', () => {
    const table = [row(10, 1, '-zsh', 10), row(20, 1, 'sleep 100')];
    expect(runningCommand(10, table)).toBeNull();
  });

  it('names the foreground job rather than what it started', () => {
    const table = [
      row(10, 1, '-zsh', 31),
      row(30, 10, 'sleep 5'),
      row(31, 10, 'node /Users/me/.local/share/node24/bin/pnpm dev'),
      row(32, 31, 'node /repo/node_modules/.bin/vite'),
    ];
    expect(runningCommand(10, table)).toBe('pnpm dev');
  });

  it('is null while the shell only has a process mid-exec or a finished child', () => {
    const table = [
      row(10, 1, '-bash', 50),
      row(50, 10, '(bash)'),
      row(51, 10, '<defunct>'),
      row(52, 10, '[python3] <defunct>'),
    ];
    expect(runningCommand(10, table)).toBeNull();
  });

  it('falls back to a direct child when nothing is in the foreground', () => {
    const table = [row(10, 1, '-zsh', 10), row(40, 10, '/bin/sleep 100'), row(41, 40, 'x')];
    expect(runningCommand(10, table)).toBe('sleep 100');
  });

  it('looks past the Git Bash wrapper to the shell it starts on Windows', () => {
    const wrapper = row(10, 1, 'C:\\Program Files\\Git\\bin\\bash.exe --login -i');
    const shell = row(20, 10, '"C:\\Program Files\\Git\\bin\\..\\usr\\bin\\bash.exe" --login -i');
    expect(runningCommand(10, [wrapper, shell], 'win32')).toBeNull();
    const sleep = row(30, 20, 'C:\\Program Files\\Git\\usr\\bin\\sleep.exe 100');
    expect(runningCommand(10, [wrapper, shell, sleep], 'win32')).toBe('sleep 100');
    const stub = row(25, 20, '"C:\\Program Files\\Git\\usr\\bin\\bash.exe" --login -i');
    const forked = row(31, 25, 'C:\\Program Files\\Git\\usr\\bin\\sleep.exe 100');
    expect(runningCommand(10, [wrapper, shell, stub, forked], 'win32')).toBe('sleep 100');
  });
});

describe('commandLabel', () => {
  it('shows scripts by name instead of their interpreter', () => {
    expect(commandLabel('/usr/local/bin/python3.12 /opt/tools/serve.py --port 8000')).toBe(
      'serve --port 8000',
    );
    expect(commandLabel('node server.js')).toBe('node server.js');
    expect(commandLabel('/usr/bin/make watch')).toBe('make watch');
  });

  it('reads Windows program paths with spaces and quotes', () => {
    expect(commandLabel('C:\\Program Files\\nodejs\\node.exe server.js', 'win32')).toBe(
      'node server.js',
    );
    expect(commandLabel('"C:\\Program Files\\Git\\usr\\bin\\make.exe" watch', 'win32')).toBe(
      'make watch',
    );
    expect(commandLabel('/usr/bin/make watch', 'darwin')).toBe('make watch');
    expect(commandLabel('node C:\\work\\app\\server.js --port 3000', 'win32')).toBe(
      'server --port 3000',
    );
  });

  it('shortens very long command lines', () => {
    const label = commandLabel(`tail -f ${'x'.repeat(200)}`);
    expect(label).toHaveLength(60);
    expect(label.endsWith('…')).toBe(true);
  });
});
