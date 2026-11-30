export const CONTROL_SIZE_FILES = [
  'apps/web/src/ui/buttons.css',
  'apps/web/src/ui/controls.css',
  'apps/web/src/ui/mac-targets.css',
  'apps/web/src/ui/touch.css',
];

const CONTROLS = ['.btn', '.seg', '.field-button', '.inp'];
const SIZE_PROPERTIES = new Set([
  'height',
  'min-height',
  'max-height',
  'line-height',
  'padding-top',
  'padding-bottom',
  'padding-block',
  'padding-block-start',
  'padding-block-end',
]);
const COMMENT = /\/\*[\s\S]*?\*\//g;

interface ControlSizeOverride {
  line: number;
  selector: string;
  property: string;
}

function blankOut(match: string): string {
  return match.replace(/[^\n]/g, ' ');
}

function splitValues(value: string): string[] {
  const values: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of value) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (/\s/.test(char) && depth === 0) {
      if (current) values.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  if (current) values.push(current);
  return values;
}

function blockPadding(value: string): boolean {
  const [top = '0', , bottom = top] = splitValues(value.replace(/!important/, '').trim());
  return [top, bottom].some((side) => !/^0(px)?$/.test(side));
}

function subject(selector: string): string {
  const parts = selector.trim().split(/\s*[\s>+~]\s*/);
  return parts.at(-1) ?? '';
}

function hasClass(compound: string, name: string): boolean {
  return new RegExp(`${name.replace('.', '\\.')}(?![\\w-])`).test(compound);
}

function sizesControl(selector: string): boolean {
  return selector.split(',').some((part) => {
    const target = subject(part);
    if (target.includes('::') || target.startsWith('textarea')) return false;
    const compound = target.replace(/:[\w-]+(\([^)]*\))?/g, '');
    const segButton = compound.startsWith('button') && /\.seg(?![\w-])/.test(part);
    return segButton || CONTROLS.some((name) => hasClass(compound, name));
  });
}

export function findControlSizeOverrides(text: string): ControlSizeOverride[] {
  const source = text.replace(COMMENT, blankOut);
  const found: ControlSizeOverride[] = [];
  const stack: string[] = [];
  let start = 0;
  const check = (segment: string, offset: number) => {
    const selector = stack.at(-1) ?? '';
    const inAtRule = stack.slice(0, -1).some((entry) => entry.startsWith('@'));
    if (selector.startsWith('@') || inAtRule || !sizesControl(selector)) return;
    for (const part of segment.split(';')) {
      const colon = part.indexOf(':');
      const property = colon > 0 ? part.slice(0, colon).trim().toLowerCase() : '';
      if (
        SIZE_PROPERTIES.has(property) ||
        (property === 'padding' && blockPadding(part.slice(colon + 1)))
      ) {
        const lead = part.length - part.trimStart().length;
        const line = source.slice(0, offset + lead).split('\n').length;
        found.push({ line, selector, property });
      }
      offset += part.length + 1;
    }
  };
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char !== '{' && char !== '}') continue;
    const segment = source.slice(start, index);
    if (char === '{') {
      const lastBreak = segment.lastIndexOf(';');
      if (lastBreak >= 0) check(segment.slice(0, lastBreak + 1), start);
      stack.push(
        segment
          .slice(lastBreak + 1)
          .trim()
          .replace(/\s+/g, ' '),
      );
    } else {
      check(segment, start);
      stack.pop();
    }
    start = index + 1;
  }
  return found;
}
