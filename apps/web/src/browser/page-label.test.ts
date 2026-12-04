import { describe, expect, it } from 'vitest';
import { addressLabel, isAddressTitle, pageAddress, pageLabel } from './page-label.ts';

const PULL = 'https://github.com/acme/app/pull/12?tab=files#diff';

describe('pageLabel', () => {
  it('keeps a real title', () => {
    expect(pageLabel('  Fix the build · acme/app  ', PULL)).toBe('Fix the build · acme/app');
  });

  it('reads an empty title from the address, without scheme, query or www', () => {
    expect(pageLabel('', PULL)).toBe('github.com/acme/app/pull/12');
    expect(pageLabel('', 'https://www.example.com/')).toBe('example.com');
    expect(pageLabel('', 'http://localhost:5173/docs/a%20b/')).toBe('localhost:5173/docs/a b');
  });

  it('treats a title that is only the address as no title', () => {
    expect(isAddressTitle(PULL, PULL)).toBe(true);
    expect(isAddressTitle('github.com/acme/app/pull/12', PULL)).toBe(true);
    expect(isAddressTitle('localhost:5173/docs', 'http://localhost:5173/docs/')).toBe(true);
    expect(isAddressTitle('https://other.example.com/x', PULL)).toBe(true);
    expect(pageLabel('github.com/acme/app/pull/12?tab=files#diff', PULL)).toBe(
      'github.com/acme/app/pull/12',
    );
  });

  it('keeps a title that only mentions the host', () => {
    expect(isAddressTitle('GitHub', PULL)).toBe(false);
    expect(isAddressTitle('example.com: the home page', 'https://example.com/')).toBe(false);
  });

  it('shows the address beside a real title, or when the label dropped a query', () => {
    expect(pageAddress('Fix the build', PULL)).toBe(PULL);
    expect(pageAddress('', PULL)).toBe(PULL);
    expect(pageAddress('', 'https://example.com/docs')).toBeNull();
  });

  it('leaves an address it cannot parse alone', () => {
    expect(addressLabel('not an address')).toBe('not an address');
    expect(addressLabel('http://localhost:5173/a%')).toBe('localhost:5173/a%');
  });
});
