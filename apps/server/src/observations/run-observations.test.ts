import { describe, expect, it } from 'vitest';
import type { Db } from '../persistence/db.ts';
import { sparkToolRead } from '../persistence/observations.ts';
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

  it('leaves a Spark tool read out of what the egress checks see', async () => {
    const observations = createRunObservations({
      db: failingDb,
      runId: 'run',
      lost: createLostRecords(),
    });
    observations.record(sparkToolRead('spark_settings'));
    observations.record({ source: 'web_page', label: 'web page (example.com)' });
    expect(await observations.labels()).toEqual(['web page (example.com)']);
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
    const lost = createLostRecords({ retryGapMs: 0 });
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
  it('keeps reporting a loss after an overflowing backlog is saved', async () => {
    const lost = createLostRecords({ retryGapMs: 0 });
    let down = true;
    const write = () => (down ? Promise.reject(new Error('down')) : Promise.resolve());
    for (let count = 0; count < 1001; count += 1) lost.add(write);
    await lost.retry();
    down = false;
    await lost.retry();
    expect(lost.any()).toBe(true);
  });

  it('stops a pass at the first failure and waits before the next one', async () => {
    let clock = 0;
    let tries = 0;
    let down = true;
    const lost = createLostRecords({ retryGapMs: 5000, now: () => clock });
    const write = () => {
      tries += 1;
      return down ? Promise.reject(new Error('down')) : Promise.resolve();
    };
    for (let count = 0; count < 200; count += 1) {
      await lost.retry();
      lost.add(write);
    }
    expect(tries).toBe(1);

    clock = 4999;
    await lost.retry();
    expect(tries).toBe(1);

    clock = 5000;
    await Promise.all([lost.retry(), lost.retry(), lost.retry()]);
    expect(tries).toBe(2);

    down = false;
    clock = 10_000;
    await lost.retry();
    expect(tries).toBe(202);
    expect(lost.any()).toBe(false);
  });

  it('saves the records behind one that keeps failing', async () => {
    const lost = createLostRecords({ retryGapMs: 0 });
    const saved: string[] = [];
    lost.add(() => Promise.reject(new Error('never')));
    lost.add(async () => void saved.push('good'));
    await lost.retry();
    await lost.retry();
    expect(saved).toEqual(['good']);
    expect(lost.any()).toBe(true);
  });
});
