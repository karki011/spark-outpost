import { isCredentialPath } from '../projects/path-policy.ts';
import { inFolders } from './crew-folders.ts';
import type { ApprovalRequest, DecideOptions } from './decide.ts';
import { readPipeline } from './read-pipeline.ts';
import { partPlace } from './request-place.ts';
import { partReads } from './shell-parts.ts';
import type { ShellView } from './shell-view.ts';
import { slackcliUse } from './slackcli-commands.ts';

const READERS = new Set([
  'cat',
  'head',
  'tail',
  'ls',
  'stat',
  'wc',
  'grep',
  'rg',
  'sed',
  'cut',
  'nl',
  'jq',
]);
const SLACK_FLAGS =
  /^--(?:json|workspace|channel|channel-id|channels|contains|cursor|fields|filter|format|from|in|last|latest|limit|messages|max-conversations|oldest|page|permalink|recipient-id|section|sort|sort-dir|state|status|team|thread-ts|timestamp|to|ts|type|types|users|help|version)(?:=|$)/;

function slackRead(tokens: string[], home: string): boolean {
  const [name = '', ...args] = tokens;
  const base = home + '/.local/share/spark-outpost/slackcli/';
  const launcher =
    name.startsWith(base) && /^[a-f0-9]{16}\/slackcli$/.test(name.slice(base.length));
  if (
    !launcher &&
    ![
      'slackcli',
      '/usr/local/bin/slackcli',
      '/opt/homebrew/bin/slackcli',
      home + '/.local/bin/slackcli',
    ].includes(name)
  )
    return false;
  if (args.some((arg) => arg === 'download' || (arg.startsWith('-') && !SLACK_FLAGS.test(arg))))
    return false;
  return slackcliUse(tokens) === 'read';
}

export function routineRead(
  request: ApprovalRequest,
  view: ShellView | null,
  options: DecideOptions,
  readTool: boolean,
): boolean {
  if (
    request.mcpServer ||
    request.address ||
    request.diffs.length ||
    request.readable?.length === 0
  )
    return false;
  const script = options.shell;
  const data = options.browserData;
  if (!request.roots.length || (data && request.roots.some((root) => inFolders(root.path, [data]))))
    return false;
  const at = partPlace(request);
  const permitted = (target: string) =>
    !at.isSecret(target) && !isCredentialPath(target) && (!data || !inFolders(target, [data]));
  const ordinary = (target: string) => {
    if (!permitted(target)) return false;
    const resolved = options.files?.resolved?.(target);
    return !!resolved && permitted(resolved);
  };
  if (readTool)
    return !request.command && request.paths.length > 0 && request.paths.every(ordinary);
  if (
    request.kind !== 'execute' ||
    !request.command ||
    request.sentCommand === null ||
    view?.unparsed ||
    view?.redirects.some((kind) => kind !== 'quiet')
  )
    return false;
  const stages = readPipeline(request.command);
  if (!stages || (script && script.commands.length !== stages.length)) return false;
  return stages.every(({ tokens, stdin }, index) => {
    const part = script?.commands[index];
    if (
      part &&
      (part.assigns ||
        part.words.length !== tokens.length ||
        part.words.some((word, i) => word.dynamic || word.glob || word.text !== tokens[i]))
    )
      return false;
    if (!part && tokens.some((token) => /[*?{}[\]]/.test(token))) return false;
    if (slackRead(tokens, at.home)) return true;
    if (
      tokens[0] === 'rg' &&
      tokens
        .slice(1)
        .some(
          (arg) =>
            arg.startsWith('-') &&
            !/^(?:-n|-i|--files|--line-number|--ignore-case|--fixed-strings|-F|--)$/.test(arg),
        )
    )
      return false;
    if (!READERS.has(tokens[0] ?? '') || (!at.inside(at.cwd) && !ordinary(at.cwd))) return false;
    const words = tokens.map((text) => ({ text, dynamic: false, glob: false }));
    return partReads(part ?? { words, assigns: false, piped: stdin === 'pipe' }, {
      ...at,
      inside: ordinary,
    });
  });
}
