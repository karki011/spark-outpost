import { describe, expect, it } from 'vitest';
import { memoryLine, memorySize } from './memory-line.ts';

const MB = 1024 * 1024;
const server = {
  server: 410 * MB,
  database: 90 * MB,
  agents: { count: 5, bytes: 1331 * MB },
};

describe('memorySize', () => {
  it('uses whole megabytes below a gigabyte and one decimal above', () => {
    expect(memorySize(620 * MB)).toBe('620 MB');
    expect(memorySize(1023.6 * MB)).toBe('1024 MB');
    expect(memorySize(1536 * MB)).toBe('1.5 GB');
  });
});

describe('memoryLine', () => {
  it('adds up the app, the server, the database and the agents', () => {
    expect(memoryLine({ app: 620 * MB, server })).toBe(
      'Spark is using about 2.4 GB: the app 620 MB, the server 410 MB, the database 90 MB and 5 agent processes 1.3 GB.',
    );
  });

  it('leaves the app out where there is no desktop app', () => {
    expect(memoryLine({ app: null, server })).toBe(
      'Spark is using about 1.8 GB: the server 410 MB, the database 90 MB and 5 agent processes 1.3 GB.',
    );
  });

  it('says so when no agent process is running', () => {
    const idle = { ...server, agents: { count: 0, bytes: 0 } };
    expect(memoryLine({ app: null, server: idle })).toBe(
      'Spark is using about 500 MB: the server 410 MB, the database 90 MB and no agent processes.',
    );
  });

  it('names one agent process in the singular', () => {
    const one = { ...server, agents: { count: 1, bytes: 300 * MB } };
    expect(memoryLine({ app: null, server: one })).toContain('and 1 agent process 300 MB.');
  });

  it('leaves the database out when it runs on another computer', () => {
    expect(memoryLine({ app: null, server: { ...server, database: 0 } })).toBe(
      'Spark is using about 1.7 GB: the server 410 MB and 5 agent processes 1.3 GB.',
    );
  });

  it('shows the app alone when the server cannot measure itself', () => {
    expect(memoryLine({ app: 620 * MB, server: null })).toBe(
      'Spark is using about 620 MB: the app 620 MB.',
    );
  });

  it('is empty when nothing could be measured', () => {
    expect(memoryLine({ app: null, server: null })).toBeNull();
  });
});
