import { runConversation } from '../persistence/observations.ts';
import type { SparkToolContext } from './tool.ts';
import { chatIdFor } from './tools/chat-tools.ts';

export type MemoryGateClass = 'safe' | 'outside' | 'this_chat_or_outside';

export const MEMORY_GATE: Readonly<Record<string, MemoryGateClass>> = {
  spark_docs: 'safe',
  spark_guide: 'safe',
  spark_db_schema: 'safe',
  spark_memory_suggest: 'safe',
  spark_thread_result: 'safe',
  spark_map_note: 'safe',
  spark_pause: 'safe',
  spark_link_repo: 'safe',
  spark_create_spark: 'safe',
  spark_add_mcp_server: 'safe',
  spark_rules_edit: 'safe',
  spark_prepare_setup: 'safe',

  spark_chat: 'this_chat_or_outside',
  spark_chat_history: 'this_chat_or_outside',
  spark_audit: 'this_chat_or_outside',
  spark_run: 'this_chat_or_outside',
  spark_task: 'this_chat_or_outside',

  spark_execute: 'outside',
  spark_providers: 'outside',
  spark_connectors: 'outside',
  spark_settings: 'outside',
  spark_mcp_servers: 'outside',
  spark_projects: 'outside',
  spark_map: 'outside',
  spark_find: 'outside',
  spark_find_repo: 'outside',
  spark_github_repos: 'outside',
  spark_research_repo: 'outside',
  spark_chats: 'outside',
  spark_attention: 'outside',
  spark_db_query: 'outside',
  spark_db_write: 'outside',
  spark_tickets: 'outside',
  spark_analytics: 'outside',
  spark_activity: 'outside',
  spark_brief: 'outside',
  spark_spend: 'outside',
  spark_models: 'outside',
  spark_terminals: 'outside',
  spark_sparks: 'outside',
  spark_crew: 'outside',
  spark_pull_requests: 'outside',
  spark_pr: 'outside',
  spark_pr_follow_up: 'outside',
  spark_create_ticket: 'outside',
  spark_comment_ticket: 'outside',
  spark_transition_ticket: 'outside',
  spark_assign_ticket: 'outside',
  spark_pr_follow_up_round: 'outside',
  spark_push: 'outside',
  spark_pull_request: 'outside',
  spark_terminal_run: 'outside',
  spark_artifact: 'outside',
  spark_update_spark: 'outside',
  spark_workflow: 'outside',
  spark_update_mcp_server: 'outside',
  spark_switch_mcp_server: 'outside',
  spark_remove_mcp_server: 'outside',
  spark_threads: 'outside',
  spark_browser_open: 'outside',
  spark_browser_act: 'outside',
  spark_browser_tabs: 'outside',
  spark_browser_read: 'outside',
  spark_browser_screenshot: 'outside',
  spark_browser_logs: 'outside',
  spark_browser_devtools: 'outside',
  spark_browser_preview: 'outside',
  spark_browser_signins: 'outside',
  spark_browser_sign_in: 'outside',
  spark_mac_apps: 'outside',
  spark_mac_read: 'outside',
  spark_mac_act: 'outside',
  spark_calendar: 'outside',
  spark_calendar_edit: 'outside',
  spark_jira: 'outside',
  spark_jira_edit: 'outside',
  spark_confluence: 'outside',
  spark_confluence_edit: 'outside',
  spark_servicenow: 'outside',
  spark_servicenow_edit: 'outside',
  spark_plugins_edit: 'outside',
  spark_crew_edit: 'outside',
  spark_github_review_post: 'outside',
  spark_clone_repo: 'outside',
  spark_start_chat: 'outside',
  spark_send_to_chat: 'outside',
  spark_stop_chat: 'outside',
  spark_archive_chat: 'outside',
  spark_answer_card: 'outside',
  spark_start_ticket: 'outside',
  spark_hand_to_spark: 'outside',
  spark_clear_finished: 'outside',
  spark_set_aside: 'outside',
  spark_meeting: 'outside',
};

function namedChat(context: SparkToolContext, chat: unknown): string | null {
  if (typeof chat !== 'string') return null;
  try {
    return chatIdFor(context.scope, chat);
  } catch {
    return null;
  }
}

async function namedRunChat(context: SparkToolContext, run: unknown): Promise<string | null> {
  if (typeof run !== 'string') return null;
  return runConversation(context.deps.db, context.scope.workspaceId, run).catch(() => null);
}

function auditsWorkspace(tool: string, named: { chat?: unknown; run?: unknown; days?: unknown }) {
  return tool === 'spark_audit' && named.days !== undefined && !named.chat && !named.run;
}

async function readsOnlyThisChat(
  tool: string,
  args: unknown,
  context: SparkToolContext,
): Promise<boolean> {
  const own = context.scope.conversationId;
  if (own === null) return false;
  const named: { chat?: unknown; run?: unknown; days?: unknown } =
    typeof args === 'object' && args !== null ? args : {};
  if (auditsWorkspace(tool, named)) return false;
  if (named.run !== undefined && (await namedRunChat(context, named.run)) !== own) return false;
  return named.chat === undefined || namedChat(context, named.chat) === own;
}

export async function countsAsOutsideRead(
  tool: string,
  args: unknown,
  context: SparkToolContext,
): Promise<boolean> {
  const gate = MEMORY_GATE[tool] ?? 'outside';
  if (gate === 'safe') return false;
  return gate === 'outside' || !(await readsOnlyThisChat(tool, args, context));
}
