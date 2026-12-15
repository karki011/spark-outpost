import { describe, expect, it } from 'vitest';
import { notesHtml } from './notes-html.ts';

describe('meeting notes as a shared page', () => {
  it('turns headings, lists and emphasis into HTML', () => {
    const markdown = [
      '## Decisions',
      '- Launch on **Friday**',
      '- Keep `beta` flag',
      '',
      '## Next steps',
      '1. Sam drafts the post',
      '2. Ana checks *pricing*',
      '',
      'Owner: Sam',
      'Due: Monday',
    ].join('\n');
    expect(notesHtml(markdown)).toBe(
      [
        '<h3>Decisions</h3>',
        '<ul><li>Launch on <strong>Friday</strong></li><li>Keep <code>beta</code> flag</li></ul>',
        '<h3>Next steps</h3>',
        '<ol><li>Sam drafts the post</li><li>Ana checks <em>pricing</em></li></ol>',
        '<p>Owner: Sam<br>Due: Monday</p>',
      ].join(''),
    );
  });

  it('escapes every bit of HTML in the notes', () => {
    const html = notesHtml(
      '# <script>x()</script>\n- **<img src=x onerror=y>**\n[a](javascript:z)',
    );
    expect(html).not.toMatch(/<script|<img|href=/);
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<strong>&lt;img src=x onerror=y&gt;</strong>');
  });
});
