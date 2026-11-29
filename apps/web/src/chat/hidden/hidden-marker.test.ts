import { describe, expect, it } from 'vitest';
import { hiddenReason, markerParts, markerPieces } from './hidden-marker.ts';

describe('markerParts', () => {
  it('returns the text whole when nothing is hidden', () => {
    expect(markerParts('curl -i http://127.0.0.1:18000')).toEqual([
      { text: 'curl -i http://127.0.0.1:18000', kind: null },
    ]);
    expect(markerParts('[redacted:] and [redacted:Not A Kind]')).toEqual([
      { text: '[redacted:] and [redacted:Not A Kind]', kind: null },
    ]);
  });

  it('splits around each marker and keeps its exact text', () => {
    expect(markerParts('[redacted:env] then -H [redacted:secret_value]')).toEqual([
      { text: '[redacted:env]', kind: 'env' },
      { text: ' then -H ', kind: null },
      { text: '[redacted:secret_value]', kind: 'secret_value' },
    ]);
  });
});

describe('markerPieces', () => {
  it('keeps segments as they are when the line has no marker', () => {
    const segments = [
      { text: 'curl ', color: 'a' },
      { text: '-i', color: 'b' },
    ];
    expect(markerPieces(segments)).toEqual([
      { segment: segments[0], text: 'curl ', kind: null },
      { segment: segments[1], text: '-i', kind: null },
    ]);
  });

  it('finds a marker that syntax colouring split across segments', () => {
    const segments = [
      { text: 'curl -H [', color: 'a' },
      { text: 'redacted', color: 'b' },
      { text: ':secret_value', color: 'c' },
      { text: '] -v [redacted:env]', color: 'd' },
    ];
    const pieces = markerPieces(segments);
    expect(pieces.map(({ text, kind }) => [text, kind])).toEqual([
      ['curl -H ', null],
      ['[redacted:secret_value]', 'secret_value'],
      [' -v ', null],
      ['[redacted:env]', 'env'],
    ]);
    expect(pieces.map((piece) => piece.segment.color)).toEqual(['a', 'a', 'd', 'd']);
    expect(pieces.map((piece) => piece.text).join('')).toBe(
      segments.map((segment) => segment.text).join(''),
    );
  });
});

describe('hiddenReason', () => {
  it('has a sentence for each kind and a fallback for one it does not know', () => {
    expect(hiddenReason('secret_value')).toBe(
      "Spark hid a value from one of this project's secret files, such as .env. It is never saved or shown.",
    );
    expect(hiddenReason('env')).toContain('whose name looks like a key or password');
    expect(hiddenReason('brand_new_kind')).toBe(
      'Spark hid text that looks like a secret. It is never saved or shown.',
    );
    for (const inherited of ['__proto__', 'constructor', 'toString']) {
      expect(hiddenReason(inherited)).toBe(hiddenReason('brand_new_kind'));
    }
  });
});
