import { describe, expect, it } from 'vitest';
import { checkSource } from './source-rules.ts';

const FILE = 'apps/web/src/feature/feature.css';

function lines(css: string): number[] {
  return checkSource(FILE, css).map((violation) => violation.line);
}

describe('shared control sizes', () => {
  it('flags height, block padding and line-height on shared controls', () => {
    const css = [
      '.x .btn {',
      '  min-height: 28px;',
      '  padding: 4px 11px;',
      '}',
      '.x .seg button {',
      '  line-height: 1.2;',
      '}',
      '.x .field-button,',
      '.x .inp {',
      '  padding-top: 5px;',
      '}',
    ].join('\n');
    expect(lines(css)).toEqual([2, 3, 6, 10]);
  });

  it('allows inline padding, colours, type and descendants', () => {
    const css = [
      '.x .btn {',
      '  padding: 0 12px;',
      '  font-size: 12px;',
      '  color: red;',
      '}',
      '.x .btn svg {',
      '  height: 14px;',
      '}',
      '.x textarea.inp {',
      '  min-height: 64px;',
      '}',
      '.x .btn::before {',
      '  height: 44px;',
      '}',
    ].join('\n');
    expect(lines(css)).toEqual([]);
  });

  it('allows sizes inside media queries and in the shared control files', () => {
    const touch = '@media (pointer: coarse) {\n  .x .btn {\n    min-height: 44px;\n  }\n}\n';
    expect(lines(touch)).toEqual([]);
    expect(checkSource('apps/web/src/ui/buttons.css', '.btn {\n  height: 32px;\n}\n')).toEqual([]);
  });

  it('keeps function arguments together in padding', () => {
    expect(lines('.x .btn {\n  padding: 0 var(--space-3, 12px);\n}\n')).toEqual([]);
    expect(lines('.x .btn {\n  padding: var(--space-1, 4px) 0;\n}\n')).toEqual([2]);
  });

  it('checks declarations before a nested rule', () => {
    const css = '.x .btn {\n  height: 30px;\n  &:hover {\n    color: red;\n  }\n}\n';
    expect(lines(css)).toEqual([2]);
  });

  it('names the property and the guide in the message', () => {
    const [violation] = checkSource(FILE, '.x .btn {\n  height: 30px;\n}\n');
    expect(violation?.message).toContain('height on a shared control (.x .btn)');
    expect(violation?.message).toContain('docs/design/BUTTONS.md');
  });
});
