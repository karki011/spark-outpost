import { describe, expect, it } from 'vitest';
import { createRedactionFilter } from './redact-stream.ts';
import { redactText } from './redact.ts';

const VALUE = 's3cr3t-Value-4242';
const DOTTED = 'files.are.K9x2mQ7wZp4r';

function released(text: string, values: readonly string[] = []) {
  const filter = createRedactionFilter(values);
  const before = filter.push(text);
  return { filter, before, word: filter.releaseWord() };
}

function aroundTools(chunks: readonly string[], values: readonly string[]) {
  const filter = createRedactionFilter(values);
  const shown = chunks.map((chunk) => filter.push(chunk) + filter.releaseWord());
  return shown.join('') + filter.finish();
}

function piecesOf(secret: string, size: number): string[] {
  return Array.from({ length: secret.length - size + 1 }, (_, at) => secret.slice(at, at + size));
}

interface Case {
  name: string;
  reply: string;
  secret: string;
  values?: string[];
}

const LABELLED: Case[] = [
  { name: 'an env line', reply: 'Set:\nAPI_TOKEN=Zx81kQ0pLm2n\nok', secret: 'Zx81kQ0pLm2n' },
  {
    name: 'an env line with spaces',
    reply: 'MY_KEY = Zx81kQ0p Lm2nB7vC\nok',
    secret: 'Zx81kQ0p Lm2nB7vC',
  },
  {
    name: 'a bearer header',
    reply: 'Send Authorization: Bearer Zx81kQ0pLm2nB7 please',
    secret: 'Zx81kQ0pLm2nB7',
  },
  {
    name: 'a basic header',
    reply: 'Send Basic dXNlcjpodW50ZXIy please',
    secret: 'dXNlcjpodW50ZXIy',
  },
  {
    name: 'an authorization token',
    reply: 'Use Authorization: token Zx81kQ0pLm2n now',
    secret: 'Zx81kQ0pLm2n',
  },
  {
    name: 'a url password',
    reply: 'Use postgres://spark:Zx81kQ0pLm2n@localhost/db here',
    secret: 'Zx81kQ0pLm2n',
  },
  {
    name: 'a json field',
    reply: 'Has {"apiKey":"Zx81 kQ0pLm2n."} ok',
    secret: 'Zx81 kQ0pLm2n.',
  },
  {
    name: 'a secret file value',
    reply: `It is ${VALUE}. Done`,
    secret: VALUE,
    values: [VALUE],
  },
  {
    name: 'a secret file value that starts like prose',
    reply: `See ${DOTTED} now`,
    secret: DOTTED,
    values: [DOTTED],
  },
];

const PREFIXED: Case[] = [
  { name: 'an api key', reply: 'It is sk-Zx81kQ0pLm2nB7vC4t.', secret: 'Zx81kQ0pLm2nB7vC4t' },
  {
    name: 'a live key',
    reply: 'It is sk_live_Zx81kQ0pLm2nB7vC4t.',
    secret: 'Zx81kQ0pLm2nB7vC4t',
  },
  {
    name: 'a GitHub token',
    reply: 'It is ghp_Zx81kQ0pLm2nB7vC4tY5 now',
    secret: 'Zx81kQ0pLm2nB7vC4tY5',
  },
  {
    name: 'a fine-grained GitHub token',
    reply: 'It is github_pat_Zx81kQ0pLm2nB7vC4tY5 now',
    secret: 'Zx81kQ0pLm2nB7vC4tY5',
  },
  {
    name: 'an encoded GitHub token',
    reply: 'Open https://h/x?t=ghp%5FZx81kQ0pLm2nB7vC4tY5 now',
    secret: 'Zx81kQ0pLm2nB7vC4tY5',
  },
  { name: 'a Slack token', reply: 'It is xoxb-Zx81kQ0pLm2n now', secret: 'Zx81kQ0pLm2n' },
  { name: 'a Slack app token', reply: 'It is xapp-Zx81kQ0pLm2n now', secret: 'Zx81kQ0pLm2n' },
  {
    name: 'a Google key',
    reply: 'It is AIzaZx81kQ0pLm2nB7vC4tY5Zx81kQ0pLm2nB7v now',
    secret: 'Zx81kQ0pLm2nB7vC4tY5Zx81kQ0pLm2nB7v',
  },
  { name: 'an AWS key', reply: 'It is AKIAZX81KQ0PLM2NB7VC now', secret: 'ZX81KQ0PLM2NB7VC' },
  {
    name: 'a jwt',
    reply: 'It is eyJhbGciOi.eyJzdWIiOi.Zx81kQ0pLm now',
    secret: 'hbGciOi.eyJzdWIiOi.Zx81kQ0pLm',
  },
  {
    name: 'a private key',
    reply:
      'Key:\n-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAu1SU1LfV\n-----END RSA PRIVATE KEY-----\nend',
    secret: 'MIIEowIBAAKCAQEAu1SU1LfV',
  },
];

const splits = (text: string) =>
  Array.from({ length: text.length - 1 }, (_, at) => [text.slice(0, at + 1), text.slice(at + 1)]);

const twoSplits = (text: string) =>
  splits(text).flatMap(([head, tail]) => splits(tail!).map((rest) => [head!, ...rest]));

describe('releasing the held word when a tool starts', () => {
  it.each([
    ['a sentence end', 'I will run the tests.', 'tests.'],
    ['a colon', 'Let me check the file:', 'file:'],
    ['a file in backticks', 'Reading `src/app.ts`.', '`src/app.ts`.'],
    ['a word with no full stop', 'Checking', 'Checking'],
    ['bold text', 'This is **done.**', '**done.**'],
  ])('shows %s at once', (_name, text, word) => {
    const { filter, before, word: shown } = released(text);
    expect(before + shown).toBe(text);
    expect(shown).toBe(word);
    expect(filter.pending()).toBe(0);
  });

  it('starts afresh after finishing, so later text is not read as part of the released word', () => {
    const { filter, word } = released('The key is token');
    expect(word).toBe('token');
    expect(filter.finish()).toBe('');
    expect(filter.pending()).toBe(0);
    expect(filter.push('s stay here ')).toBe('s stay here ');
    expect(filter.finish()).toBe('');
  });

  it('keeps back a token glued to the end of a known secret', () => {
    const token = `ghp_${'a1B2'.repeat(9)}`;
    const { filter, before, word } = released(`Use ${VALUE}${token.slice(0, 12)}`, [VALUE]);
    expect(before).toBe('Use ');
    expect(word).toBe('');
    const rest = filter.push(token.slice(12)) + filter.finish();
    expect(rest).not.toContain('ghp_');
    expect(rest).not.toContain(VALUE);
  });

  it('redacts a whole token that was cut inside its start', () => {
    const { filter, word } = released('sk');
    expect(word).toBe('');
    expect(filter.push(`-${'A'.repeat(20)}`) + filter.finish()).toBe('[redacted:api_key]');
  });

  it('says a released word once, whatever follows it', () => {
    const { filter } = released('It works.');
    expect(filter.releaseWord()).toBe('');
    expect(filter.push('\n\nNext one ')).toBe('\n\nNext one ');
    expect(filter.finish()).toBe('');

    const { filter: cut } = released('It wor');
    expect(cut.push('ks well')).toBe('ks ');
    expect(cut.releaseWord()).toBe('well');
    expect(cut.finish()).toBe('');
  });

  it.each([
    ['a token start', 'It is sk-', []],
    ['the first letters of a token start', 'It is sk', []],
    ['the first letter of a token start', 'It is (g', []],
    ['the first letter of a secret file value', `It is ${VALUE[0]}`, [VALUE]],
    ['most of a secret file value', `It is ${VALUE.slice(0, -1)}`, [VALUE]],
    ['an env value', 'API_TOKEN=abc', []],
    ['a bearer value', 'Authorization: Bearer abc', []],
    ['a url that may hold a password', 'See https://spark:abc', []],
    ['an open key block', '-----BEGIN RSA PRIVATE KEY-----\nMIIE', []],
    ['half of an emoji', 'Done \uD83D', []],
  ])('keeps holding %s', (_name, text, values) => {
    const { filter, word } = released(text, values);
    expect(word).toBe('');
    expect(filter.pending()).toBeGreaterThan(0);
  });

  it('hides a whole secret value that a full stop follows', () => {
    expect(released(`It is ${VALUE}.`, [VALUE]).word).toBe('[redacted:secret_value].');
  });

  it.each(LABELLED)('redacts $name exactly, split anywhere around tools', (entry) => {
    const values = entry.values ?? [];
    const expected = createRedactionFilter(values);
    const whole = expected.push(entry.reply) + expected.finish();
    expect(whole).not.toContain(entry.secret);
    for (const chunks of [...splits(entry.reply), ...twoSplits(entry.reply), [...entry.reply]]) {
      expect(aroundTools(chunks, values)).toBe(whole);
    }
  });

  it.each(PREFIXED)('never shows any part of $name, split anywhere around tools', (entry) => {
    expect(redactText(entry.reply)).not.toContain(entry.secret);
    const pieces = piecesOf(entry.secret, 3);
    for (const chunks of [...splits(entry.reply), ...twoSplits(entry.reply), [...entry.reply]]) {
      const shown = aroundTools(chunks, []);
      expect(shown).toContain('[redacted:');
      expect(pieces.filter((piece) => shown.includes(piece))).toEqual([]);
    }
  });
});
