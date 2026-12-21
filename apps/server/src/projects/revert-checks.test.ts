import { describe, expect, it } from 'vitest';
import { fileFate, sameContent } from './revert-checks.ts';

const same = (left: string | null, right: string | null) => left === right;

describe('what a whole-run revert does with one file', () => {
  it('restores a file still exactly as the run left it', () => {
    expect(fileFate({ current: 'end', original: 'start', ended: 'end' }, same)).toBe('restore');
  });

  it('skips a file changed after the run', () => {
    expect(fileFate({ current: 'later', original: 'start', ended: 'end' }, same)).toBe('skip');
  });

  it('skips a file the run changed and something deleted after it', () => {
    expect(fileFate({ current: null, original: 'start', ended: 'end' }, same)).toBe('skip');
  });

  it('leaves a file the run added and something deleted after it', () => {
    expect(fileFate({ current: null, original: null, ended: 'end' }, same)).toBe('already');
  });

  it('leaves a file already back to how it was before the run', () => {
    expect(fileFate({ current: 'start', original: 'start', ended: 'end' }, same)).toBe('already');
  });

  it('restores when the run’s end is unknown', () => {
    expect(fileFate({ current: 'later', original: 'start', ended: undefined }, same)).toBe(
      'restore',
    );
  });
});

describe('comparing file contents', () => {
  it('treats two missing files as the same and a missing file as different from any', () => {
    expect(sameContent(null, null)).toBe(true);
    expect(sameContent(null, Buffer.from(''))).toBe(false);
    expect(sameContent(Buffer.from('a'), Buffer.from('a'))).toBe(true);
  });
});
