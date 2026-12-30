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
const PLAIN_WRAPPERS = new Set(['sudo', 'env', 'command', 'nohup', 'time', 'nice']);
const SCRIPT_HOLDERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const SCRIPT_FLAG = /^-[a-z]*c[a-z]*$/;
const COMMAND_BREAKS = ';&|';
const COMMAND_END = /;|&&|\|\|/;
const CONTINUES = /[\\|&]\s*$/;
const SUBSTITUTES = /[`(]/;
const CLOSES_SUBSTITUTION = /^\s*\)/;

function substitutionTexts(line: string): string[] | null {
  const starts = [0];
  const quotes: (string | null)[] = [null];
  const texts: string[] = [];
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    const depth = starts.length - 1;
    const quote = quotes[depth];
    if (char === '\\' && quote !== "'") index += 1;
    else if (quote === "'") quotes[depth] = char === "'" ? null : quote;
    else if (char === '$' && line[index + 1] === '(') {
      texts.push(line.slice(starts[depth], index));
      starts.push(index + 2);
      quotes.push(null);
      index += 1;
    } else if (char === '`') return null;
    else if (quote === '"') quotes[depth] = char === '"' ? null : quote;
    else if (char === '"' || char === "'") quotes[depth] = char;
    else if (char === '(') return null;
    else if (char === ')') {
      if (depth === 0) return null;
      starts.pop();
      quotes.pop();
      texts.pop();
    }
  }
  return [...texts, line.slice(starts.at(-1))];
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

function takesData(text: string): boolean {
  const name = programBase(lastProgram(text)?.[0] ?? '').replace(/^python[\d.]*$/, 'python');
  return HERE_DATA_PROGRAMS.has(name);
}

function holdsScript(text: string): boolean {
  const program = lastProgram(text) ?? [];
  return (
    SCRIPT_HOLDERS.has(programBase(program[0] ?? '')) &&
    program.some((token) => SCRIPT_FLAG.test(token))
  );
}

function givenAsData(text: string): boolean {
  const [inner, ...outer] = commandLevels(text).filter((level) => level.trim() !== '');
  return inner !== undefined && takesData(inner) && outer.every(holdsScript);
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

function lineBefore(command: string, offset: number): string {
  return command.slice(command.lastIndexOf('\n', offset - 1) + 1, offset);
}

function lineAfter(command: string, offset: number): string {
  const end = command.indexOf('\n', offset);
  return command.slice(offset, end < 0 ? command.length : end);
}

function documentIsData(command: string, match: RegExpMatchArray): boolean {
  const closing = match[0].endsWith('\n') ? lineAfter(command, match.index! + match[0].length) : '';
  return isData(lineBefore(command, match.index!), match[3]!, closing);
}

function stringIsData(command: string, match: RegExpMatchArray): boolean {
  const after = lineAfter(command, match.index! + match[0].length);
  return isData(lineBefore(command, match.index!), after, null);
}

export function withoutHereData(command: string): string {
  const kept = new Set(
    [...command.matchAll(HEREDOC)]
      .filter((match) => !documentIsData(command, match))
      .map((match) => match.index),
  );
  return command
    .replace(HEREDOC, (match: string, ...groups: unknown[]) =>
      kept.has(groups.at(-2) as number) ? match : ` ${String(groups[2])}\n`,
    )
    .replace(HERESTRING, ' ');
}

export function hereScripts(command: string): string[] {
  const documents = [...command.matchAll(HEREDOC)]
    .filter((match) => !documentIsData(command, match))
    .map((match) => match[4]!);
  const strings = [...command.matchAll(HERESTRING)]
    .filter((match) => !stringIsData(command, match))
    .map(hereStringText);
  return [...documents, ...strings].flatMap((script) => [script, ...hereScripts(script)]);
}
