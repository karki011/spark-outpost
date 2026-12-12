import { describe, expect, it } from 'vitest';
import { crewEditQuestion, type CrewEditAction } from '@spark-outpost/contracts';
import { modeCapProblems, newModes } from './workflow-modes.ts';

const SPARK = '0f0e0d0c-1a2b-4c3d-8e9f-001122334455';

function file(agentMode: string | null): string {
  return JSON.stringify({
    id: 'nightly',
    name: 'Nightly',
    steps: [
      {
        id: 'look',
        sparkId: SPARK,
        ...(agentMode ? { agent: { provider: 'claude', agentMode } } : {}),
      },
    ],
  });
}

describe('modes a workflow change adds', () => {
  it('lists only modes the file did not name before', () => {
    expect(newModes(file(null), file('bypassPermissions'))).toEqual([
      { provider: 'claude', mode: 'bypassPermissions' },
    ]);
    expect(newModes(file('default'), file('default'))).toEqual([]);
    expect(newModes(null, file('acceptEdits'))).toHaveLength(1);
  });

  it('refuses a mode above the proposing agent’s own', () => {
    const bypass = [{ provider: 'claude', mode: 'bypassPermissions' }];
    expect(modeCapProblems(bypass, 'auto')).toHaveLength(1);
    expect(modeCapProblems(bypass, 'full_access')).toEqual([]);
    expect(modeCapProblems([{ provider: 'claude', mode: 'default' }], 'asks')).toEqual([]);
  });
});

describe('the card for a raised mode', () => {
  it('names the new mode on its first line', () => {
    const action: CrewEditAction = {
      action: 'crew_edit',
      target: 'workflow',
      id: 'nightly',
      name: 'Nightly',
      files: [{ path: 'nightly.json', change: 'changed', before: '', after: '', baseHash: 'a' }],
      similar: [],
      agent: 'Claude',
      modeName: 'Auto',
      raisesModes: ['Bypass permissions'],
    };
    expect(crewEditQuestion(action)).toBe(
      'Let the Nightly workflow run steps in Bypass permissions?',
    );
  });
});
