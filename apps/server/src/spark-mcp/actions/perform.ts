import type { SparkAction } from '@spark-outpost/contracts';
import type { SparkToolContext } from '../tool.ts';
import { performCheck } from './pr-check.ts';
import { performFollowUpRound } from './pr-follow-up-action.ts';
import {
  performAddMcpServer,
  performRemoveMcpServer,
  performSwitchMcpServer,
  performUpdateMcpServer,
} from './mcp-perform.ts';
import { performWorkflowControl } from '../tools/workflow-tool.ts';
import {
  performCreateTeammate,
  performDeleteTeammate,
  performUpdateTeammate,
} from './teammate-actions.ts';
import {
  performAssignTicket,
  performCommentTicket,
  performCreateTicket,
  performTransitionTicket,
} from './ticket-actions.ts';
import { performCalendarEdit } from './calendar-actions.ts';
import {
  performAtlassianRead,
  performConfluenceEdit,
  performJiraEdit,
} from './atlassian-perform.ts';
import type { Performed } from './performed.ts';
import { performServiceNowEdit } from './servicenow-perform.ts';
import { performAskSpark } from './ask-spark-perform.ts';
import { performPublishArtifact } from './artifact-actions.ts';
import { performShareArtifact } from './artifact-share-action.ts';
import { performSendToChat } from './send-to-chat-perform.ts';
import { performSettleThread, performStartThreads, performStopThread } from './threads-perform.ts';
import { performRulesEdit } from './rules-edit-perform.ts';
import { performPluginsEdit } from './plugins-edit-perform.ts';
import { performCrewEdit } from './crew-edit-perform.ts';
import { performLinkRepo } from './link-repo-perform.ts';
import { performCloneRepo } from './clone-repo-perform.ts';
import type { StartedBy } from '../../threads/start.ts';
import { applyDatabaseWrite } from './database-write.ts';
import { performSaveMapNote } from './map-note-actions.ts';
import { performPrepareSetup } from './setup-actions.ts';

export const OPEN_PR_RETIRED =
  'Spark no longer opens pull requests from a card. Ask the agent to push the branch and open it.';

export function performSparkAction(
  context: SparkToolContext,
  action: SparkAction,
  startedBy: StartedBy = 'user',
  approvalId: string | null = null,
): Promise<Performed> {
  switch (action.action) {
    case 'open_pr':
      return Promise.reject(new Error(OPEN_PR_RETIRED));
    case 'create_ticket':
      return performCreateTicket(context, action);
    case 'comment_ticket':
      return performCommentTicket(context, action);
    case 'transition_ticket':
      return performTransitionTicket(context, action);
    case 'assign_ticket':
      return performAssignTicket(context, action);
    case 'pr_check':
      return performCheck(context, action);
    case 'pr_follow_up_round':
      return performFollowUpRound(context, action);
    case 'create_teammate':
      return performCreateTeammate(context, action);
    case 'update_teammate':
      return performUpdateTeammate(context, action);
    case 'delete_teammate':
      return performDeleteTeammate(context, action);
    case 'prepare_setup':
      return performPrepareSetup(context, action);
    case 'db_write':
      return applyDatabaseWrite(context, action, approvalId);
    case 'save_map_note':
      return performSaveMapNote(context, action);
    case 'add_mcp_server':
      return performAddMcpServer(context, action);
    case 'update_mcp_server':
      return performUpdateMcpServer(context, action);
    case 'switch_mcp_server':
      return performSwitchMcpServer(context, action);
    case 'remove_mcp_server':
      return performRemoveMcpServer(context, action);
    case 'read_page':
      return Promise.resolve({
        message: action.pilot
          ? 'Allowed once for this Pilot request.'
          : `The agent can read ${action.origin} in this chat.`,
        url: null,
      });
    case 'open_page':
      return Promise.resolve({
        message: action.pilot
          ? 'Allowed once for this Pilot request.'
          : `The agent can open ${action.origin} in this chat.`,
        url: null,
      });
    case 'act_page':
      return Promise.resolve({
        message: action.pilot
          ? 'Allowed once for this Pilot request.'
          : `The agent can click and type on ${action.origin} in this chat.`,
        url: null,
      });
    case 'browser_sign_in':
      return Promise.resolve({
        message: `The agent can use ${action.label} on ${(action.sites ?? [action.origin]).join(', ')} in this chat.`,
        url: null,
      });
    case 'browser_handoff':
      return Promise.resolve({
        message: `You finished in the tab; the agent goes on from ${action.site}.`,
        url: null,
      });
    case 'mac_use_app':
      return Promise.resolve({
        message: action.pilot
          ? `Allowed ${action.app} for this Pilot request.`
          : `The agent can use ${action.app} in this chat.`,
        url: null,
      });
    case 'mac_act':
      return Promise.resolve({
        message: `The agent can press buttons and menus in ${action.app} in this chat.`,
        url: null,
      });
    case 'mac_draft':
    case 'mac_press':
      return Promise.resolve({ message: `Allowed once in ${action.app}.`, url: null });
    case 'calendar_read':
      return Promise.resolve({
        message: 'The agent can read your calendar in this chat.',
        url: null,
      });
    case 'calendar_edit':
      return performCalendarEdit(context, action);
    case 'atlassian_read':
      return performAtlassianRead(action);
    case 'jira_edit':
      return performJiraEdit(context, action);
    case 'confluence_edit':
      return performConfluenceEdit(context, action);
    case 'servicenow_read':
      return Promise.resolve({ message: 'The agent can read ServiceNow in this chat.', url: null });
    case 'servicenow_edit':
      return performServiceNowEdit(context, action);
    case 'send_to_chat':
      return performSendToChat(context, action);
    case 'start_threads':
      return performStartThreads(context, action, startedBy, approvalId);
    case 'stop_thread':
      return performStopThread(context, action);
    case 'settle_thread':
      return performSettleThread(context, action, approvalId);
    case 'pr_follow_up':
      return Promise.reject(new Error('PR feedback is pushed by the follow-up round.'));
    case 'ask_spark':
      return performAskSpark(context, action);
    case 'publish_artifact':
      return performPublishArtifact(context, action);
    case 'share_artifact':
      return performShareArtifact(context, action);
    case 'rules_edit':
      return performRulesEdit(action);
    case 'plugins_edit':
      return performPluginsEdit(context, action);
    case 'crew_edit':
      return performCrewEdit(context, action);
    case 'workflow_control':
      return performWorkflowControl(context, action);
    case 'link_repo':
      return performLinkRepo(context, action);
    case 'github_read':
      return Promise.resolve({
        message: action.repo
          ? `The agent can copy ${action.repo} to read it in this chat.`
          : 'The agent can search your GitHub repositories in this chat.',
        url: null,
      });
    case 'clone_repo':
      return performCloneRepo(context, action);
  }
}
