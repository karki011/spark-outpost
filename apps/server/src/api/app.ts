import { campMemoryRoutes } from './camp-memory-routes.ts';
import { agentConnectorRoutes } from './agent-connector-routes.ts';
import {
  appContentSecurityPolicy,
  artifactOrigin,
  type PushTestResult,
} from '@spark-outpost/contracts';
import express, { type NextFunction, type Request, type Response } from 'express';
import { agentConfigRoutes } from './agent-config-routes.ts';
import { analyticsRoutes } from './analytics-routes.ts';
import type { AppEventFeed } from './app-events.ts';
import { approvalRoutes } from './approval-routes.ts';
import { attentionRoutes } from './attention-routes.ts';
import { backgroundTaskRoutes } from './background-task-routes.ts';
import { sparkRulesRoutes } from './spark-rules-routes.ts';
import { adoptPullRoutes } from './adopt-pull-routes.ts';
import { attachmentRoutes } from './attachment-routes.ts';
import { chatFileRoutes } from './chat-file-routes.ts';
import { artifactRoutes } from '../artifacts/routes.ts';
import { jsonBody } from './json-body.ts';
import { compressRemoteJson } from './json-compression.ts';
import { auditRoutes } from './audit-routes.ts';
import { chatShareRoutes, type ChatShareRouteDeps } from './chat-share-routes.ts';
import { chatTicketRoutes, ticketMentionWarmer } from './chat-ticket-routes.ts';
import { chatSettingsRoutes, type ChatSettingsDeps } from './chat-settings-routes.ts';
import { chatWorkspaceRoutes, type ChatWorkspaceDeps } from './chat-workspace-routes.ts';
import { aboutMeRoutes } from './about-me-routes.ts';
import { memoryHistoryRoutes } from './memory-history-routes.ts';
import { memoryLearningRoutes } from './memory-learning-routes.ts';
import { memorySuggestionRoutes } from './memory-suggestion-routes.ts';
import { memorySuggestedRoutes } from './memory-suggested-routes.ts';
import { memoryRoutes } from './memory-routes.ts';
import { companionRoutes } from './companion-routes.ts';
import { polishRoutes, type PolishRouteDeps } from '../composer-polish/polish-routes.ts';
import { phraseRoutes } from '../composer-suggest/phrase-routes.ts';
import {
  conversationActionRoutes,
  type ConversationActionDeps,
} from './conversation-action-routes.ts';
import { diagnosticsRoutes, type DiagnosticsPlaces } from './diagnostics-routes.ts';
import { homeRoutes } from './home-routes.ts';
import { interruptionRoutes } from './interruption-routes.ts';
import { mapRoutes } from './map-routes.ts';
import { mcpRoutes, type McpRouteDeps } from './mcp-routes.ts';
import { setupDraftRoutes } from './setup-draft-routes.ts';
import { modelCardRoutes } from './model-card-routes.ts';
import { outcomeRoutes, type OutcomeRouteDeps } from './outcome-routes.ts';
import { projectCloneRoutes, type CloneRouteDeps } from './project-clone-routes.ts';
import { projectRoutes } from './project-routes.ts';
import { resetRoutes } from './reset-routes.ts';
import { apiRoutes, statusForError, type RouteDeps } from './routes.ts';
import { localRequestGuard, requireLaunchToken } from './security.ts';
import { remoteAccessParts } from '../remote/access.ts';
import { linkRemoteSparks } from '../remote-sparks/bridge.ts';
import { remoteSparkRoutes, type RemoteSparkRouteDeps } from '../remote-sparks/routes.ts';
import { setupRoutes, type SetupDeps } from './setup-routes.ts';
import { prFollowUpRoutes } from './pr-follow-up-routes.ts';
import { shipRoutes, type ShipRouteDeps } from './ship-routes.ts';
import { githubReviewRoutes, type GithubReviewRouteDeps } from './github-review-routes.ts';
import { previewRoutes } from './preview-routes.ts';
import { signInRoutes } from './sign-in-routes.ts';
import { taskChangeRoutes } from './task-change-routes.ts';
import { taskRoutes } from './task-routes.ts';
import { userPluginRoutes } from './user-plugin-routes.ts';
import { queueRoutes } from './queue-routes.ts';
import { sparkPauseRoutes } from './spark-pause-routes.ts';
import { slackcliRoutes, type SlackcliRouteDeps } from './slackcli-routes.ts';
import { browserHistoryRoutes } from './browser-history-routes.ts';
import { calendarRoutes } from '../calendar/routes.ts';
import { zoomRoutes } from '../zoom/routes.ts';
import type { ZoomService } from '../zoom/service.ts';
import type { CalendarHost } from '../calendar/host-client.ts';
import { meetingRoutes } from '../meetings/routes.ts';
import { meetingShareRoutes } from '../meetings/share-routes.ts';
import { createMeetingService, type MeetingService } from '../meetings/service.ts';
import type { GoogleSource } from '../calendar/google/source.ts';
import type { MicrosoftSource } from '../calendar/microsoft/source.ts';
import { teammateRoutes } from './teammate-routes.ts';
import { workflowRoutes } from '../crew-flows/routes.ts';
import { scheduleRoutes } from '../crew-flows/schedule-routes.ts';
import { triggerRoutes } from '../crew-flows/trigger-routes.ts';
import { presenceRoutes, type PresenceRouteDeps } from '../remote/presence-routes.ts';
import { ticketRoutes, type TicketRouteDeps } from './ticket-routes.ts';
import { webApp } from './web-app.ts';
import type { ActiveWork } from '../diagnostics/event-loop-lag.ts';
import { terminalRoutes } from '../terminal/routes.ts';
import type { TerminalSessions } from '../terminal/sessions.ts';
import type { PreviewServers } from '../preview/servers.ts';
import { agentTerminalRoutes } from '../terminal/agent-terminal-routes.ts';
import { chatPortRoutes, type ChatPortRouteDeps } from '../terminal/chat-port-routes.ts';
import type { AgentTerminals } from '../terminal/agent-terminals.ts';
import type { NativeRuntime } from '../terminal/native-runtime.ts';
import { nativeTerminalRoutes } from '../terminal/native-routes.ts';
import type { PushKeys } from '../remote/push-keys.ts';
import { threadRoutes } from './thread-routes.ts';
import { sparkRunRoutes } from './spark-run-routes.ts';
import { hostedRunRoutes } from './hosted-run-routes.ts';
import { hostedProviderRoutes } from './hosted-provider-routes.ts';
import type { HostedRunSettings } from '../hosted/run-settings.ts';
import type { CloneRepository } from '../hosted/repo-projects.ts';
import { artifactShareRoutes } from '../artifacts/share-routes.ts';
import type { ShareService } from '../artifacts/share-service.ts';
import { cloudflareRoutes, type CloudflareRouteDeps } from '../cloudflare/routes.ts';
import type { HostedAccess } from '../hosted/access.ts';
import { hostedGuard } from '../hosted/guard.ts';
import { agentRunRoutes } from '../hosted/agent-runs/routes.ts';
import { agentTokenRoutes } from '../hosted/agent-tokens/routes.ts';
import { hostedRoutes } from '../hosted/routes.ts';
import { hostedAppRoutes } from '../hosted/app-sign-in-routes.ts';
import { hostedSparkRoutes } from '../hosted-sparks/routes.ts';
import { customAgentRoutes, type CustomAgentRouteDeps } from '../custom-agents/routes.ts';
import { cloudChatRoutes } from '../cloud-chats/routes.ts';
import type { CloudStartTiming } from '../cloud-chats/starts.ts';
import type { HostedSparks } from '../hosted-sparks/service.ts';

export interface AppOptions
  extends
    RouteDeps,
    SetupDeps,
    ShipRouteDeps,
    TicketRouteDeps,
    PresenceRouteDeps,
    ChatSettingsDeps,
    Pick<ChatWorkspaceDeps, 'openFolder'>,
    Pick<OutcomeRouteDeps, 'outcomeSampleRate'>,
    Pick<McpRouteDeps, 'probeMcp' | 'mcpOAuth'>,
    Pick<
      ConversationActionDeps,
      'deleteSettleMs' | 'chatFolders' | 'researchCopies' | 'sweepShares'
    >,
    Pick<CloneRouteDeps, 'clones' | 'cloneTest' | 'reservedFolders'>,
    Pick<ChatShareRouteDeps, 'linkScheme'>,
    ChatPortRouteDeps,
    Pick<GithubReviewRouteDeps, 'nudgeReviews'>,
    Pick<RemoteSparkRouteDeps, 'remoteSparkPort' | 'thisMacName'>,
    Pick<CustomAgentRouteDeps, 'acpRegistry' | 'agentInstalls' | 'fetchIcon'>,
    PolishRouteDeps,
    SlackcliRouteDeps,
    Pick<
      CloudflareRouteDeps,
      'cloudflareCheck' | 'cloudflareClient' | 'cloudflareSetup' | 'tunnelRunner' | 'cloudflareBoot'
    > {
  terminals: TerminalSessions;
  pilotMac?: boolean;
  nativeTerminals?: NativeRuntime;
  previews: PreviewServers;
  agentTerminals: AgentTerminals;
  appEvents: AppEventFeed;
  artifactOriginDown?: boolean;
  shareService?: ShareService | null;
  port: number;
  allowedOrigins: readonly string[];
  apiToken: string;
  webRoot?: string;
  pushKeys?: PushKeys;
  pushTest?: (deviceId: string) => Promise<PushTestResult>;
  calendarHost?: CalendarHost | null;
  googleCalendar?: GoogleSource | null;
  zoom?: ZoomService | null;
  microsoftCalendar?: MicrosoftSource | null;
  meetings?: MeetingService;
  pairingAttemptsPerMinute?: number;
  diagnostics?: DiagnosticsPlaces;
  activeWork?: ActiveWork;
  hosted?: HostedAccess | null;
  hostedSparks?: HostedSparks | null;
  hostedSparkLoopback?: boolean;
  cloudChatStart?: CloudStartTiming;
  hostedRuns?: {
    settings: HostedRunSettings;
    cloneRoot: string;
    cloneRepository?: CloneRepository;
    cloneDeadlineMs?: number;
  };
}

function trackRequests(work: ActiveWork) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.headers.accept?.includes('text/event-stream')) {
      res.once('close', work.begin(`${req.method} ${req.path}`));
    }
    next();
  };
}

export function createAppParts(options: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  if (options.activeWork) app.use(trackRequests(options.activeWork));
  const remote = remoteAccessParts(options);
  app.use(
    options.hosted
      ? hostedGuard({ db: options.db, workspaceId: options.workspaceId, hosted: options.hosted })
      : remote.guard([
          localRequestGuard(options.port, options.allowedOrigins),
          requireLaunchToken(options.apiToken),
        ]),
  );
  app.use(compressRemoteJson());
  const web = options.webRoot
    ? webApp(options.webRoot, appContentSecurityPolicy(artifactOrigin(options.port)), {
        hosted: Boolean(options.hosted),
      })
    : null;
  if (web) app.use(web.files);
  app.use('/api', attachmentRoutes(options));
  app.use('/api', chatFileRoutes(options));
  app.use('/api', artifactRoutes(options));
  app.use(jsonBody());
  app.use(remote.bodyGuard);
  app.use('/api', remote.routes);
  app.use('/api', hostedRoutes(options));
  app.use('/api', hostedAppRoutes(options));
  app.get('/api/events', (req, res) => options.appEvents.subscribe(req, res));
  app.use('/api', apiRoutes({ ...options, warmTicketMentions: ticketMentionWarmer(options) }));
  app.use('/api', setupRoutes(options));
  app.use('/api', chatSettingsRoutes(options));
  app.use('/api', chatWorkspaceRoutes(options));
  app.use('/api', conversationActionRoutes(options));
  app.use('/api', artifactShareRoutes(options));
  app.use('/api', meetingShareRoutes(options));
  app.use('/api', cloudflareRoutes(options));
  app.use('/api', interruptionRoutes(options));
  app.use('/api', chatShareRoutes(options));
  app.use('/api', projectRoutes(options));
  app.use('/api', projectCloneRoutes(options));
  app.use('/api', mapRoutes(options));
  app.use('/api', agentConfigRoutes(options));
  app.use('/api', userPluginRoutes(options));
  app.use('/api', mcpRoutes(options));
  app.use('/api', setupDraftRoutes(options));
  app.use('/api', auditRoutes(options));
  app.use('/api', taskRoutes(options));
  app.use('/api', queueRoutes(options));
  app.use('/api', sparkPauseRoutes(options));
  app.use('/api', slackcliRoutes(options));
  app.use('/api', browserHistoryRoutes(options));
  app.use('/api', calendarRoutes(options));
  app.use('/api', zoomRoutes(options));
  app.use(
    '/api',
    meetingRoutes({
      db: options.db,
      workspaceId: options.workspaceId,
      sweepShares: options.sweepShares,
      meetings:
        options.meetings ??
        createMeetingService({
          db: options.db,
          workspaceId: options.workspaceId,
          source: null,
          publish: (event) => options.appEvents.publish(event),
        }),
    }),
  );
  app.use('/api', threadRoutes(options));
  app.use('/api', sparkRunRoutes({ ...options, hostedMode: Boolean(options.hosted) }));
  if (options.hostedRuns) {
    app.use(
      '/api',
      hostedRunRoutes({
        ...options.hostedRuns,
        db: options.db,
        workspaceId: options.workspaceId,
        hostedMode: Boolean(options.hosted),
        secrets: options.secrets,
        fixedRunProvider: options.fixedRunProvider,
      }),
    );
    if (options.hosted) {
      const runDeps = {
        ...options.hostedRuns,
        db: options.db,
        workspaceId: options.workspaceId,
        hostedMode: true,
        secrets: options.secrets,
        fixedRunProvider: options.fixedRunProvider,
      };
      app.use('/api', agentTokenRoutes({ ...runDeps, settings: options.hostedRuns.settings }));
      app.use(
        '/api',
        agentRunRoutes({ ...runDeps, publicHost: options.hosted.settings.publicHost }),
      );
    }
    app.use(
      '/api',
      hostedProviderRoutes({
        db: options.db,
        workspaceId: options.workspaceId,
        hostedMode: Boolean(options.hosted),
        secrets: options.secrets,
      }),
    );
  }
  app.use('/api', taskChangeRoutes(options));
  app.use('/api', shipRoutes(options));
  app.use('/api', githubReviewRoutes(options));
  app.use('/api', prFollowUpRoutes(options));
  app.use('/api', ticketRoutes(options));
  app.use('/api', chatTicketRoutes(options));
  app.use('/api', presenceRoutes(options));
  app.use('/api', approvalRoutes(options));
  app.use('/api', attentionRoutes(options));
  app.use('/api', backgroundTaskRoutes(options));
  app.use('/api', sparkRulesRoutes(options));
  app.use('/api', adoptPullRoutes(options));
  app.use('/api', modelCardRoutes(options));
  app.use('/api', homeRoutes(options));
  app.use('/api', teammateRoutes(options));
  app.use('/api', workflowRoutes(options));
  app.use('/api', scheduleRoutes(options));
  app.use('/api', triggerRoutes(options));
  app.use('/api', companionRoutes(options));
  app.use('/api', aboutMeRoutes(options));
  app.use('/api', memoryRoutes(options));
  app.use('/api', memoryHistoryRoutes(options));
  app.use('/api', memorySuggestionRoutes(options));
  app.use('/api', memoryLearningRoutes(options));
  app.use('/api', campMemoryRoutes(options));
  app.use('/api', memorySuggestedRoutes(options));
  app.use('/api', polishRoutes(options));
  app.use('/api', phraseRoutes(options));
  app.use('/api', outcomeRoutes(options));
  app.use('/api', analyticsRoutes(options));
  app.use('/api', diagnosticsRoutes(options));
  app.use('/api', terminalRoutes(options));
  app.use('/api', nativeTerminalRoutes(options.nativeTerminals));
  app.use('/api', previewRoutes(options));
  app.use('/api', agentTerminalRoutes(options));
  app.use('/api', chatPortRoutes(options));
  app.use('/api', agentConnectorRoutes(options));
  app.use('/api', signInRoutes(options));
  const remoteSparks = linkRemoteSparks(options, options.remoteSparkPort ?? null);
  app.use('/api', remoteSparkRoutes(options, remoteSparks));
  app.use('/api', customAgentRoutes(options));
  app.use('/api', hostedSparkRoutes(options));
  app.use('/api', cloudChatRoutes(options));
  app.use(
    '/api',
    resetRoutes({
      ...options,
      afterReset: async () => {
        await remoteSparks.forgetAll();
        await options.agentInstalls?.sweep();
      },
      stopTerminals: async () => {
        await options.agentInstalls?.stop();
        await options.nativeTerminals?.stopAll();
        options.terminals.killAll();
        await options.previews.stopAll('reset');
        await options.agentTerminals.stopAll();
      },
    }),
  );
  if (web) app.use(web.page);
  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const { status, message } = statusForError(error);
    if (status === 500) console.error(error);
    if (res.headersSent) {
      res.end();
      return;
    }
    res.status(status).json({ error: message });
  });
  return { app, reconcileRemote: remote.reconcile };
}

export function createApp(options: AppOptions) {
  return createAppParts(options).app;
}
