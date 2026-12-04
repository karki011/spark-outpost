import { describe, expect, it } from 'vitest';
import { restAddress, searchRow } from './address-model.ts';

describe('searchRow', () => {
  it('offers a search for text that is not an address, and says where it goes', () => {
    const row = searchRow('duckduckgo', '  spark outpost  ');
    expect(row?.title).toBe('Search DuckDuckGo for “spark outpost”');
    expect(row?.detail).toBe('Sends what you typed to DuckDuckGo');
    expect(row?.url).toContain('spark%20outpost');
  });

  it('offers nothing for an address, empty text or outside the Mac app', () => {
    expect(searchRow('duckduckgo', 'example.com/docs')).toBeNull();
    expect(searchRow('duckduckgo', 'localhost:5173')).toBeNull();
    expect(searchRow('duckduckgo', '   ')).toBeNull();
    expect(searchRow('duckduckgo', null)).toBeNull();
    expect(searchRow(null, 'spark outpost')).toBeNull();
  });
});

describe('restAddress', () => {
  it('drops https and a bare trailing slash while the field is not in use', () => {
    expect(restAddress('https://example.com/')).toBe('example.com');
    expect(restAddress('https://github.com/acme/app/pull/1?x=1')).toBe(
      'github.com/acme/app/pull/1?x=1',
    );
    expect(restAddress('https://example.com/docs/')).toBe('example.com/docs/');
  });

  it('keeps http, local files and an empty address as they are', () => {
    expect(restAddress('http://localhost:5173/')).toBe('http://localhost:5173/');
    expect(restAddress('http://example.com/')).toBe('http://example.com/');
    expect(restAddress('file:///Users/me/a.html')).toBe('file:///Users/me/a.html');
    expect(restAddress('')).toBe('');
  });
});
