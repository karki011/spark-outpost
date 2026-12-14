import { describe, expect, it } from 'vitest';
import { oneTimeRequest, opposes } from './wording.ts';

describe('oneTimeRequest', () => {
  it('spots a request for this one task', () => {
    expect(oneTimeRequest('Just this once, write a long summary')).toBe(true);
    expect(oneTimeRequest('Use tabs for this PR')).toBe(true);
    expect(oneTimeRequest('Skip the changelog for now')).toBe(true);
  });

  it('leaves a lasting preference alone', () => {
    expect(oneTimeRequest('Always keep pull request summaries short')).toBe(false);
    expect(oneTimeRequest('I prefer answers that start with the result')).toBe(false);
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
