import { heredocBodySpans } from './inline-code.ts';
import { mktempPath } from './mktemp-path.ts';
import { shellStatements, type ShellStatement, type VariableUse } from './shell-statements.ts';

interface Known {
  value: string;
  from: number;
  made: boolean;
}

interface Substitution {
  inner: string;
  close: number;
}

const ASSIGNMENT = /^([A-Za-z_]\w*)(\+?)=(.*)$/s;
const NAME = /^[A-Za-z_]\w*$/;
const SAFE_VALUE = /^[\w@%+=:,./-]+$/;
const VALUE_USE = /\$(?:([A-Za-z_]\w*)(?![\w[:(])|\{([A-Za-z_]\w*)\})/g;
const QUICK_ASSIGNMENT = /[A-Za-z_]\w*=/;
const REASSIGNERS = new Set([
  ...['read', 'declare', 'local', 'typeset', 'readonly', 'mapfile', 'readarray', 'getopts'],
  ...['printf', 'unset', 'for', 'select', 'let', 'integer', 'float'],
]);
const NESTING = new Set(['if', 'for', 'while', 'until', 'case', 'select', 'function', '{', '[[']);
const REWRITERS = new Set(['eval', 'source', '.']);
const LEADERS = new Set([
  ...['{', 'then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', 'time'],
  ...['command', 'builtin', 'exec'],
]);
const UNCONDITIONAL_ENDS = new Set([';', '\n', '&&', '']);
const QUOTED_SUBSTITUTION = /^"\$\(([^()`"]*(?:"[^()`"]*"[^()`"]*)*)\)"$/;
const AFTER_SUBSTITUTION = /^[ \t]*(?:$|\n|;(?!;)|&&|\|\|)/;
const SUBSTITUTION_ENDS = new Set([...UNCONDITIONAL_ENDS, '||']);
const MKTEMP_REDEFINED = /\bmktemp\s*\(\s*\)|\b(?:function|alias)\s+(?:--\s+)?mktemp\b/;
const ENVIRONMENT_READ = /\$(?:TMPDIR|PATH)\b|\$\{(?:TMPDIR|PATH)\}|\$\{TMPDIR:-\/tmp\}/g;
const ENVIRONMENT_NAMED = /\b(?:TMPDIR|PATH)\b/;
const QUOTING = /["'\\]/g;
const SUBSTITUTED_VALUE =
  /\b[A-Za-z_]\w*="?(?:\$\(\s*mktemp\b[^()`';\n&|]*\)|`\s*mktemp\b[^()`';\n&|]*`)"?/g;
const LINE_CONTINUATION = /\\\n/g;
const SETS_EXPANDED_NAME =
  /\b(?:read|declare|local|typeset|readonly|mapfile|readarray|getopts|unset|let|export|printf\s+-v)\b[^;\n&|]*[$`]/;
const MKTEMP_ENVIRONMENT = /^["']?(?:TMPDIR|PATH)(?:\+?=|["']?$)/;
const WORD_STARTS = /(?:^|(?<!\\)[\s;&|<>()])"?$/;
const WORD_ENDS = /^"?(?:$|[\s;&|<>()])/;

function assignmentOf(raw: string): { name: string; appends: boolean; value: string } | null {
  const match = ASSIGNMENT.exec(raw);
  return match ? { name: match[1]!, appends: match[2] === '+', value: match[3]! } : null;
}

function firstProgram(statement: ShellStatement): string | null {
  const word = statement.words.find((candidate) => assignmentOf(candidate.raw) === null);
  return word?.raw ?? null;
}

function ledProgram(statement: ShellStatement): string | null {
  const word = statement.words.find(
    (candidate) => assignmentOf(candidate.raw) === null && !LEADERS.has(candidate.raw),
  );
  return word?.raw ?? null;
}

function literalValue(raw: string, known: ReadonlyMap<string, Known>): string | null {
  if (raw.includes('\\') || raw.includes('`')) return null;
  if (raw.includes("'")) {
    const single = /^'([^']*)'$/.exec(raw)?.[1];
    return single !== undefined && SAFE_VALUE.test(single) ? single : null;
  }
  const expanded = raw.replace(VALUE_USE, (whole, bare?: string, braced?: string) => {
    const found = known.get(bare ?? braced ?? '');
    return found && !found.made ? found.value : whole;
  });
  const value = /^"([^"]*)"$/.exec(expanded)?.[1] ?? expanded;
  return SAFE_VALUE.test(value) ? value : null;
}

function unsettled(statements: readonly ShellStatement[], command: string): Set<string> | null {
  const counts = new Map<string, number>();
  const names = new Set<string>();
  for (const statement of statements) {
    if (REWRITERS.has(ledProgram(statement) ?? '')) return null;
    for (const word of statement.words) {
      const assigned = assignmentOf(word.raw);
      if (assigned) counts.set(assigned.name, (counts.get(assigned.name) ?? 0) + 1);
    }
    if (!statement.words.some((word) => REASSIGNERS.has(word.raw))) continue;
    for (const word of statement.words) {
      const name = word.raw.replace(/^["']|["']$/g, '').split('=')[0]!;
      if (NAME.test(name)) names.add(name);
    }
  }
  if (counts.has('IFS')) return null;
  for (const [name, count] of counts) {
    if (count > 1 || new RegExp(`\\$\\{${name}:?=`).test(command)) names.add(name);
  }
  return names;
}

function mktempFollowed(statements: readonly ShellStatement[], command: string): boolean {
  if (!command.includes('mktemp') || MKTEMP_REDEFINED.test(command)) return false;
  const plain = command.replace(ENVIRONMENT_READ, '').replace(QUOTING, '');
  if (ENVIRONMENT_NAMED.test(plain)) return false;
  const joined = command.replace(LINE_CONTINUATION, '').replace(SUBSTITUTED_VALUE, '');
  if (SETS_EXPANDED_NAME.test(joined)) return false;
  return !statements.some((statement) =>
    statement.words.some((word) => MKTEMP_ENVIRONMENT.test(word.raw)),
  );
}

function unquotedSubstitution(
  statements: readonly ShellStatement[],
  index: number,
  command: string,
): Substitution | null {
  const statement = statements[index]!;
  const inner = statements[index + 1];
  const last = statement.words.at(-1)!;
  const value = assignmentOf(last.raw)?.value;
  const opener = value === '$' ? '(' : value === '' ? '`' : null;
  const closer = opener === '(' ? ')' : '`';
  if (opener === null || statement.endedBy !== opener || last.end !== statement.end) return null;
  if (!inner || !inner.plain || inner.after !== opener || inner.endedBy !== closer) return null;
  if (!AFTER_SUBSTITUTION.test(command.slice(inner.end + 1))) return null;
  return { inner: command.slice(statement.end + 1, inner.end), close: inner.end + 1 };
}

function substitutionOf(
  statements: readonly ShellStatement[],
  index: number,
  command: string,
): Substitution | null {
  const statement = statements[index]!;
  const value = assignmentOf(statement.words.at(-1)?.raw ?? '')?.value;
  const quoted = QUOTED_SUBSTITUTION.exec(value ?? '');
  if (!quoted) return unquotedSubstitution(statements, index, command);
  if (!SUBSTITUTION_ENDS.has(statement.endedBy)) return null;
  return { inner: quoted[1]!, close: statement.end };
}

function assignsOnly(statement: ShellStatement): boolean {
  const words = statement.words[0]?.raw === 'export' ? statement.words.slice(1) : statement.words;
  return words.length > 0 && words.every((word) => assignmentOf(word.raw)?.appends === false);
}

function knownValues(
  statements: readonly ShellStatement[],
  uses: readonly VariableUse[],
  unsettledNames: ReadonlySet<string>,
  command: string,
): Map<string, Known> {
  const follows = mktempFollowed(statements, command);
  const known = new Map<string, Known>();
  let nested = false;
  let previousKept = false;
  for (const [index, statement] of statements.entries()) {
    const program = firstProgram(statement);
    if (program !== null && NESTING.has(program)) nested = true;
    const unconditional: boolean =
      statement.after === '&&' ? previousKept : UNCONDITIONAL_ENDS.has(statement.after);
    const settled: boolean =
      !nested &&
      statement.depth === 0 &&
      statement.plain &&
      unconditional &&
      assignsOnly(statement);
    const kept: boolean = settled && UNCONDITIONAL_ENDS.has(statement.endedBy);
    previousKept = kept;
    const substitution = settled && follows ? substitutionOf(statements, index, command) : null;
    if (!kept && !substitution) continue;
    const made = substitution ? mktempPath(substitution.inner) : null;
    const literals = substitution ? statement.words.slice(0, -1) : statement.words;
    const from = substitution?.close ?? statement.end;
    const unused = (name: string) =>
      !unsettledNames.has(name) && !uses.some((use) => use.name === name && use.start < from);
    for (const word of kept || made !== null ? literals : []) {
      const assigned = assignmentOf(word.raw);
      const value = assigned && unused(assigned.name) ? literalValue(assigned.value, known) : null;
      if (assigned && value !== null) known.set(assigned.name, { value, from, made: false });
    }
    const name = assignmentOf(statement.words.at(-1)!.raw)!.name;
    if (made !== null && unused(name)) known.set(name, { value: made, from, made: true });
  }
  return known;
}

function wholeWord(command: string, use: VariableUse): boolean {
  return WORD_STARTS.test(command.slice(0, use.start)) && WORD_ENDS.test(command.slice(use.end));
}

export function resolveVariables(command: string): string {
  if (!command.includes('$') || !QUICK_ASSIGNMENT.test(command)) return command;
  const scanned = shellStatements(command, heredocBodySpans(command));
  if (!scanned) return command;
  const unsettledNames = unsettled(scanned.statements, command);
  if (!unsettledNames) return command;
  const known = knownValues(scanned.statements, scanned.uses, unsettledNames, command);
  if (known.size === 0) return command;
  let resolved = '';
  let copied = 0;
  for (const use of scanned.uses) {
    const value = known.get(use.name);
    if (!value || !use.plain || use.start < value.from) continue;
    if (value.made && !wholeWord(command, use)) continue;
    resolved += command.slice(copied, use.start) + value.value;
    copied = use.end;
  }
  return resolved + command.slice(copied);
}

export function withResolvedVariables<Request extends { command: string | null }>(
  request: Request,
): Request {
  if (!request.command) return request;
  const command = resolveVariables(request.command);
  return command === request.command ? request : { ...request, command };
}
