import { programBase, splitSimpleCommands, unwrapCommand } from './commands.ts';
import { HEREDOC, HERESTRING, hereStringText } from './inline-code.ts';

export const HERE_DATA_PROGRAMS: ReadonlySet<string> = new Set([
  'cat',
  'tee',
  'grep',
  'rg',
  'sed',
  'awk',
  'head',
  'tail',
  'wc',
  'sort',
  'uniq',
  'cut',
  'nl',
  'tr',
  'jq',
  'node',
  'python',
  'ruby',
  'perl',
  'git',
  'gh',
  'echo',
  'printf',
]);
const PLAIN_WRAPPERS = new Set(['sudo', 'env', 'command', 'builtin', 'nohup', 'time', 'nice']);
const SCRIPT_HOLDERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const SCRIPT_FLAG = /^-[a-z]*c[a-z]*$/;
const CODE_PROGRAMS = new Set(['node', 'python', 'ruby', 'perl', 'awk', 'sed']);
const COMMAND_BREAKS = ';&|\n';
const COMMAND_END = /;|&&|\|\|/;
const CONTINUES = /[\\|&]\s*$/;
const SUBSTITUTES = /[`(]/;
const CLOSES_SUBSTITUTION = /^\s*\)/;
const WORD_EDGE = /^[\s;]?$/;

interface Enclosing {
  group: boolean;
  start: number;
  quote: string | null;
}

function opensGroup(text: string, index: number): boolean {
  const char = text[index];
  if (char === '(') return true;
  return (
    char === '{' && WORD_EDGE.test(text[index - 1] ?? '') && /^\s?$/.test(text[index + 1] ?? '')
  );
}

function closesGroup(text: string, index: number): boolean {
  const char = text[index];
  return char === ')' || (char === '}' && WORD_EDGE.test(text[index - 1] ?? ''));
}

function substitutionTexts(text: string): string[] | null {
  const open: Enclosing[] = [{ group: false, start: 0, quote: null }];
  let backticks = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    const top = open.at(-1)!;
    if (char === '\\' && top.quote !== "'") index += 1;
    else if (top.quote === "'") top.quote = char === "'" ? null : top.quote;
    else if (char === '$' && text[index + 1] === '(') {
      open.push({ group: false, start: index + 2, quote: null });
      index += 1;
    } else if (char === '`') backticks = !backticks;
    else if (top.quote === '"') top.quote = char === '"' ? null : top.quote;
    else if (char === '"' || char === "'") top.quote = char;
    else if (opensGroup(text, index)) open.push({ group: true, start: index + 1, quote: null });
    else if (closesGroup(text, index)) {
      if (open.length === 1) return null;
      open.pop();
    }
  }
  if (backticks || open.some((enclosing) => enclosing.group)) return null;
  return open.map((enclosing, index) => {
    const next = open[index + 1];
    return text.slice(enclosing.start, next ? next.start - 2 : text.length);
  });
}

function commandLevels(text: string): string[] {
  let start = 0;
  let quote: string | null = null;
  let opened = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === '\\' && quote !== "'") index += 1;
    else if (quote !== null) quote = char === quote ? null : quote;
    else if (char === "'" || char === '"') {
      quote = char;
      opened = index + 1;
    } else if (COMMAND_BREAKS.includes(char)) start = index + 1;
  }
  if (quote === null) return [text.slice(start)];
  return [...commandLevels(text.slice(opened)), text.slice(start, opened - 1)];
}

function lastProgram(text: string): string[] | null {
  const tokens = splitSimpleCommands(text).at(-1) ?? [];
  const { program, wrappers, splitsString } = unwrapCommand(tokens);
  if (splitsString || wrappers.some((wrapper) => !PLAIN_WRAPPERS.has(wrapper))) return null;
  return program;
}

function programName(text: string): string {
  return programBase(lastProgram(text)?.[0] ?? '').replace(/^python[\d.]*$/, 'python');
}

function takesData(text: string): boolean {
  return HERE_DATA_PROGRAMS.has(programName(text));
}

function holdsScript(text: string): boolean {
  const program = lastProgram(text) ?? [];
  return (
    SCRIPT_HOLDERS.has(programBase(program[0] ?? '')) &&
    program.some((token) => SCRIPT_FLAG.test(token))
  );
}

function quotesText(text: string): boolean {
  const name = programName(text);
  return HERE_DATA_PROGRAMS.has(name) && !CODE_PROGRAMS.has(name);
}

function givenAsData(text: string): boolean {
  const levels = commandLevels(text);
  for (let index = levels.length - 1; index > 0; index -= 1) {
    const level = levels[index]!;
    if (level.trim() === '' || holdsScript(level)) continue;
    return quotesText(level);
  }
  return takesData(levels[0]!);
}

function flowsToData(after: string): boolean {
  if (CONTINUES.test(after) || SUBSTITUTES.test(after.replace(CLOSES_SUBSTITUTION, ''))) {
    return false;
  }
  const stages = after.split(COMMAND_END)[0]!.split('|').slice(1);
  return stages.every((stage) => takesData(stage.replace(/^&/, '')));
}

function isData(before: string, after: string, closing: string | null): boolean {
  const texts = substitutionTexts(before);
  if (!texts || !texts.every(givenAsData) || !flowsToData(after)) return false;
  if (texts.length === 1 || closing === null) return true;
  return CLOSES_SUBSTITUTION.test(closing) && flowsToData(closing);
}

function textBefore(command: string, offset: number): string {
  return command.slice(0, offset).replace(HEREDOC, (_match, _quote, _word, rest: string) => {
    return ` ${rest}\n`;
  });
}

function lineAfter(command: string, offset: number): string {
  const end = command.indexOf('\n', offset);
  return command.slice(offset, end < 0 ? command.length : end);
}

function documentIsData(command: string, match: RegExpMatchArray): boolean {
  const closing = match[0].endsWith('\n') ? lineAfter(command, match.index! + match[0].length) : '';
  return isData(textBefore(command, match.index!), match[3]!, closing);
}

function stringIsData(command: string, match: RegExpMatchArray): boolean {
  const after = lineAfter(command, match.index! + match[0].length);
  return isData(textBefore(command, match.index!), after, null);
}

function withoutDataDocuments(command: string): string {
  const kept = new Set(
    [...command.matchAll(HEREDOC)]
      .filter((match) => !documentIsData(command, match))
      .map((match) => match.index),
  );
  return command.replace(HEREDOC, (match: string, ...groups: unknown[]) =>
    kept.has(groups.at(-2) as number) ? match : ` ${String(groups[2])}\n`,
  );
}

function dataStrings(command: string): Set<number> {
  return new Set(
    [...command.matchAll(HERESTRING)]
      .filter((match) => stringIsData(command, match))
      .map((match) => match.index),
  );
}

export function withoutHereData(command: string): string {
  const read = withoutDataDocuments(command);
  const data = dataStrings(read);
  return read.replace(HERESTRING, (match: string, ...groups: unknown[]) =>
    data.has(groups.at(-3) as number) ? ' ' : match,
  );
}

export interface FedScript {
  script: string;
  before: string;
}

export interface HereScripts {
  rest: string;
  scripts: FedScript[];
}

interface SharedText {
  plain: number;
  rest: number;
  length: number;
}

interface Apart {
  rest: string;
  plain: string;
  shared: SharedText[];
  scripts: FedScript[];
}

function share(apart: Apart, text: string): void {
  apart.shared.push({ plain: apart.plain.length, rest: apart.rest.length, length: text.length });
  apart.rest += text;
  apart.plain += text;
}

function documentsApart(command: string): Apart {
  const apart: Apart = { rest: '', plain: '', shared: [], scripts: [] };
  let last = 0;
  for (const match of command.matchAll(HEREDOC)) {
    share(apart, command.slice(last, match.index));
    const document = match[0];
    const tail = `${match[3]!}\n`;
    const operator = document.slice(0, document.indexOf('\n') + 1 - tail.length);
    const data = documentIsData(command, match);
    if (!data) apart.scripts.push({ script: match[4]!, before: apart.rest });
    apart.rest += operator;
    apart.plain += ' ';
    share(apart, tail);
    if (data) apart.rest += document.slice(operator.length + tail.length);
    last = match.index + document.length;
  }
  share(apart, command.slice(last));
  return apart;
}

function restOffset(apart: Apart, plain: number): number {
  const within = apart.shared.findLast((text) => text.plain <= plain);
  return within ? within.rest + Math.min(plain - within.plain, within.length) : 0;
}

export function hereScriptsApart(command: string): HereScripts {
  const apart = documentsApart(command);
  const data = dataStrings(apart.plain);
  const strings = [...apart.plain.matchAll(HERESTRING)]
    .filter((match) => !data.has(match.index))
    .map((match) => ({
      script: hereStringText(match),
      before: apart.rest.slice(0, restOffset(apart, match.index)),
    }));
  return { rest: apart.rest, scripts: [...apart.scripts, ...strings] };
}
