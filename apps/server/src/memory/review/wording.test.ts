import { describe, expect, it } from 'vitest';
import {
  environmentNoise,
  lineToReplace,
  oneTimeRequest,
  opposes,
  sameSubject,
} from './wording.ts';

describe('oneTimeRequest', () => {
  it('spots a request for this one task', () => {
    expect(oneTimeRequest('Just this once, write a long summary')).toBe(true);
    expect(oneTimeRequest('Use tabs for this PR')).toBe(true);
    expect(oneTimeRequest('Skip the changelog for now')).toBe(true);
    expect(oneTimeRequest('Only this time, answer in French')).toBe(true);
    expect(oneTimeRequest('Keep it brief right now')).toBe(true);
    expect(oneTimeRequest('Use the staging database for this session')).toBe(true);
    expect(oneTimeRequest('Answer in bullets in this chat')).toBe(true);
  });

  it('leaves a lasting preference alone', () => {
    expect(oneTimeRequest('Always keep pull request summaries short')).toBe(false);
    expect(oneTimeRequest('I prefer answers that start with the result')).toBe(false);
    expect(oneTimeRequest('From now on, use British spelling')).toBe(false);
  });

  it('lets a lasting cue win over one-task wording', () => {
    expect(oneTimeRequest('Squash commits going forward, even for this PR')).toBe(false);
    expect(oneTimeRequest('Remember that I review right now, every morning')).toBe(false);
    expect(oneTimeRequest('From now on, answer in bullets, not just for now')).toBe(false);
    expect(oneTimeRequest('Every time, run the linter, not only this time')).toBe(false);
    expect(oneTimeRequest('Remember to skip the changelog for this PR')).toBe(true);
    expect(oneTimeRequest('Always write long summaries for this PR')).toBe(true);
  });
});

describe('environmentNoise', () => {
  it('spots environment failures, errors and install workarounds', () => {
    expect(environmentNoise('The build failed to start, use port 3001')).toBe(true);
    expect(environmentNoise('git push gave permission denied')).toBe(true);
    expect(environmentNoise('pnpm: command not found, use npx')).toBe(true);
    expect(environmentNoise('Docker is not installed here')).toBe(true);
    expect(environmentNoise('The request timed out, retry it')).toBe(true);
    expect(environmentNoise('We got rate limited by GitHub')).toBe(true);
    expect(environmentNoise("The cache fix didn't work")).toBe(true);
    expect(environmentNoise('CI is flaky again')).toBe(true);
    expect(environmentNoise('ENOENT on the config file')).toBe(true);
    expect(environmentNoise('Install with --legacy-peer-deps')).toBe(true);
    expect(
      environmentNoise(
        'npm install failed here with an ERESOLVE peer dependency error, so use pnpm install instead of npm in this folder',
      ),
    ).toBe(true);
    expect(
      environmentNoise(
        'In this folder, use pnpm install instead of npm install, because npm fails with an ERESOLVE error',
      ),
    ).toBe(true);
    expect(environmentNoise('The deploy failed on CI with EPERM')).toBe(true);
  });

  it('leaves lasting instructions and preferences alone', () => {
    expect(environmentNoise('Run tests before committing')).toBe(false);
    expect(environmentNoise('I prefer short answers')).toBe(false);
    expect(environmentNoise('Never use sudo')).toBe(false);
    expect(environmentNoise('Prefer real fixes over workarounds')).toBe(false);
    expect(environmentNoise('Call me Sam')).toBe(false);
  });

  it('keeps standing instructions about what to do when something fails', () => {
    expect(environmentNoise("If something doesn't work, stop and ask me")).toBe(false);
    expect(environmentNoise('If a tool is not installed, ask before installing it')).toBe(false);
    expect(environmentNoise('When a command fails to run, show me the error')).toBe(false);
    expect(environmentNoise('Tell me when a test timed out')).toBe(false);
    expect(environmentNoise('Whenever CI is flaky again, rerun it once')).toBe(false);
    expect(environmentNoise('If npm fails with ERESOLVE, use pnpm instead')).toBe(false);
    expect(environmentNoise('Never use npm, it fails with ERESOLVE')).toBe(false);
    expect(environmentNoise('Please always run pnpm install, npm install failed to resolve')).toBe(
      false,
    );
  });

  it('keeps a standing instruction that comes after the failure', () => {
    expect(environmentNoise('Tests timed out? Tell me')).toBe(false);
    expect(environmentNoise('npm install failed to resolve peers; use pnpm from now on')).toBe(
      false,
    );
    expect(environmentNoise('The dev server is down today; always ask first')).toBe(false);
  });

  it('still drops a failure report that only mentions a cue word in passing', () => {
    expect(environmentNoise('permission denied when I pushed')).toBe(true);
    expect(environmentNoise('It failed to show the page')).toBe(true);
    expect(environmentNoise('Never mind, the build failed to start on CI')).toBe(true);
    expect(environmentNoise('Always the same: the tests timed out')).toBe(true);
    expect(environmentNoise('Always the time it timed out')).toBe(true);
    expect(environmentNoise('The build failed to always start')).toBe(true);
    expect(environmentNoise('The build failed to start, use port 3001 if needed')).toBe(true);
  });
});

describe('opposes', () => {
  it('finds the same subject asked for and refused', () => {
    expect(opposes('Always keep summaries short', 'Never keep summaries short.')).toBe(true);
    expect(opposes('Do not use emoji', 'Use emoji')).toBe(true);
    expect(opposes('Stop adding tests', 'Always add tests')).toBe(true);
  });

  it('does not pair two requests, two refusals or different subjects', () => {
    expect(opposes('Always keep summaries short', 'Keep summaries short')).toBe(false);
    expect(opposes('Never use emoji', "Don't use emoji")).toBe(false);
    expect(opposes('Never use emoji', 'Always keep summaries short')).toBe(false);
    expect(opposes('Never', 'Always')).toBe(false);
  });
});

describe('sameSubject', () => {
  it('pairs lines about the same thing, said the same way or the opposite way', () => {
    expect(sameSubject('Always keep summaries short', 'Keep summaries short')).toBe(true);
    expect(sameSubject('Please use emoji', 'Never use emoji')).toBe(true);
    expect(sameSubject('Add tests', 'Adding tests')).toBe(true);
  });

  it('does not pair different subjects or empty ones', () => {
    expect(sameSubject('Use emoji', 'Keep summaries short')).toBe(false);
    expect(sameSubject('Never', 'Always')).toBe(false);
  });
});

describe('lineToReplace', () => {
  const lines = [
    { id: 'a', text: 'Keep summaries short' },
    { id: 'b', text: 'Never use emoji' },
  ];

  it('picks the saved line that says the same thing or the opposite', () => {
    expect(lineToReplace('Always keep summaries short.', lines)?.id).toBe('a');
    expect(lineToReplace('Please use emoji', lines)?.id).toBe('b');
  });

  it('leaves a new subject and an exact repeat alone', () => {
    expect(lineToReplace('Answer in French', lines)).toBeNull();
    expect(lineToReplace('keep summaries short.', lines)).toBeNull();
  });

  it('picks a saved line that sets the same thing to another number', () => {
    const saved = [{ id: 'indent', text: 'Use 2-space indentation in TypeScript files.' }];
    const newer = 'From now on use 4-space indentation in all TypeScript files, not 2 spaces';
    expect(lineToReplace(newer, saved)?.id).toBe('indent');
    expect(
      lineToReplace('Wrap lines at 100 characters', [
        { id: 'w', text: 'Wrap lines at 80 characters' },
      ])?.id,
    ).toBe('w');
  });

  it('leaves lines that share words but set different things', () => {
    const saved = [
      { id: 'python', text: 'Use tabs in Python files' },
      { id: 'reviewers', text: 'Ask 2 reviewers on every pull request' },
    ];
    expect(lineToReplace('Use tabs in Go files', saved)).toBeNull();
    expect(lineToReplace('Use 2-space indentation in TypeScript files', saved)).toBeNull();
    expect(lineToReplace('Use tabs', saved)).toBeNull();
  });

  it('leaves a reworded line that keeps the same value', () => {
    const saved = [{ id: 'wrap', text: 'Wrap lines at 80 characters' }];
    expect(lineToReplace('At 80 characters, wrap lines', saved)).toBeNull();
    expect(lineToReplace('Wrap every line at 80 characters', saved)).toBeNull();
  });
});
