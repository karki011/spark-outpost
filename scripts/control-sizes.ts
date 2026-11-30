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

function blockPadding(value: string): boolean {
  const [top = '0', , bottom = top] = value
    .replace(/!important/, '')
    .trim()
    .split(/\s+/);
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
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char !== '{' && char !== '}') continue;
    const segment = source.slice(start, index);
    if (char === '{') {
      const lastBreak = segment.lastIndexOf(';');
      stack.push(
        segment
          .slice(lastBreak + 1)
          .trim()
          .replace(/\s+/g, ' '),
      );
    } else {
      const selector = stack.pop() ?? '';
      const inAtRule = stack.some((entry) => entry.startsWith('@'));
      if (!selector.startsWith('@') && !inAtRule && sizesControl(selector)) {
        let offset = start;
        for (const part of segment.split(';')) {
          const colon = part.indexOf(':');
          if (colon > 0) {
            const property = part.slice(0, colon).trim().toLowerCase();
            if (
              SIZE_PROPERTIES.has(property) ||
              (property === 'padding' && blockPadding(part.slice(colon + 1)))
            ) {
              const lead = part.length - part.trimStart().length;
              const line = source.slice(0, offset + lead).split('\n').length;
              found.push({ line, selector, property });
            }
          }
          offset += part.length + 1;
        }
      }
    }
    start = index + 1;
  }
  return found;
}
