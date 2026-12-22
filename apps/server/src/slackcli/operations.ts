export const READS: Readonly<Record<string, ReadonlySet<string>>> = {
  auth: new Set(['whoami', 'list']),
  conversations: new Set(['list', 'read', 'get', 'unread', 'members list']),
  search: new Set(['messages', 'channels', 'people']),
  saved: new Set(['list']),
  canvas: new Set(['list', 'read', 'comments', 'sections']),
  files: new Set(['info', 'read', 'transcript', 'download']),
  team: new Set(['info']),
  usergroups: new Set(['list', 'read']),
  emoji: new Set(['list', 'get']),
  users: new Set(['info', 'list']),
  messages: new Set(['list-drafts', 'list-scheduled']),
  update: new Set(['check']),
  logs: new Set(['show']),
};

const valueOptions = new Set(
  'alias-for at blocks channel channel-id channels contains cursor description due emoji fields file filter format from handle in last latest limit login markdown-file max-conversations message message-file name oldest operation output page permalink profile recipient-id run secret-backend section sort sort-dir state status team thread-ts timeout timestamp title to token ts type types users workspace-name workspace-url xoxc xoxd'
    .split(' ')
    .map((name) => '--' + name),
);

export function commandOptions(args: string[]) {
  let index = -1;
  let workspace: string | undefined;
  let json = false;
  let error: string | undefined;
  let stop = args.length;
  for (let i = 0; i < args.length; i++) {
    const token = args[i]!;
    if (token === '--') {
      stop = i;
      break;
    }
    if (token === '--help' || token === '-h') return { help: true, workspace, stop, json, index };
    if (token === '--json') json = true;
    if (valueOptions.has(token)) {
      if (++i >= args.length) error ??= 'Missing value for ' + token;
    } else if (token === '--workspace' || token.startsWith('--workspace=')) {
      if (workspace) error ??= 'Specify only one Slack workspace.';
      index = i;
      workspace = token === '--workspace' ? args[++i] : token.slice(12);
      if (!workspace || workspace.startsWith('-'))
        error ??= 'Invalid or missing value for --workspace';
    }
  }
  return error ? { error } : { workspace, stop, help: false, json, index };
}
