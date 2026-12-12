import { describe, expect, it } from 'vitest';
import { WORKFLOW_NAME_MAX } from '@spark-outpost/contracts';
import {
  DUTY_PROBLEM,
  blankCheckForm,
  checkBaseline,
  checkDraft,
  checkName,
  checkProblems,
  checkWorkflowId,
  hasProblem,
} from './spark-check.ts';

const SPARK = { id: '11111111-1111-4111-8111-111111111111', name: 'Scout' };
const TODAY = new Date(2026, 11, 11, 10, 0);
const PROJECT = '22222222-2222-4222-8222-222222222222';

const filled = () => {
  const baseline = checkBaseline(TODAY);
  const form = blankCheckForm(baseline);
  return {
    baseline,
    form: {
      ...form,
      duty: '  Tell me about stale reviews.  ',
      schedule: { ...form.schedule, every: '30', unit: 'minutes' as const },
    },
  };
};

describe('checkName', () => {
  it('names the check after the Spark', () => {
    expect(checkName('Scout', [])).toBe('Scout check');
  });

  it('adds a number when the name is taken, ignoring case and spaces', () => {
    const saved = [
      { id: 'scout-check', name: 'scout  CHECK' },
      { id: 'other', name: 'Scout check 2' },
    ];
    expect(checkName(' Scout ', saved)).toBe('Scout check 3');
  });

  it('shortens a long Spark name so the number still fits', () => {
    const long = 'A'.repeat(WORKFLOW_NAME_MAX);
    const first = checkName(long, []);
    const second = checkName(long, [{ id: 'x', name: first }]);
    expect(first.length).toBeLessThanOrEqual(WORKFLOW_NAME_MAX);
    expect(second.length).toBeLessThanOrEqual(WORKFLOW_NAME_MAX);
    expect(second.endsWith(' check 2')).toBe(true);
  });

  it('picks an unused id for the name', () => {
    expect(checkWorkflowId('Scout check', [{ id: 'scout-check', name: 'Old' }])).toBe(
      'scout-check-2',
    );
  });
});

describe('checkDraft', () => {
  it('makes one step for the Spark, quiet when clean and skipping missed checks', () => {
    const { baseline, form } = filled();
    const draft = checkDraft(SPARK, { ...form, projectId: PROJECT }, 'Scout check', baseline);
    expect(draft.name).toBe('Scout check');
    expect(draft.steps).toEqual([
      {
        id: 'scout',
        sparkId: SPARK.id,
        prompt: 'Tell me about stale reviews.',
        dependsOn: [],
        join: 'all',
        onFailure: 'stop',
      },
    ]);
    expect(draft.schedule).toMatchObject({
      enabled: true,
      every: '30',
      unit: 'minutes',
      missed: 'skip',
      message: '',
      projectId: PROJECT,
    });
    expect(draft.triggers).toMatchObject({
      quietWhenClean: true,
      projectId: PROJECT,
      turnChanged: false,
      beforePublish: false,
      commit: false,
      pullRequest: false,
      chatStarted: false,
      edits: false,
    });
  });

  it('chooses no interval for the user', () => {
    const form = blankCheckForm(checkBaseline(TODAY));
    expect(form.schedule.every).toBe('');
    expect(form.schedule.missed).toBe('skip');
  });
});

describe('checkProblems', () => {
  it('asks for the duty and the interval', () => {
    const baseline = checkBaseline(TODAY);
    const problems = checkProblems(
      checkDraft(SPARK, blankCheckForm(baseline), 'Scout check', baseline),
    );
    expect(problems.duty).toBe(DUTY_PROBLEM);
    expect(problems.every).toContain('Every takes a whole number');
    expect(hasProblem(problems)).toBe(true);
  });

  it('refuses hours that end before they start', () => {
    const { baseline, form } = filled();
    const backwards = {
      ...form,
      schedule: { ...form.schedule, unit: 'hours' as const, from: '18:00', to: '09:00' },
    };
    const problems = checkProblems(checkDraft(SPARK, backwards, 'Scout check', baseline));
    expect(problems.hours).toBe('The end of the hours must be after the start.');
  });

  it('passes a filled form', () => {
    const { baseline, form } = filled();
    expect(hasProblem(checkProblems(checkDraft(SPARK, form, 'Scout check', baseline)))).toBe(false);
  });
});
