import { describe, expect, it } from 'vitest';
import { parseProcessList, serverMemory } from './process-memory.ts';

const KB = 1024;

const LIST = `
    1     0   100 /sbin/launchd
   10     1  2000 /Applications/Spark Outpost.app/Contents/MacOS/Spark Outpost
   20    10  3000 node
   21    10  4000 node
   30    21  5000 node
   31    30  6000 claude
   32    21  7000 codex
   33    21   500 /app/node_modules/@esbuild/darwin-arm64/bin/esbuild
   40    10  8000 /opt/pg/bin/postgres
   41    40   900 postgres
   42    40   800 postgres
   43    40   700 postgres
   60     1  6500 /opt/other/bin/postgres
   61    60   600 postgres
   50     1  9999 /usr/bin/other
`;

const spark = { api: 20, workers: [21], database: [41, 42, 43] };

describe('parseProcessList', () => {
  it('reads the pid, parent, resident size and a command with spaces', () => {
    expect(parseProcessList(LIST)[1]).toEqual({
      pid: 10,
      parent: 1,
      bytes: 2000 * KB,
      command: '/Applications/Spark Outpost.app/Contents/MacOS/Spark Outpost',
    });
  });

  it('skips lines that are not process rows', () => {
    expect(parseProcessList('PID PPID RSS COMM\n\nnot a row\n')).toEqual([]);
  });
});

describe('serverMemory', () => {
  const rows = parseProcessList(LIST);

  it('counts the API, the worker, its build helper and the host that started both as the server', () => {
    expect(serverMemory(rows, spark).server).toBe((3000 + 4000 + 500 + 2000) * KB);
  });

  it('counts each other process the worker started, with what it started, as an agent', () => {
    expect(serverMemory(rows, spark).agents).toEqual({
      count: 2,
      bytes: (5000 + 6000 + 7000) * KB,
    });
  });

  it('counts the largest database process, since its processes share their memory', () => {
    expect(serverMemory(rows, spark).database).toBe(8000 * KB);
  });

  it('leaves the parent out when it did not also start the worker', () => {
    const apart = rows.map((row) => (row.pid === 21 ? { ...row, parent: 1 } : row));
    expect(serverMemory(apart, spark).server).toBe((3000 + 4000 + 500) * KB);
  });

  it('reports no database unless every process it names runs under one local postgres', () => {
    const database = (pids: number[]) => serverMemory(rows, { ...spark, database: pids }).database;
    expect(database([])).toBe(0);
    expect(database([41, 42])).toBe(0);
    expect(database([41, 42, 777])).toBe(0);
    expect(database([41, 42, 61])).toBe(0);
    expect(database([30, 32, 33])).toBe(0);
  });

  it('reports no agents when no worker is running', () => {
    const memory = serverMemory(rows, { ...spark, workers: [] });
    expect(memory.agents).toEqual({ count: 0, bytes: 0 });
    expect(memory.server).toBe(3000 * KB);
  });

  it('survives a process list in which two processes name each other as parent', () => {
    const loop = parseProcessList('5 6 10 a\n6 5 10 b\n7 5 10 worker\n');
    expect(serverMemory(loop, { api: 1, workers: [7], database: [] }).agents.count).toBe(0);
  });
});
