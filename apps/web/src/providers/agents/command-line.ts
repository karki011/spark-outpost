export function parseArgs(text: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let started = false;
  let escaped = false;
  for (const char of text) {
    if (escaped) {
      current += char;
      escaped = false;
    } else if (quote === '"' && char === '\\') {
      escaped = true;
    } else if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) args.push(current);
      current = '';
      started = false;
    } else {
      current += char;
      started = true;
    }
  }
  if (started) args.push(current);
  return args;
}

function quoted(arg: string): string {
  if (!arg.includes("'")) return `'${arg}'`;
  return `"${arg.replace(/["\\]/g, (char) => `\\${char}`)}"`;
}

export function formatArgs(args: readonly string[]): string {
  return args.map((arg) => (arg !== '' && !/[\s"'\\]/.test(arg) ? arg : quoted(arg))).join(' ');
}
