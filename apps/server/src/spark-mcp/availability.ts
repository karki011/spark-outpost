import { conversationProjectIds } from '../agent-config/store.ts';
import { workflowStore } from '../crew-flows/workflow-store.ts';
import { calendarOffer, meetingsOffer } from './tools/calendar/offered.ts';
import { macRunRefusal, type MacRefusedRun } from '../mac-control/offered.ts';
import { rulesRunRefusal, type RulesRefusedRun } from './actions/rules-edit-session.ts';
import { CREW_HOW_TO, crewEditRefusal, crewReadRefusal } from '../crew/tool-offer.ts';
import { postGrant } from '../github-inbox/review/post.ts';
import { onlyCampOf } from '../memory/camp/lines.ts';
import { listProjects } from '../projects/projects.ts';
import { chatMessagesNeed, threadNeeds } from '../threads/availability.ts';
import { lastKnownGitHubReachability } from '../ship/github/access.ts';
import { productLive } from '../atlassian/session.ts';
import { connectedSources } from '../tickets/connections.ts';
import { gitHubDepsFor, ticketDepsFor, type SparkScope, type SparkToolDeps } from './deps.ts';
import type { SparkToolNeed } from './tool.ts';

export interface SparkAvailability extends Readonly<Record<SparkToolNeed, boolean>> {
  readonly howTo?: Readonly<Partial<Record<SparkToolNeed, string>>>;
}

export const EVERYTHING_AVAILABLE: SparkAvailability = {
  tickets: true,
  pull_requests: true,
  github: true,
  project: true,
  publish: true,
  pull_request_create: true,
  browser: true,
  mac: true,
  chat_messages: true,
  threads: true,
  thread_stop: true,
  thread_result: true,
  calendar_read: true,
  calendar_edit: true,
  meetings: true,
  jira: true,
  confluence: true,
  servicenow: true,
  ticket_create: true,
  rules_edit: true,
  plugins_edit: true,
  crew_read: true,
  crew_edit: true,
  crew_flows: true,
  github_review_post: true,
  memory_suggest: true,
};

const NONE_AVAILABLE = Object.fromEntries(
  Object.keys(EVERYTHING_AVAILABLE).map((need) => [need, false]),
) as Record<SparkToolNeed, boolean>;

const ASK_SPARK_THREADS = { threads: false, thread_stop: true, thread_result: false };

async function hasWorkflowOrSpark(deps: SparkToolDeps, scope: SparkScope): Promise<boolean> {
  if ((await workflowStore().ids()).length > 0) return true;
  const { rowCount } = await deps.db.query(
    'SELECT 1 FROM teammates WHERE workspace_id = $1 LIMIT 1',
    [scope.workspaceId],
  );
  return rowCount === 1;
}

async function chatHasProject(deps: SparkToolDeps, scope: SparkScope): Promise<boolean> {
  if (!scope.conversationId) return false;
  return (await conversationProjectIds(deps.db, scope.conversationId)).length > 0;
}

async function suggestingCamp(deps: SparkToolDeps, scope: SparkScope): Promise<boolean> {
  const { assistant, reviewRun, testRun, conversationId, workspaceId } = scope;
  if (assistant || reviewRun || testRun || !conversationId) return false;
  return (await onlyCampOf(deps.db, workspaceId, conversationId)) !== null;
}

async function anyProject(deps: SparkToolDeps, scope: SparkScope): Promise<boolean> {
  return (await listProjects(deps.db, scope.workspaceId)).length > 0;
}

const MAC_HOW_TO: Partial<Record<MacRefusedRun, string>> = {
  off: 'spark_mac_* (turn on Let agents control other Mac apps in Settings → Assistant → Mac control and allow Accessibility)',
  voice: 'spark_mac_* (never for a spoken question; type it instead)',
  remote: 'spark_mac_* (not in a turn started from a paired device; ask from the Mac)',
};

const MAC_NEEDS_APP =
  'spark_mac_* (Mac control is on, but it needs the Spark Outpost Mac app, and this session is not running in it; open the Mac app and ask there)';

export function macHowTo(hasHost: boolean, refused: MacRefusedRun | null): string | undefined {
  if (!hasHost) return refused === null ? MAC_NEEDS_APP : undefined;
  return refused ? MAC_HOW_TO[refused] : undefined;
}

const RULES_HOW_TO: Partial<Record<RulesRefusedRun, string>> = {
  voice: 'spark_rules_edit (never for a spoken message; type it on the Mac)',
  remote:
    'spark_rules_edit (from a paired device only when Spark rules cards can be answered there: Remote control on the Mac)',
};

const PLUGINS_HOW_TO: Partial<Record<RulesRefusedRun, string>> = {
  voice: 'spark_plugins_edit (never for a spoken message; type it on the Mac)',
  remote:
    'spark_plugins_edit (from a paired device only when Plugins cards can be answered there: Remote control on the Mac)',
};

const NO_PROJECT_PULL_REQUESTS = 'pull request tools (link a camp to the chat)';

const ASK_SPARK_HOW_TO: Partial<Record<SparkToolNeed, string>> = {
  github:
    'spark_github_repos and spark_clone_repo (connect GitHub in Settings → Integrations → Connectors)',
  project: 'spark_map and spark_find (add a camp in Spark first)',
  pull_requests:
    'pull request tools (connect GitHub in Settings → Integrations → Connectors and add a camp with a GitHub remote)',
};

async function gitHubReach(deps: SparkToolDeps, scope: SparkScope) {
  const { saved, ghLogin } = await lastKnownGitHubReachability(gitHubDepsFor(deps, scope));
  const gh = ghLogin !== null;
  return { connected: saved || gh, ownLogin: saved && !gh };
}

export async function sparkAvailability(
  deps: SparkToolDeps,
  scope: SparkScope,
): Promise<SparkAvailability> {
  if (scope.pilot) {
    const mac = deps.mac !== undefined && (await macRunRefusal(deps.db, scope)) === null;
    return { ...NONE_AVAILABLE, mac, browser: mac && deps.browser !== undefined };
  }
  const tickets = ticketDepsFor(deps, scope);
  const [
    sources,
    project,
    macRefused,
    calendar,
    jira,
    confluence,
    meetings,
    rulesRefused,
    pluginsRefused,
    crewEditRefused,
    crewRefused,
    anyCrew,
    chatMessages,
    threads,
    reviewPost,
    gitHub,
    memoryCamp,
  ] = await Promise.all([
    connectedSources(tickets),
    scope.assistant ? anyProject(deps, scope) : chatHasProject(deps, scope),
    macRunRefusal(deps.db, scope),
    calendarOffer(deps, scope),
    productLive(tickets, 'jira'),
    productLive(tickets, 'confluence'),
    meetingsOffer(deps, scope),
    rulesRunRefusal(deps.db, scope, 'rules'),
    rulesRunRefusal(deps.db, scope, 'plugins'),
    crewEditRefusal(deps.db, scope),
    crewReadRefusal(deps.db, scope),
    hasWorkflowOrSpark(deps, scope),
    scope.assistant ? true : chatMessagesNeed(deps.db, scope),
    scope.assistant ? ASK_SPARK_THREADS : threadNeeds(deps.db, scope),
    scope.assistant ? null : postGrant(deps.db, scope.runId),
    gitHubReach(deps, scope),
    suggestingCamp(deps, scope),
  ]);
  const chat = scope.assistant !== true;
  const hasMacHost = deps.mac !== undefined;
  const macNote = macHowTo(hasMacHost, macRefused);
  const rulesHowTo = rulesRefused ? RULES_HOW_TO[rulesRefused] : undefined;
  const pluginsHowTo = pluginsRefused ? PLUGINS_HOW_TO[pluginsRefused] : undefined;
  const crewHowTo = crewRefused ? CREW_HOW_TO[crewRefused] : undefined;
  return {
    tickets: sources.length > 0,
    ticket_create: sources.some((open) => open.connection.source !== 'servicenow'),
    servicenow: sources.some((open) => open.connection.source === 'servicenow'),
    pull_requests: scope.reviewRun
      ? reviewPost?.review.workspaceId === scope.workspaceId && !!reviewPost.review.host
      : project && gitHub.connected,
    github: gitHub.connected,
    project,
    publish: project && chat,
    pull_request_create: project && gitHub.ownLogin && chat,
    browser: deps.browser !== undefined,
    mac: hasMacHost && macRefused === null,
    calendar_read: calendar.read,
    calendar_edit: calendar.edit,
    meetings,
    jira,
    confluence,
    rules_edit: rulesRefused === null,
    plugins_edit: pluginsRefused === null,
    crew_read: crewRefused === null,
    crew_edit: crewEditRefused === null,
    crew_flows: crewEditRefused === null && anyCrew,
    github_review_post: reviewPost?.grant.mayPost === true,
    chat_messages: chatMessages,
    memory_suggest: memoryCamp,
    ...threads,
    howTo: {
      ...(calendar.howTo.read ? { calendar_read: calendar.howTo.read } : {}),
      ...(calendar.howTo.edit ? { calendar_edit: calendar.howTo.edit } : {}),
      ...(macNote ? { mac: macNote } : {}),
      ...(rulesHowTo ? { rules_edit: rulesHowTo } : {}),
      ...(pluginsHowTo ? { plugins_edit: pluginsHowTo } : {}),
      ...(crewHowTo ? { crew_read: crewHowTo } : {}),
      ...(gitHub.connected ? { pull_requests: NO_PROJECT_PULL_REQUESTS } : {}),
      ...(chat ? {} : ASK_SPARK_HOW_TO),
    },
  };
}

const HOW_TO_GET: Record<
  Exclude<
    SparkToolNeed,
    | 'browser'
    | 'github'
    | 'mac'
    | 'publish'
    | 'pull_request_create'
    | 'chat_messages'
    | 'threads'
    | 'thread_stop'
    | 'thread_result'
    | 'calendar_read'
    | 'calendar_edit'
    | 'meetings'
    | 'jira'
    | 'servicenow'
    | 'ticket_create'
    | 'rules_edit'
    | 'plugins_edit'
    | 'crew_read'
    | 'crew_edit'
    | 'crew_flows'
    | 'github_review_post'
    | 'memory_suggest'
  >,
  string
> = {
  tickets:
    'ticket tools (connect Atlassian, Linear or ServiceNow in Settings → Integrations → Connectors)',
  confluence:
    'spark_confluence and spark_confluence_edit (connect Atlassian in Settings → Integrations → Connectors and turn on its Confluence switch)',
  pull_requests:
    'pull request and GitHub repo tools (connect GitHub in Settings → Integrations → Connectors; PRs also need a camp)',
  project: 'spark_map and spark_find (link a camp to the chat)',
};

export function unavailableNote(available: SparkAvailability): string {
  const howTo: Partial<Record<SparkToolNeed, string>> = { ...HOW_TO_GET, ...available.howTo };
  const missing = Object.entries(howTo)
    .filter(([need]) => !available[need as SparkToolNeed])
    .map(([, how]) => how);
  if (missing.length === 0) return '';
  return ` Not offered in this session: ${missing.join('; ')}. If the user asks for one, tell them exactly that setting and where it is, never a guess; the tools arrive with their next message after it.`;
}
