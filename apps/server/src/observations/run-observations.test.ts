import { describe, expect, it } from 'vitest';
import type { Db } from '../persistence/db.ts';
import { createLostRecords, createRunObservations } from './run-observations.ts';

const failingDb = {
  query: () => Promise.reject(new Error('database down')),
} as unknown as Db;

describe('reading a turn’s observations', () => {
  it('reports an incomplete history when the saved reads cannot be read', async () => {
    const observations = createRunObservations({
      db: failingDb,
      runId: 'run',
      lost: createLostRecords(),
    });
    observations.record({ source: 'web_page', label: 'web page (example.com)' });
    expect(await observations.labels()).toEqual(['web page (example.com)']);
    expect(await observations.completeLabels()).toBeNull();
  });

  it('keeps a read that could not be saved against later turns until it is saved', async () => {
    let down = true;
    const saved: unknown[][] = [];
    const db = {
      query: (_sql: string, values: unknown[]) => {
        if (down) return Promise.reject(new Error('database down'));
        saved.push(values);
        return Promise.resolve({ rows: [] });
      },
    } as unknown as Db;
    const lost = createLostRecords();
    const first = createRunObservations({ db, runId: 'run-1', lost });
    expect(first.recordsLost()).toBe(false);
    first.record({ source: 'web_page', label: 'web page (example.com)' });
    await first.settled();
    expect(first.recordsLost()).toBe(true);

    const second = createRunObservations({ db, runId: 'run-2', lost });
    await second.settled();
    expect(second.recordsLost()).toBe(true);

    down = false;
    await second.settled();
    expect(second.recordsLost()).toBe(false);
    expect(saved.map((values) => values.slice(1))).toEqual([
      ['run-1', 'web_page', 'web page (example.com)'],
    ]);
  });
});

describe('records that could not be saved', () => {
  it('stops reporting a loss once an overflowing backlog has been saved', async () => {
    const lost = createLostRecords();
    let down = true;
    const write = () => (down ? Promise.reject(new Error('down')) : Promise.resolve());
    for (let count = 0; count < 1001; count += 1) lost.add(write);
    await lost.retry();
    expect(lost.any()).toBe(true);
    down = false;
    await lost.retry();
    expect(lost.any()).toBe(false);
  });
});
