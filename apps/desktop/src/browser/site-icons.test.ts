import { describe, expect, it, vi } from 'vitest';
import { siteIcons } from './site-icons.ts';
import { fetchSiteIcon, iconCandidates } from './tab-icon.ts';

const PNG = 'data:image/png;base64,AAAA';
const empty = () => ({ work: new Map<string, string>(), personal: new Map<string, string>() });

describe('the site icon store', () => {
  it('keeps each profile’s icons apart and answers only what it holds', () => {
    const icons = siteIcons(empty(), () => undefined);
    expect(icons.set('work', 'https://a.example', PNG)).toBe(true);
    expect(icons.get('work', ['https://a.example', 'https://b.example'])).toEqual({
      'https://a.example': PNG,
    });
    expect(icons.get('personal', ['https://a.example'])).toEqual({});
  });

  it('saves only when something changed, and takes images only', () => {
    const saved = vi.fn();
    const icons = siteIcons(empty(), saved);
    icons.set('work', 'https://a.example', PNG);
    expect(icons.set('work', 'https://a.example', PNG)).toBe(false);
    expect(icons.set('work', 'https://a.example', 'data:text/html;base64,AAAA')).toBe(false);
    expect(icons.set('work', 'https://a.example', 'https://a.example/favicon.ico')).toBe(false);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('clears one profile', () => {
    const icons = siteIcons(empty(), () => undefined);
    icons.set('work', 'https://a.example', PNG);
    icons.set('personal', 'https://a.example', PNG);
    icons.clear('personal');
    expect(icons.get('personal', ['https://a.example'])).toEqual({});
    expect(icons.get('work', ['https://a.example'])).toEqual({ 'https://a.example': PNG });
  });

  it('drops the sites it heard of longest ago past 400', () => {
    const icons = siteIcons(empty(), () => undefined);
    for (let site = 0; site <= 400; site += 1) icons.set('work', `https://s${site}.example`, PNG);
    expect(icons.get('work', ['https://s0.example', 'https://s400.example'])).toEqual({
      'https://s400.example': PNG,
    });
  });
});

describe('fetching a site icon', () => {
  const answer = (body: string, type: string | null, status = 200) =>
    new Response(Buffer.from(body), { status, headers: type ? { 'content-type': type } : {} });

  it('asks only web addresses, never one of Spark’s ports or one with a login', () => {
    const urls = [
      'javascript:alert(1)',
      'file:///etc/hosts',
      'https://u:p@a.example/i.png',
      'http://127.0.0.1:32682/favicon.ico',
      'https://a.example/favicon.ico',
      'http://localhost:5173/favicon.svg',
    ];
    expect(iconCandidates(urls, new Set([32682]))).toEqual([
      'https://a.example/favicon.ico',
      'http://localhost:5173/favicon.svg',
    ]);
  });

  it('returns the first image as a data address with its type', async () => {
    const fetchIcon = vi
      .fn()
      .mockResolvedValueOnce(answer('<html>', 'text/html'))
      .mockResolvedValueOnce(answer('icon', 'image/png; charset=binary'));
    expect(await fetchSiteIcon(fetchIcon, ['https://a.example/a', 'https://a.example/b'])).toBe(
      `data:image/png;base64,${Buffer.from('icon').toString('base64')}`,
    );
  });

  it('gives nothing for a failed answer, a page that is not an image or one too large', async () => {
    const big = 'x'.repeat(200_001);
    for (const response of [
      answer('', 'image/png'),
      answer('icon', 'image/png', 404),
      answer('icon', 'application/octet-stream'),
      answer(big, 'image/png'),
    ]) {
      expect(await fetchSiteIcon(async () => response, ['https://a.example/i'])).toBeNull();
    }
    const failing = vi.fn().mockRejectedValue(new Error('offline'));
    expect(await fetchSiteIcon(failing, ['https://a.example/i'])).toBeNull();
  });

  it('reads an untyped .ico as an icon', async () => {
    const icon = await fetchSiteIcon(
      async () => answer('ico', null),
      ['https://a.example/favicon.ico'],
    );
    expect(icon).toMatch(/^data:image\/x-icon;base64,/);
  });
});
