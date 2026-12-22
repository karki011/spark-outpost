import { ENV_KEY, redacted, redactText, SECRET_TOKEN_START } from './redact.ts';

const ENV_LINE = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${ENV_KEY.source}[ \\t]*(?:=|$)`);
const SPANNING_SECRETS = [
  /"[^"\\\n]{1,80}"\s*:\s*(?:"(?:[^"\\]|\\.)*"?)?/g,
  /\bBearer\s+\S*/gi,
  /\bBasic\s+\S*/gi,
  /\bAuthorization:\s*(?:token\s+)?\S*/gi,
];
const VALUE_SIGNS = /[\s=%]|:\/\/|":|[\uD800-\uDBFF]$/;
const MID_LINE = '\u0001';
const KEY_BEGIN = '-----BEGIN ';
const KEY_END = '-----END ';

export interface RedactionFilter {
  push(delta: string): string;
  releaseWord(): string;
  finish(): string;
  pending(): number;
}

function openKeyBlock(text: string): number {
  const begin = text.lastIndexOf(KEY_BEGIN);
  if (begin === -1) return -1;
  const end = text.indexOf(KEY_END, begin);
  const closed = end !== -1 && text.includes('\n', end);
  return closed ? -1 : begin;
}

function safeEnd(text: string, atLineStart: boolean): number {
  const block = openKeyBlock(text);
  if (block !== -1) return text.lastIndexOf('\n', block) + 1;
  const lineStart = text.lastIndexOf('\n') + 1;
  const line = text.slice(lineStart);
  if ((lineStart > 0 || atLineStart) && ENV_LINE.test(line)) return lineStart;
  return lineStart + unfinishedFrom(line);
}

function unfinishedFrom(line: string): number {
  const spans = SPANNING_SECRETS.flatMap((rule) =>
    [...line.matchAll(rule)].map((match) => ({
      start: match.index,
      end: match.index + match[0].length,
    })),
  );
  let cut = line.search(/\S*$/);
  for (let moved = true; moved;) {
    const reaching = spans.filter((span) => span.start < cut && span.end >= cut);
    moved = reaching.length > 0;
    cut = Math.min(cut, ...reaching.map((span) => span.start));
  }
  return cut;
}

function withoutValues(text: string, values: readonly string[]): string {
  return values.reduce((result, value) => result.replaceAll(value, redacted('secret_value')), text);
}

export function redactSecrets(text: string, values: readonly string[]): string {
  return redactText(withoutValues(text, values));
}

function endsInsideValue(text: string, value: string): boolean {
  const longest = Math.min(text.length, value.length - 1);
  return Array.from({ length: longest }, (_, index) => value.slice(0, index + 1)).some((start) =>
    text.endsWith(start),
  );
}

function mayHoldSecret(text: string, values: readonly string[]): boolean {
  return (
    VALUE_SIGNS.test(text) ||
    SECRET_TOKEN_START.test(text) ||
    SECRET_TOKEN_START.test(withoutValues(text, values)) ||
    values.some((value) => endsInsideValue(text, value))
  );
}

function sharedLength(one: string, other: string): number {
  let length = 0;
  while (length < one.length && one[length] === other[length]) length += 1;
  return length;
}

export function createRedactionFilter(values: readonly string[]): RedactionFilter {
  let held = '';
  let early = { chars: 0, text: '' };
  let atLineStart = true;
  const redactedFrom = (text: string) =>
    atLineStart
      ? redactSecrets(text, values)
      : redactSecrets(`${MID_LINE}${text}`, values).slice(MID_LINE.length);
  const notYetShown = (clean: string) => clean.slice(sharedLength(clean, early.text));
  const release = (end: number) => {
    if (end <= early.chars) return '';
    const out = held.slice(0, end);
    const shown = notYetShown(redactedFrom(out));
    held = held.slice(end);
    early = { chars: 0, text: '' };
    atLineStart = out.endsWith('\n');
    return shown;
  };
  return {
    push(delta) {
      held += delta;
      return release(safeEnd(held, atLineStart));
    },
    releaseWord() {
      if (mayHoldSecret(held, values)) return '';
      const clean = redactedFrom(held);
      const shown = notYetShown(clean);
      early = { chars: held.length, text: clean };
      return shown;
    },
    finish() {
      const shown = release(held.length);
      if (held !== '') atLineStart = held.endsWith('\n');
      held = '';
      early = { chars: 0, text: '' };
      return shown;
    },
    pending: () => held.length - early.chars,
  };
}
