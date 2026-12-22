import { expect, it } from 'vitest';
import type { CommandResult } from '../../setup/command.ts';
import { signingTeam } from './code-sign.ts';

const answer = (change: Partial<CommandResult>) => async () => ({
  code: 0,
  stdout: '',
  stderr: '',
  ...change,
});

it('reads the team that signed the program', async () => {
  const stderr = 'Executable=/agents/demo\nIdentifier=demo\nTeamIdentifier=ABCDE12345\nSealed=1\n';
  expect(await signingTeam(answer({ stderr }), '/agents/demo')).toBe('ABCDE12345');
});

it.each([
  ['an unsigned program', answer({ code: 1, stderr: 'code object is not signed at all' })],
  ['a signature without a team', answer({ stderr: 'TeamIdentifier=not set\n' })],
  ['a codesign that can’t run', () => Promise.reject(new Error('spawn failed'))],
])('has no team for %s', async (_name, run) => {
  expect(await signingTeam(run, '/agents/demo')).toBeNull();
});
