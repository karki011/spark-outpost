import { expect, it } from 'vitest';
import { appMemoryBytes } from './app-memory.ts';

it('adds the working set of every app process, in bytes', () => {
  const metrics = [{ memory: { workingSetSize: 1000 } }, { memory: { workingSetSize: 2500 } }];
  expect(appMemoryBytes(metrics)).toBe(3500 * 1024);
});

it('is zero when the app reports no process', () => {
  expect(appMemoryBytes([])).toBe(0);
});
