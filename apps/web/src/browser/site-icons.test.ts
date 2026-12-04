import { describe, expect, it } from 'vitest';
import { iconBatches } from './site-icons.ts';

describe('iconBatches', () => {
  it('asks for at most 200 sites at a time, which is what the Mac app accepts', () => {
    const origins = Array.from({ length: 450 }, (_, site) => `https://s${site}.example`);
    const batches = iconBatches(origins);
    expect(batches.map((batch) => batch.length)).toEqual([200, 200, 50]);
    expect(batches.flat()).toEqual(origins);
  });

  it('leaves out an origin too long to ask for', () => {
    const long = `https://${'a'.repeat(300)}.example`;
    expect(iconBatches(['https://a.example', long])).toEqual([['https://a.example']]);
    expect(iconBatches([])).toEqual([]);
  });
});
