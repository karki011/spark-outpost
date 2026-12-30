const READ_FUNCTIONS =
  'open|readFileSync|readFile|readTextFile|readTextFileSync|createReadStream|file_get_contents|fopen|File\\.read|IO\\.read|File\\.open|Bun\\.file';
const READ_CALL = new RegExp(`\\b(?:${READ_FUNCTIONS})\\s*\\(`, 'g');
const LITERAL_READ_CALL = new RegExp(
  `\\b(?:${READ_FUNCTIONS})\\s*\\(\\s*(['"])[^'"$\`{}*?]*\\1`,
  'g',
);
const PATH_READ = /\.read_(?:text|bytes)\s*\(/g;
const LITERAL_PATH_READ = /Path\(\s*(['"])[^'"$`{}*?]*\1\s*\)\.read_(?:text|bytes)\s*\(/g;
const LISTING =
  /\b(?:listdir|readdirSync|readdir|scandir|os\.walk|glob|iglob|iterdir|rglob|opendir|Dir\.glob|Dir\.entries)\b|\bDir\[/;
const COMPUTED_GETLINE = /\bgetline\b[^<;}\n]*<\s*[^"'\s]/;
const HEREDOC = /<<-?\s*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n([\s\S]*?)\n[ \t]*\2[ \t]*(?:\n|$)/g;
const HERESTRING =
  /<<<\s*(?:'\\''(?<escaped>[^']*)'\\''|'(?<single>[^']*)'|"(?<double>(?:[^"\\]|\\.)*)"|(?<bare>[^\s;&|<>()]+))/g;

function hereStringText(match: RegExpMatchArray): string {
  const { escaped, single, double, bare } = match.groups!;
  return escaped ?? single ?? double?.replace(/\\(.)/g, '$1') ?? bare!;
}
const WRITE_MODE = `(['"])(?:[rbtU]*[wax+][rwabxt+U]*|\\s*(?:\\+?>|\\+<|\\|)[^'"]*)\\1`;
const WRITE_MODE_OPEN = new RegExp(
  `\\b(?:f?open(?:Sync)?|os\\.open)\\s*\\([^)]*?,\\s*(?:mode\\s*=\\s*)?${WRITE_MODE}`,
);
const WRITE_MODE_METHOD = new RegExp(`\\.open\\s*\\(\\s*(?:mode\\s*=\\s*)?${WRITE_MODE}`);
const NUMERIC_FLAG_OPEN =
  /\b(?:f?open(?:Sync)?|os\.open|Deno\.open(?:Sync)?)\s*\(\s*[^,()]*,\s*(?:flags\s*=\s*)?(?!(?:0[xXoObB])?0+\b)\d/;
const OS_OPEN = /\bos\.open\s*\(/g;
const READ_ONLY_OS_OPEN =
  /\bos\.open\s*\(\s*[^,()]*,\s*(?:flags\s*=\s*)?(?:0+|os\.O_RDONLY)\s*[,)]/g;
const DESCRIPTOR_WRITE = /\b(?:os|fs)\.(?:write|pwrite|writev|pwritev|ftruncate)\s*\(/;
const REDIRECT_WRITE = /(?:^|[\s)]|\bprintf?)(?:>>?|\|)\s*['"]/;
const OPEN_FLAGS = /\bO_(?:WRONLY|RDWR|CREAT|TRUNC|APPEND)\b/;
const FILE_CHANGE_FUNCTIONS =
  'write_text|write_bytes|writeFileSync|writeFile|writeTextFileSync|writeTextFile|appendFileSync|appendFile|createWriteStream|openSync|writeSync|writevSync|ftruncateSync|unlinkSync|unlink|rmSync|rmdirSync|rmdir|rmtree|renameSync|rename|copyFileSync|copyFile|copyfile|copy2|copytree|cpSync|truncateSync|truncate|chmodSync|chmod|symlinkSync|symlink|linkSync|file_put_contents|set_key|unset_key|touch|to_csv|to_json|to_excel|to_pickle|to_parquet|to_feather|to_hdf|savetxt|File\\.write|File\\.binwrite|File\\.delete|File\\.unlink|File\\.rename|IO\\.write|IO\\.binwrite';
export const FILE_FUNCTIONS = `${READ_FUNCTIONS}|File\\.readlines|File\\.binread|File\\.foreach|IO\\.readlines|IO\\.binread|${FILE_CHANGE_FUNCTIONS}`;
const CHANGE_CALL = new RegExp(
  `\\b(?:${FILE_CHANGE_FUNCTIONS}|execSync|execFileSync|spawnSync|spawn|execFile|system|popen|check_output|check_call|Popen)\\s*\\(`,
);
const CHANGE_NAME =
  /\b(?:os\.(?:remove|replace|makedirs|mkdir)|shutil\.\w+|subprocess|child_process|Bun\.write|Bun\.spawn|Deno\.(?:remove|writeFile|writeTextFile|rename|copyFile|truncate|Command|run)|File\.(?:write|delete|rename|unlink|binwrite)|IO\.(?:write|binwrite)|FileUtils\.\w+|fs\.(?:rm|cp)\b|exec\s*\()/;
const WRITER_NAME =
  /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|openSync|writeSync|writevSync|ftruncateSync|truncateSync|unlinkSync|rmSync|rmdirSync|renameSync|copyFileSync|cpSync|symlinkSync|linkSync|chmodSync|writeTextFileSync|writeTextFile|write_text|write_bytes|file_put_contents|set_key|unset_key|execSync|execFileSync|spawnSync)\b/;
const DYNAMIC_CALL =
  /\b(?:eval|getattr|__import__|instance_eval|Function)\s*\(|\bimportlib\b|\[\s*(['"`])[^'"`]*\1\s*\]\s*\(/;
const RUBY_SEND_CHANGE =
  /\b(?:send|public_send|__send__)\s*\(\s*[:'"](?:(?:delete|unlink|rm\w*)\b|(?:write|binwrite|syswrite|rename|truncate|chmod|symlink|link|open|cp\w*|mv|move|copy\w*|touch|system|exec|spawn)\b(?!['"]?\s*\)))/;
const ENV_FILE_LOADERS = /\b(?:load_dotenv|dotenv_values|dotenv|loadEnvFile|Dotenv)\b|--env-file/;

function count(code: string, pattern: RegExp): number {
  return [...code.matchAll(pattern)].length;
}

export function readsUnknownFiles(code: string): boolean {
  if (LISTING.test(code) || COMPUTED_GETLINE.test(code)) return true;
  if (count(code, READ_CALL) > count(code, LITERAL_READ_CALL)) return true;
  return count(code, PATH_READ) > count(code, LITERAL_PATH_READ);
}

function opensForWriting(code: string): boolean {
  return count(code, OS_OPEN) > count(code, READ_ONLY_OS_OPEN);
}

export function changesFiles(code: string): boolean {
  if (opensForWriting(code)) return true;
  return [
    WRITE_MODE_OPEN,
    WRITE_MODE_METHOD,
    NUMERIC_FLAG_OPEN,
    DESCRIPTOR_WRITE,
    REDIRECT_WRITE,
    OPEN_FLAGS,
    CHANGE_CALL,
    CHANGE_NAME,
    WRITER_NAME,
    DYNAMIC_CALL,
    RUBY_SEND_CHANGE,
  ].some((pattern) => pattern.test(code));
}

export function loadsEnvFile(code: string): boolean {
  return ENV_FILE_LOADERS.test(code);
}

export function heredocBodies(command: string): string[] {
  return [...command.matchAll(HEREDOC)].map((match) => match[4]!);
}

export function heredocBodySpans(command: string): [number, number][] {
  return [...command.matchAll(HEREDOC)].map((match) => {
    const start = match.index + match[0].indexOf('\n') + 1;
    return [start, start + match[4]!.length];
  });
}

export function withoutHereText(command: string): string {
  return command
    .replace(HEREDOC, (_match, _quote, _word, rest: string) => ` ${rest}\n`)
    .replace(HERESTRING, ' ');
}

const RUNNER = 'sh|bash|zsh|dash|ksh|fish|python[\\d.]*|node|ruby|perl|php|ssh|eval|xargs|sudo|env';
const RUNS_HERE_TEXT = new RegExp(`(?:^|[\\s;&|(])(?:${RUNNER})\\b`);
const NAMES_A_RUNNER = new RegExp(`(?:^|[\\s;&|(/])(?:${RUNNER}|source)\\b|(?:^|[\\s;&|(])\\.\\s`);

export function namesARunner(command: string): boolean {
  return NAMES_A_RUNNER.test(withoutHereText(command));
}

export interface Heredoc {
  before: string;
  after: string;
  body: string;
  quoted: boolean;
  runs: boolean;
  prefix: string;
}

export function heredocs(command: string): Heredoc[] {
  return [...command.matchAll(HEREDOC)].map((match) => {
    const before = command.slice(command.lastIndexOf('\n', match.index) + 1, match.index);
    return {
      before,
      after: match[3]!,
      body: match[4]!,
      quoted: Boolean(match[1]),
      runs: RUNS_HERE_TEXT.test(before),
      prefix: command.slice(0, match.index),
    };
  });
}

export function withoutDataHeredocs(command: string): string {
  return command.replace(HEREDOC, (match: string, ...groups: unknown[]) => {
    const offset = groups.at(-2) as number;
    const line = command.slice(command.lastIndexOf('\n', offset) + 1, offset);
    return RUNS_HERE_TEXT.test(line) ? match : ` ${String(groups[2])}\n`;
  });
}

const SHELL_NAMES = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
const SHELL_WRAPPERS = new Set(['sudo', 'env', 'command', 'exec', 'nohup', 'time']);
const PIPED_TO_SHELL = /\|\s*(?:sudo\s+)?(?:\S*\/)?(?:sh|bash|zsh|dash|ksh|fish)\b/;
const COMMAND_BREAKS = ';&|(';

function lastCommand(line: string): string {
  let start = 0;
  let quote: string | null = null;
  let opened = 0;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (char === '\\' && quote !== "'") index += 1;
    else if (quote !== null) quote = char === quote ? null : quote;
    else if (char === "'" || char === '"') {
      quote = char;
      opened = index + 1;
    } else if (COMMAND_BREAKS.includes(char)) start = index + 1;
  }
  return quote === null ? line.slice(start) : lastCommand(line.slice(opened));
}

function fedToShell(before: string, after: string): boolean {
  if (PIPED_TO_SHELL.test(after)) return true;
  const words = lastCommand(before).trim().split(/\s+/);
  const program = words.find((word) => !/^\w+=/.test(word) && !SHELL_WRAPPERS.has(word));
  if (!program || /^[$`]/.test(program)) return true;
  return SHELL_NAMES.has(program.slice(program.lastIndexOf('/') + 1));
}

function lineBefore(command: string, offset: number): string {
  return command.slice(command.lastIndexOf('\n', offset) + 1, offset);
}

function lineAfter(command: string, offset: number): string {
  const end = command.indexOf('\n', offset);
  return command.slice(offset, end < 0 ? command.length : end);
}

export function withoutHereData(command: string): string {
  return command
    .replace(HEREDOC, (match: string, ...groups: unknown[]) => {
      const offset = groups.at(-2) as number;
      const rest = String(groups[2]);
      return fedToShell(lineBefore(command, offset), rest) ? match : ` ${rest}\n`;
    })
    .replace(HERESTRING, ' ');
}

export function shellHereStrings(command: string): string[] {
  return [...command.matchAll(HERESTRING)].flatMap((match) => {
    const after = lineAfter(command, match.index + match[0].length);
    if (!fedToShell(lineBefore(command, match.index), after)) return [];
    return [hereStringText(match)];
  });
}

export function herestrings(command: string): string[] {
  return [...command.matchAll(HERESTRING)].map(hereStringText);
}
