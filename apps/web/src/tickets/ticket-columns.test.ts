import { describe, expect, it } from 'vitest';
import { dueCell, nextStatus, placeOf } from './ticket-columns.ts';

const NOW = new Date(2026, 11, 2, 15, 30).getTime();

describe('dueCell', () => {
  it('names yesterday, today and tomorrow and marks only past dates overdue', () => {
    expect(dueCell('2026-12-01', NOW)).toMatchObject({ text: 'Yesterday', overdue: true });
    expect(dueCell('2026-12-02', NOW)).toMatchObject({ text: 'Today', overdue: false });
    expect(dueCell('2026-12-03', NOW)).toMatchObject({ text: 'Tomorrow', overdue: false });
    expect(dueCell('2026-11-20', NOW)?.title).toMatch(/^Overdue, due /);
  });

  it('shows the year only outside this year and ignores missing or odd dates', () => {
    expect(dueCell('2026-12-09', NOW)?.text).not.toMatch(/2026/);
    expect(dueCell('2027-01-15', NOW)?.text).toMatch(/2027/);
    expect(dueCell('2026-12-09T00:00:00.000Z', NOW)?.overdue).toBe(false);
    expect(dueCell(null, NOW)).toBeNull();
    expect(dueCell('soon', NOW)).toBeNull();
  });
});

describe('nextStatus', () => {
  it('steps through the workflow and stops at done', () => {
    expect(nextStatus('todo')).toEqual({ status: 'in_progress', label: 'In progress' });
    expect(nextStatus('in_progress')?.status).toBe('in_review');
    expect(nextStatus('in_review')?.status).toBe('done');
    expect(nextStatus('done')).toBeNull();
  });
});

describe('placeOf', () => {
  it('names ServiceNow tables and passes other projects through', () => {
    expect(placeOf({ source: 'servicenow', project: 'incident' })).toBe('Incident');
    expect(placeOf({ source: 'jira', project: 'CP' })).toBe('CP');
    expect(placeOf({ source: 'linear', project: null })).toBeNull();
  });
});
