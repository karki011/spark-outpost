import { describe, expect, it } from 'vitest';
import type { CrewSpark } from './spark-lookup.ts';
import {
  agentsLine,
  foldedStartsLine,
  mayDoChanged,
  mayDoLine,
  whenSummary,
  type WhenState,
} from './when-summary.ts';

const off: WhenState['triggers'] = {
  chatStarted: false,
  turnChanged: false,
  commit: false,
  pullRequest: false,
  beforePublish: false,
  edits: false,
  updateBase: false,
  quietWhenClean: false,
};

const state = (patch: Partial<WhenState['triggers']> = {}, schedule = false): WhenState => ({
  schedule: { enabled: schedule },
  triggers: { ...off, ...patch },
});

const spark = (id: string, patch: Partial<CrewSpark> = {}): CrewSpark => ({
  id,
  name: id,
  role: '',
  face: {} as CrewSpark['face'],
  provider: null,
  model: null,
  effort: null,
  agentMode: null,
  ...patch,
});

describe('whenSummary', () => {
  it('says a workflow with nothing on runs only by hand and reads', () => {
    expect(whenSummary(state())).toBe('Runs when you start it. Every step reads and reports.');
  });

  it('lists what starts it and says when steps may write', () => {
    expect(whenSummary(state({ pullRequest: true, edits: true }, true))).toBe(
      'Runs when you start it, and on a schedule and when a pull request opens or updates. Some steps may change files.',
    );
  });
});

describe('folded starts and what runs may do', () => {
  it('names the folded starts and how many are on', () => {
    expect(foldedStartsLine(['schedule', 'commit'], state())).toBe(
      'Schedule, new commit · all off',
    );
    expect(foldedStartsLine(['schedule', 'commit'], state({ commit: true }))).toBe(
      'Schedule, new commit · 1 on',
    );
  });

  it('previews read and report until a switch is on', () => {
    expect(mayDoLine(off)).toBe('Read and report');
    expect(mayDoChanged(off)).toBe(false);
    expect(mayDoLine({ ...off, updateBase: true })).toBe(
      'Steps may update the branch from its base',
    );
    expect(mayDoChanged({ ...off, quietWhenClean: true })).toBe(true);
  });
});

describe('agentsLine', () => {
  it('says every step uses the chat’s settings when no Spark has its own', () => {
    const sparks = new Map([['a', spark('a')]]);
    expect(agentsLine([{ sparkId: 'a' }, { sparkId: 'a' }], sparks)).toEqual({
      line: 'All 2 steps use the chat’s agent, model and mode',
      differs: false,
    });
  });

  it('names the Sparks with their own settings and a missing one', () => {
    const sparks = new Map([
      ['a', spark('a')],
      ['Codex', spark('Codex', { provider: 'codex' })],
    ]);
    expect(agentsLine([{ sparkId: 'a' }, { sparkId: 'Codex' }, { sparkId: 'x' }], sparks)).toEqual({
      line: 'Own settings: Codex and Missing Spark',
      differs: true,
    });
  });
});
