import type {
  AgentCommand,
  AgentContent,
  AgentForm,
  AttachmentKind,
  AgentModeOption,
  ConfigOptionInfo,
  ConfigValues,
  FileFocus,
  PlanDocumentSource,
  LimitStatus,
  ModelFactsMap,
  PlanEntry,
  PlanWindowId,
  ProviderAccount,
  ProtocolDirection,
  RunMode,
  SparkSessionPrefs,
  TaskLinkSource,
  TokenUsage,
} from '@spark-outpost/contracts';
import type { RepoLaunch } from '../agent-config/launch.ts';
import type { UserPluginLaunch } from '../agent-config/user-plugins/launch.ts';
import type { UserMcpLaunch } from '../mcp/launch.ts';
import type { SparkScope } from '../spark-mcp/deps.ts';
import type { ApprovalRequest } from '../approvals/decide.ts';
import type { ObservedRail } from '../agents/acp/rail-watch.ts';
import type { TaskRecord } from '../agents/acp/task-records.ts';

export interface TurnAttachment {
  name: string;
  mediaType: string;
  kind: AttachmentKind;
  data: Buffer;
}

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
  attachments?: readonly TurnAttachment[];
}

export interface AgentSettings {
  method: 'cli' | 'api_key' | null;
  model: string | null;
  modelLabel: string | null;
  effort: string | null;
  mode?: string | null;
  options?: ConfigValues;
  avoidModels?: readonly string[];
}

export interface ModeRequests {
  subscribe(listener: (mode: string) => unknown): () => void;
  settled(): Promise<void>;
}

export interface TaskStopRequests {
  onMessage?(listener: (childId: string, text: string) => Promise<boolean>): () => void;
  subscribe(listener: (taskId: string) => Promise<void>): () => void;
}

export type ProviderMessage = string | { text: string; attachments: readonly TurnAttachment[] };

export type SteerOutcome = boolean | 'later' | 'overdue';

export interface SteerRequests {
  attach(
    send: (text: ProviderMessage, receipt?: SteerReceipt) => Promise<SteerOutcome>,
  ): () => void;
  cannotSteer?(): void;
}

export interface SteerReceipt {
  parkedOnly?: boolean;
  stored(late: boolean): void;
  prompted(): boolean;
  promptFailed(): void;
}

export interface TakenMessage {
  message: ProviderMessage;
  receipt?: SteerReceipt;
}

export interface TurnInbox {
  ended?(): void;
  take(): Promise<TakenMessage | null>;
}

export interface StoredSession {
  sessionId: string;
  cwd: string;
  additionalDirectories: readonly string[];
  commands?: readonly string[];
  anyFolder?: boolean;
  title?: string;
  promptHash?: string;
}

export interface MissedMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface SessionTarget {
  workdir: string | null;
  resume: StoredSession | null;
  freshReason: string | null;
  followUp?: string;
  skipsInstructionsNote?: boolean;
  interrupted?: boolean;
  handoff?: string;
  missed?: readonly MissedMessage[];
}

export interface LiveTurn {
  conversationId: string;
  continuation?: boolean;
}

export interface ProviderTurn {
  acpV2?: boolean;
  prompt: string;
  pilotPrevious?: string | null;
  live?: LiveTurn;
  attachments?: readonly TurnAttachment[];
  history: ConversationTurn[];
  settings: AgentSettings;
  acpAgentId?: string | null;
  projectRoots?: readonly string[];
  chatFolder?: boolean;
  signal: AbortSignal;
  observe?: (output: ProviderOutput) => void;
  audit?: ProtocolObserver;
  mode?: RunMode;
  changesProject?: boolean;
  publishes?: boolean;
  stepEdits?: boolean;
  sparkWork?: boolean;
  planning?: boolean;
  plansFirst?: boolean;
  modeRequests?: ModeRequests;
  taskStops?: TaskStopRequests;
  steering?: SteerRequests;
  inbox?: TurnInbox;
  approvals?: PermissionGate;
  questions?: QuestionGate;
  askTitle?: boolean;
  sessionTitle?: string;
  session?: SessionTarget;
  preamble?: string;
  turnPreamble?: string;
  repo?: RepoLaunch;
  userPlugins?: readonly UserPluginLaunch[];
  userMcp?: readonly UserMcpLaunch[];
  spark?: SparkSessionPrefs;
  sparkScope?: SparkScope;
  clock?: { mark(phase: string): void; negotiated?(version: 1 | 2): void };
}

export type MessagePhase = 'commentary' | 'final';

export type GateAnswer =
  | {
      outcome: 'selected';
      optionId: string;
      allowed: boolean;
      note: string;
      approvalId?: string;
      denial?: string;
      quiet?: boolean;
    }
  | { outcome: 'cancelled'; note: string };

export function isQuiet(answer: GateAnswer): boolean {
  return answer.outcome === 'selected' && answer.quiet === true;
}

export interface PermissionGate {
  review(request: ApprovalRequest, signal: AbortSignal): Promise<GateAnswer>;
  readable?: readonly string[];
  refused?: (what: string, reason: string) => Promise<void>;
}

export interface AgentQuestion {
  toolCallId: string;
  rpcId: string | null;
  agent: string;
  form: AgentForm;
}

export type QuestionReply =
  { action: 'accept'; content: AgentContent } | { action: 'decline' } | { action: 'cancel' };

export interface AddressAsk {
  toolCallId: string;
  rpcId: string | null;
  agent: string;
  url: string;
  message: string;
  secretFiles: readonly string[];
}

export type AddressReply = 'accept' | 'decline' | 'cancel';

export interface QuestionGate {
  ask(
    question: AgentQuestion,
    signal: AbortSignal,
    agentCancel: AbortSignal,
  ): Promise<QuestionReply>;
  open(ask: AddressAsk, signal: AbortSignal, agentCancel: AbortSignal): Promise<AddressReply>;
}

export interface AuditMarks {
  unreviewed?: boolean;
}

export interface ProtocolObserver {
  message(direction: ProtocolDirection, message: unknown, marks?: AuditMarks): void;
  stderr(chunk: string): void;
}

export interface CapabilityChoice {
  id: string;
  label: string;
  description: string | null;
  legacy?: string;
}

export interface ReportedModelAccess {
  reported: boolean;
  unlisted: string[];
  account?: ProviderAccount | null;
}

export interface FastOffer {
  model: string;
  offered: boolean;
}

export interface ProviderCapabilityReport {
  access?: ReportedModelAccess;
  fast?: FastOffer[];
  models: CapabilityChoice[];
  efforts: CapabilityChoice[];
  defaultModel: string | null;
  modes?: AgentModeOption[];
  defaultMode?: string | null;
  options?: ConfigOptionInfo[];
  facts?: ModelFactsMap;
}

export type UsageReadings = 'start_and_end' | 'end';

export interface PlanReading {
  window: PlanWindowId;
  used: number;
  resetsAt: Date;
  limited: boolean;
}

export interface ExtraUsageReading {
  status: LimitStatus;
  inUse: boolean;
  disabledReason: string | null;
  limitScope: string | null;
  resetsAt: Date | null;
}

export interface PlanReport {
  windows: PlanReading[];
  extraUsage: ExtraUsageReading | null;
}

export interface SubagentReportedUsage {
  tokens?: number | undefined;
  toolUses?: number | undefined;
  durationMs?: number | undefined;
  turns?: number | undefined;
  model?: string | undefined;
  effort?: string | undefined;
  input?: number | undefined;
  cachedRead?: number | undefined;
  output?: number | undefined;
  costUsd?: number | undefined;
}

export interface SubagentReported {
  usage?: SubagentReportedUsage;
  files?: string[];
  commands?: string[];
  message?: string;
  summary?: string;
}

export interface RequestUsage {
  key: string;
  model: string;
  input: number;
  output: number;
  cachedRead: number;
  cachedWrite: number;
  buckets: { short: number; long: number } | null;
}

export type ProviderDiff =
  { path: string; oldText: string | null; newText: string } | { path: string; withheld: true };

export type ProviderOutput =
  | {
      kind: 'step_started';
      name: string;
      tool?: boolean;
      toolKind?: string;
      toolName?: string;
      target?: string;
      path?: string;
      callout?: string;
      subagent?: string;
      waits?: boolean;
    }
  | {
      kind: 'step_finished';
      name: string;
      tool?: boolean;
      failed?: boolean;
      toolKind?: string;
      toolName?: string;
      target?: string;
      path?: string;
      callout?: string;
      diffs?: ProviderDiff[];
      subagent?: string;
      waits?: boolean;
      leftRunning?: boolean;
    }
  | { kind: 'step_left_running' }
  | ({ kind: 'file_focus' } & FileFocus)
  | {
      kind: 'text_delta';
      delta: string;
      phase?: MessagePhase;
      newMessage?: boolean;
      replace?: boolean;
      messageId?: string;
    }
  | { kind: 'message_ended' }
  | { kind: 'prompt_sent'; agent: string }
  | { kind: 'thought_delta'; delta: string; messageId?: string; replace?: boolean }
  | { kind: 'tool_started'; id: string; name: string; subagent?: string }
  | {
      kind: 'subagent_started';
      id: string;
      parentId: string | null;
      name: string;
      task: string;
      canStop?: boolean;
    }
  | { kind: 'subagent_finished'; id: string; state: 'done' | 'failed' | 'cancelled' }
  | { kind: 'subagent_report'; id: string; report: SubagentReported }
  | {
      kind: 'background_work';
      agents: number;
      tasks: number;
      names: string[];
      wakesAt?: number;
    }
  | { kind: 'main_agent'; working: boolean }
  | { kind: 'background_task'; task: TaskRecord }
  | { kind: 'tool_input'; id: string; input: unknown; secret: boolean }
  | { kind: 'tool_result'; id: string; output: unknown; secret: boolean }
  | { kind: 'capabilities'; report: ProviderCapabilityReport }
  | { kind: 'agent_info'; name: string; version: string }
  | {
      kind: 'usage';
      contextUsed: number;
      contextSize: number | null;
      costUsd: number | null;
      readings?: UsageReadings;
      model?: string;
      provisionalWindow?: boolean;
    }
  | { kind: 'tokens'; tokens: TokenUsage }
  | { kind: 'request_usage'; request: RequestUsage }
  | ({ kind: 'plan_limits' } & PlanReport)
  | {
      kind: 'session_settings';
      model: string | null;
      effort: string | null;
      mode: string | null;
      options?: ConfigValues;
    }
  | { kind: 'plan'; entries: PlanEntry[] }
  | { kind: 'session_title'; title: string }
  | { kind: 'plan_proposed'; plan: string; toolCallId: string; source: PlanDocumentSource }
  | { kind: 'plan_draft'; plan: string }
  | { kind: 'plan_file_changed'; path: string }
  | {
      kind: 'session';
      sessionId: string;
      cwd: string;
      additionalDirectories: string[];
      continued: boolean;
      freshReason: string | null;
      live?: boolean;
      title?: string;
      promptHash?: string;
    }
  | {
      kind: 'link';
      url: string;
      title: string;
      source: Exclude<TaskLinkSource, 'user'>;
      head?: string;
    }
  | { kind: 'artifact_link'; conversationId: string; artifactId: string }
  | { kind: 'commands'; commands: AgentCommand[] }
  | { kind: 'compacted'; compactionId: string; told?: boolean }
  | { kind: 'instructions'; files: string[] }
  | { kind: 'rail_flag'; flag: ObservedRail }
  | { kind: 'secret_read'; paths: string[] }
  | { kind: 'web_read'; labels: string[] }
  | {
      kind: 'command_started';
      id: string;
      command: string;
      description?: string | null;
      cwd: string | null;
      live: boolean;
      subagent?: string;
    }
  | { kind: 'command_output'; id: string; data: string; replace?: boolean }
  | { kind: 'command_described'; id: string; description: string }
  | {
      kind: 'command_finished';
      id: string;
      failed: boolean;
      blocked?: boolean;
      exitCode: number | null;
    }
  | { kind: 'account'; account: ProviderAccount };

export interface LiveSessions {
  currentPilot?(): string | undefined;
  discardPilot?(runId: string): Promise<void>;
  onCycle(listener: (conversationId: string) => void): () => void;
  waiting(): string[];
  conversations(): string[];
  workdirs(): string[];
  close(conversationId: string): Promise<void>;
  closeAll(): Promise<void>;
}

export interface Provider {
  readonly name: string;
  run(turn: ProviderTurn): AsyncIterable<ProviderOutput>;
  readonly sessions?: LiveSessions;
}

export class ProviderError extends Error {
  readonly details: string | null;

  constructor(message: string, details: string | null = null) {
    super(message);
    this.details = details;
  }
}

export class UsageLimitError extends ProviderError {
  readonly agentName: string;

  constructor(
    agentName: string,
    message: string,
    details: string | null,
    readonly quota = true,
  ) {
    super(message, details);
    this.agentName = agentName;
  }
}

export class ModelRejectedError extends ProviderError {
  readonly model: string | null;

  constructor(agentName: string, model: string | null, details: string | null) {
    super(
      `${agentName} can't use this model with your sign-in. Pick another model in Settings > AI providers > Models.`,
      details,
    );
    this.model = model;
  }
}
