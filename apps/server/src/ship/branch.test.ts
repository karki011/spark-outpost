import { describe, expect, it } from 'vitest';
import { isShipBranch, safeToPush, shipBranchName, taskSlug } from './branch.ts';

const TASK = '00000000-0000-4000-8000-00001a2b3c4d';

describe('ship branch names', () => {
  it('slugs the task title under the channel prefix with a short task id', () => {
    expect(shipBranchName('spark', 'Fix the login divider!', TASK)).toBe(
      'spark/fix-the-login-divider-1a2b3c4d',
    );
    expect(shipBranchName('spark-dev', 'Fix the login divider!', TASK)).toBe(
      'spark-dev/fix-the-login-divider-1a2b3c4d',
    );
  });

  it('gives tasks started in the same minute their own branch', () => {
    const [first, second] = [
      '019b4d5c-1a00-7a11-8000-3f2e91c07d55',
      '019b4d5c-2b00-7b22-9000-a84c06e2f913',
    ].map((id) => shipBranchName('spark', 'Tidy', id));
    expect(first).toBe('spark/tidy-91c07d55');
    expect(second).toBe('spark/tidy-06e2f913');
  });

  it('drops accents, symbols and cuts long titles at a word', () => {
    expect(taskSlug('Résumé export: ünicode & “quotes”')).toBe('resume-export-unicode-quotes');
    const long = taskSlug('Add a settings page that lets people pick a theme and a font size');
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long).toBe('add-a-settings-page-that-lets-people');
    expect(taskSlug('!!!')).toBe('task');
  });

  it('only accepts its own prefixed branches for pushing', () => {
    const branch = shipBranchName('spark', 'Tidy', TASK);
    expect(isShipBranch(branch, 'spark')).toBe(true);
    expect(isShipBranch('main', 'spark')).toBe(false);
    expect(isShipBranch('spark-dev/x-1', 'spark')).toBe(false);
    expect(isShipBranch('spark/01a0e739/bolt', 'spark')).toBe(false);
    expect(safeToPush(branch, 'spark', ['main', null])).toBe(true);
    expect(safeToPush(branch, 'spark', [branch])).toBe(false);
  });
});
