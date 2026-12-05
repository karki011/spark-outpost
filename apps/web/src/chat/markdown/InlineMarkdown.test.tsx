// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { InlineMarkdown } from './InlineMarkdown.tsx';

afterEach(cleanup);

function rendered(text: string): HTMLElement {
  const { container } = render(<InlineMarkdown text={text} />);
  return container.querySelector('.md-inline')!;
}

describe('InlineMarkdown', () => {
  it('renders inline code, bold and italic', () => {
    const line = rendered('Run `pnpm db:up` **first**, then *wait*');
    expect(line.querySelector('code')?.textContent).toBe('pnpm db:up');
    expect(line.querySelector('strong')?.textContent).toBe('first');
    expect(line.querySelector('em')?.textContent).toBe('wait');
    expect(line.querySelector('p')).toBeNull();
  });

  it('shows a heading and a list item as plain text', () => {
    const heading = rendered('# Title');
    expect(heading.textContent).toBe('Title');
    expect(heading.children).toHaveLength(0);
    const item = rendered('- item');
    expect(item.textContent?.trim()).toBe('item');
    expect(item.querySelector('ul, ol, li')).toBeNull();
  });

  it('keeps block quotes, tables, images and code blocks out', () => {
    for (const text of [
      '> quoted',
      '| a | b |\n| - | - |\n| 1 | 2 |',
      '![alt](https://example.com/a.png)',
      '```\ncode block\n```',
      '    indented code',
    ]) {
      expect(rendered(text).querySelector('blockquote, table, img, pre, code'), text).toBeNull();
    }
  });

  it('shows raw HTML as text and creates no element from it', () => {
    const line = rendered('<img src=x onerror=alert(1)> and <b>bold</b>');
    expect(line.children).toHaveLength(0);
    expect(line.textContent).toBe('<img src=x onerror=alert(1)> and <b>bold</b>');
  });

  it('renders links through the chat link component', () => {
    const link = rendered('See [the docs](https://example.com/docs)').querySelector('a')!;
    expect(link.getAttribute('href')).toBe('https://example.com/docs');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    const unsafe = rendered('[run](javascript:alert(1))');
    expect(unsafe.querySelector('a')).toBeNull();
    expect(unsafe.querySelector('.md-link-off')?.textContent).toBe('run');
  });
});
