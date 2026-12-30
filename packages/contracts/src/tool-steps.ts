export const SPARK_TOOL_STEPS: Readonly<Record<string, string>> = {
  spark_providers: 'Checking AI providers',
  spark_connectors: 'Checking connectors',
  spark_settings: 'Reading Spark settings',
  spark_projects: 'Looking at camps',
  spark_map: 'Reading the camp map',
  spark_map_note: 'Saving a Map explanation',
  spark_find: 'Finding code',
  spark_chats: 'Looking at chats',
  spark_chat: 'Reading a chat',
  spark_chat_history: 'Reading chat history',
  spark_attention: 'Checking what needs you',
  spark_run: 'Checking run status',
  spark_task: 'Reading the task and plan',
  spark_db_schema: 'Checking the chat schema',
  spark_db_write: 'Requesting a database change',
  spark_db_query: 'Querying chat records',
  spark_audit: 'Reading the audit',
  spark_tickets: 'Looking at tickets',
  spark_analytics: 'Reading analytics',
  spark_activity: 'Checking recent activity',
  spark_brief: 'Reading the morning brief',
  spark_spend: 'Checking spend',
  spark_models: 'Reading model cards',
  spark_terminals: 'Checking terminals',
  spark_terminal_run: 'Running a command in a Spark terminal',
  spark_sparks: 'Looking at Sparks',
  spark_guide: 'Reading the Spark guide',
  spark_docs: 'Reading the user guide',
  spark_execute: 'Using Code Mode',
  spark_pull_requests: 'Checking pull requests',
  spark_pr: 'Reading a pull request',
  spark_pr_follow_up: 'Checking PR follow-up',
  spark_create_ticket: 'Creating a ticket',
  spark_comment_ticket: 'Commenting on a ticket',
  spark_start_chat: 'Starting a chat',
  spark_hand_to_spark: 'Handing a job to a Spark',
  spark_send_to_chat: 'Sending a message to a chat',
  spark_stop_chat: 'Stopping or settling a chat',
  spark_thread_result: 'Writing the thread’s report',
  spark_memory_suggest: 'Suggesting a line to remember',
  spark_archive_chat: 'Archiving a chat',
  spark_answer_card: 'Answering a card',
  spark_pause: 'Pausing or resuming Spark',
  spark_start_ticket: 'Starting work on a ticket',
  spark_clear_finished: 'Clearing a finished chat',
  spark_set_aside: 'Setting a card aside',
  spark_meeting: 'Handling a meeting alert',
  spark_transition_ticket: 'Moving a ticket',
  spark_assign_ticket: 'Assigning a ticket',
  spark_open_pr: 'Opening a PR',
  spark_push: 'Pushing the branch',
  spark_pull_request: 'Opening the pull request',
  spark_pr_follow_up_round: 'Requesting a PR follow-up round',
  spark_github_review_post: 'Posting on the reviewed pull request',
  spark_create_spark: 'Adding a Spark',
  spark_update_spark: 'Changing a Spark',
  spark_mcp_servers: 'Looking at MCP servers',
  spark_add_mcp_server: 'Adding an MCP server',
  spark_prepare_setup: 'Preparing a connection',
  spark_update_mcp_server: 'Changing an MCP server',
  spark_switch_mcp_server: 'Switching an MCP server',
  spark_remove_mcp_server: 'Removing an MCP server',
  spark_browser_open: 'Opening a page in the browser',
  spark_browser_act: 'Acting on a page',
  spark_mac_apps: 'Listing Mac apps',
  spark_mac_read: 'Reading a Mac app',
  spark_mac_act: 'Acting in a Mac app',
  spark_calendar: 'Reading your calendar',
  spark_calendar_edit: 'Changing your calendar',
  spark_rules_edit: 'Asking to change Spark rules',
  spark_plugins_edit: 'Asking to turn a plugin on or off',
  spark_crew: 'Looking at Sparks and workflows',
  spark_crew_edit: 'Changing a Spark or workflow',
  spark_workflow: 'Running or scheduling a workflow',
  spark_find_repo: 'Looking for a repo',
  spark_link_repo: 'Asking to link a repo',
  spark_github_repos: 'Searching your GitHub repos',
  spark_research_repo: 'Copying a repo to read it',
  spark_clone_repo: 'Asking to clone a repo',
  spark_jira: 'Reading Jira',
  spark_jira_edit: 'Changing Jira',
  spark_confluence: 'Reading Confluence',
  spark_confluence_edit: 'Changing Confluence',
  spark_servicenow: 'Reading ServiceNow',
  spark_servicenow_edit: 'Changing ServiceNow',
  spark_browser_tabs: 'Looking at browser tabs',
  spark_browser_read: 'Reading a page',
  spark_browser_screenshot: 'Taking a screenshot of a page',
  spark_browser_logs: 'Reading page logs',
  spark_browser_devtools: 'Using developer tools on a page',
  spark_browser_preview: 'Checking the preview server',
  spark_browser_signins: 'Listing saved sign-ins',
  spark_browser_sign_in: 'Signing in with a saved sign-in',
  spark_artifact: 'Making an artifact',
  spark_threads: 'Starting threads',
};

const AGENT_TOOL_STEPS: Readonly<Record<string, string>> = {
  Agent: 'Starting a subagent',
  Task: 'Starting a subagent',
  SubagentHandback: 'Reporting back',
  TaskOutput: 'Checking a background task',
  wait: 'Waiting for sub-agents',
  Bash: 'Running a command',
  BashOutput: 'Checking command output',
  KillBash: 'Stopping a command',
  KillShell: 'Stopping a command',
  Read: 'Reading a file',
  Write: 'Writing a file',
  Edit: 'Editing a file',
  MultiEdit: 'Editing a file',
  NotebookEdit: 'Editing a notebook',
  Glob: 'Finding files',
  Grep: 'Searching files',
  WebFetch: 'Fetching a page',
  WebSearch: 'Searching the web',
  Monitor: 'Watching a command',
  TaskStop: 'Stopping a background task',
  ListMcpResources: 'Listing MCP resources',
  ReadMcpResource: 'Reading an MCP resource',
  TodoWrite: 'Updating the to-do list',
  ToolSearch: 'Loading tools',
  Skill: 'Loading a skill',
};

export interface McpTool {
  server: string;
  tool: string;
}

const CLAUDE_MCP = /^mcp__(.+?)__(.+)$/;
const CODEX_MCP = /^mcp\.([^.\s]+)\.(\S+)$/;

export function parseMcpTool(title: string): McpTool | null {
  const trimmed = title.trim();
  const match = CLAUDE_MCP.exec(trimmed) ?? CODEX_MCP.exec(trimmed);
  if (!match) return null;
  return { server: match[1]!, tool: match[2]! };
}

export function humanizeToolName(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function isSparkServer(server: string): boolean {
  return server === 'spark' || server === 'spark_outpost';
}

function mcpStep({ server, tool }: McpTool): string {
  const spark = isSparkServer(server) ? SPARK_TOOL_STEPS[tool] : undefined;
  if (spark) return spark;
  return `Using ${humanizeToolName(tool)} (${humanizeToolName(server)})`;
}

const GREP_TITLE = /^grep\b.*"([^"]+)"(?:\s+(\S+))?\s*$/;

function baseName(path: string): string {
  return (
    path
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .at(-1) || path
  );
}

function grepStep(title: string): string | null {
  const match = GREP_TITLE.exec(title);
  if (!match) return null;
  const where = match[2] ? ` in \`${baseName(match[2])}\`` : '';
  return `Search for \`${match[1]}\`${where}`;
}

const FETCH_TITLE = /^(?:Fetch|Open page:) https?:\/\/(?:[^@/?#\s]*@)?([^/?#:\s]+)\S*$/;
const WEB_SEARCH_STEP = 'Searched the web';
const WEB_SEARCH_TITLE = /^(?:Search ".*"|Web search(?:: .*)?)$/s;

function webStep(title: string): string | null {
  if (WEB_SEARCH_TITLE.test(title)) return WEB_SEARCH_STEP;
  const host = FETCH_TITLE.exec(title)?.[1];
  return host ? `Fetched ${host}` : null;
}

export function isWebToolTitle(title: string): boolean {
  return webStep(title.trim()) !== null;
}

export function isMcpToolName(name: string): boolean {
  return parseMcpTool(name) !== null || Object.hasOwn(SPARK_TOOL_STEPS, name.trim());
}

export function friendlyStep(title: string, input?: unknown): string {
  const trimmed = title.trim();
  const mcp = parseMcpTool(trimmed);
  if (
    (mcp
      ? isSparkServer(mcp.server) && mcp.tool === 'spark_execute'
      : trimmed === 'spark_execute') &&
    input &&
    typeof input === 'object'
  ) {
    const args =
      'arguments' in input && input.arguments && typeof input.arguments === 'object'
        ? input.arguments
        : input;
    return 'code' in args && typeof args.code === 'string' && args.code.trim()
      ? 'Combining tools with Code Mode'
      : 'Finding Code Mode tools';
  }
  if (mcp) return mcpStep(mcp);
  const named = SPARK_TOOL_STEPS[trimmed] ?? AGENT_TOOL_STEPS[trimmed];
  if (named) return named;
  return grepStep(trimmed) ?? webStep(trimmed) ?? snakeStep(trimmed);
}

const SNAKE_NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;

function snakeStep(title: string): string {
  return SNAKE_NAME.test(title) ? `Using ${humanizeToolName(title)}` : title;
}

export const WRITE_UP_STEP = 'Writing up results';
export const CONTINUED_SESSION_STEP = 'Continued session';
export const PLACE_STEPS = {
  fetch: 'Getting the latest code',
  worktree: 'Making this chat’s copy',
  dependencies: 'Preparing dependencies',
  background: 'Preparing dependencies in the background',
} as const;
const SPARK_STEPS: ReadonlySet<string> = new Set([
  WRITE_UP_STEP,
  CONTINUED_SESSION_STEP,
  ...Object.values(PLACE_STEPS),
]);

export const STEP_END_PREFIXES = { failed: 'Failed: ', stopped: 'Stopped: ' } as const;
export type StepEnd = keyof typeof STEP_END_PREFIXES;

const SPARK_NOTES = [
  /^Working on \S+ in (?:this chat's worktree|your checkout)\./,
  /^Denied: .+ \(you denied it\)$/s,
  /^Using .+ · \S+ effort$/,
  /^Using .+'s defaults$/,
];

export function placeNoteText(branch: string, inPlace: boolean): string {
  return inPlace
    ? `Working on ${branch} in your checkout.`
    : `Working on ${branch} in this chat's worktree.`;
}

const ALLOWED_NOTE = /^Allowed .+ \(((?:[^()]|\([^()]*\))+)\)$/s;
export const ALLOWED_REASONS = {
  allowlist: 'on the camp allowlist',
  runRule: 'allowed for this run',
  safeRead: 'a read-only command inside the camp folders',
  routineRead: 'a read-only operation',
  planning: 'planning changes no files',
  publishAsked: 'you asked to push or open a PR',
  publishFullAuto: 'Full auto → PR',
  publishFollowUp: "a fix for this chat's open pull request",
  rerequestReview: "re-requesting review from this pull request's own reviewers",
  askAuto: 'Automatic in an Ask turn',
  neverAsk: 'Never ask is on',
} as const;
const STORED_REASONS = ['on the project allowlist', 'a read-only command inside the project'];
const GATE_REASONS: ReadonlySet<string> = new Set([
  ...Object.values(ALLOWED_REASONS),
  ...STORED_REASONS,
]);

function isGateReason(reason: string): boolean {
  return (
    GATE_REASONS.has(reason) ||
    reason.endsWith(' mode') ||
    /^you (?:allowed|always allow) it/.test(reason)
  );
}

function isAllowedNote(name: string): boolean {
  const reason = ALLOWED_NOTE.exec(name)?.[1];
  return reason !== undefined && isGateReason(reason);
}

export function isSparkNote(name: string): boolean {
  return (
    SPARK_STEPS.has(name) || isAllowedNote(name) || SPARK_NOTES.some((note) => note.test(name))
  );
}

const TOOL_LABELS: Readonly<Record<string, string>> = {
  WebFetch: 'Web fetch',
  WebSearch: 'Web search',
  TodoWrite: 'To-do',
  PowerShell: 'PowerShell',
};

const UNNAMED_TOOLS = new Set(['exec_command', 'write_stdin']);

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function toolLabel(name: string | null | undefined): string | null {
  const trimmed = name?.trim() ?? '';
  if (!trimmed || UNNAMED_TOOLS.has(trimmed)) return null;
  const mcp = parseMcpTool(trimmed);
  if (mcp) return SPARK_TOOL_STEPS[mcp.tool] ?? `${mcp.server} · ${mcp.tool}`;
  const known = TOOL_LABELS[trimmed] ?? SPARK_TOOL_STEPS[trimmed];
  return known ?? sentenceCase(humanizeToolName(trimmed));
}
