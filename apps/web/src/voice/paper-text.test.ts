import { expect, it } from 'vitest';
import { cleanPaperText } from './paper-text.ts';

it('offers local edits for repo names, PRs and tooling without changing quoted code or URLs', () => {
  expect(
    cleanPaperText('Um, check git hub PR 45 for Web App. \n`git hub` https://github.com/repo', [
      'web-app',
    ]),
  ).toBe('check GitHub PR #45 for web-app. \n`git hub` https://github.com/repo');
});

it('leaves ambiguous projects, negation, and unfamiliar numbers alone', () => {
  expect(cleanPaperText('Do not ship the new app in PR forty.', ['new-app', 'new_app'])).toBe(
    'Do not ship the new app in PR forty.',
  );
});

it('preserves code fences and unfinished inline code', () => {
  expect(cleanPaperText('git hub ``git hub `x` `` c i', [])).toBe('GitHub ``git hub `x` `` CI');
  const draft = 'Check git hub\n```sh\necho `git hub`\n```';
  expect(cleanPaperText(draft, [])).toBe(draft);
  expect(cleanPaperText('git hub `git hub', [])).toBe('GitHub `git hub');
});
