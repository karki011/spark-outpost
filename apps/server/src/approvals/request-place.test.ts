import { describe, expect, it } from 'vitest';
import { homeRelative } from './request-place.ts';
import { outsideWriteReason } from './rails.ts';

describe('homeRelative', () => {
  it('shows the home folder itself as ~', () => {
    expect(homeRelative('/Users/sam', '/Users/sam')).toBe('~');
    expect(outsideWriteReason(['/Users/sam'], '/Users/sam')).toBe(
      'This changes ~, which is outside the camp folders',
    );
  });

  it('shows a path under home from ~ and leaves other paths whole', () => {
    expect(homeRelative('/Users/sam/notes.txt', '/Users/sam')).toBe('~/notes.txt');
    expect(homeRelative('/etc/hosts', '/Users/sam')).toBe('/etc/hosts');
    expect(homeRelative('/Users/samantha', '/Users/sam')).toBe('/Users/samantha');
  });
});
