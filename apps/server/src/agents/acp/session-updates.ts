import type {
  SessionConfigOption,
  SessionUpdate,
  ToolCallContent,
} from '@agentclientprotocol/sdk/unstable';
import { STEP_END_PREFIXES, awaitsCalloutInput, calloutTarget } from '@spark-outpost/contracts';
import { isMcpToolName, type ConfigValues } from '@spark-outpost/contracts';
import type { StepEnd } from '@spark-outpost/contracts';
import { createLateThoughts } from './late-thoughts.ts';
import { planEntries } from './plan-entries.ts';
import type { ProviderDiff, ProviderOutput } from '../../providers/provider.ts';
import { currentValue } from './session-config.ts';
import { currentValues } from './capabilities.ts';
import { findPullRequests } from '../../tasks/pr-links.ts';
import { agentCommands } from './slash-commands.ts';
import { objectFields } from './object-fields.ts';
import { exitPlanText, isPlanFile, planFileText } from '../../plans/plan-mode.ts';
import { shortWindowNote } from './long-context.ts';
import { planOutputs, usageOutputs } from './plan-limits.ts';
import { createFocusTracker } from './file-focus.ts';
import { finishedToolDiffs, newToolDiffs, noteToolDiffs, type ToolDiffs } from './tool-diffs.ts';
import { messageEnd, messagePhase } from './message-phase.ts';
import { messageText, noticeLabel, toolTexts, type LinkSource } from './session-update-text.ts';
import { artifactLinks } from './artifact-links.ts';
import { COMPACTED_LINE, compactionOutputs, createCompactionLines } from './compaction-lines.ts';
import {
  awaitsAddress,
  describeTool,
  opensPullRequest,
  pullRequestHead,
  toolEnd,
  toolNameOf,
  toolPath,
  toolTarget,
} from './tool-titles.ts';

export const THINKING_STEP = 'Thinking';

export interface AgentFailure {
  category: string;
  title: string;
}

export interface UpdateMapper {
  map(update: SessionUpdate): ProviderOutput[];
  failure(): AgentFailure | null;
  stalled(): AgentFailure | null;
  stopped(meta: unknown): void;
  repliedWithText(): boolean;
  didWork(): boolean;
  trackSettings(settings: TrackedSettings, policy: ModePolicy): void;
  unsafeModeChange(): string | null;
  currentMode(): string | null;
  shownPlan(): string | null;
  note(name: string): ProviderOutput[];
  clientAction(name: string): ProviderOutput[];
  finish(cancelled?: boolean, liveTools?: ReadonlySet<string> | null): ProviderOutput[];
}

export interface TrackedSettings {
  model: string | null;
  effort: string | null;
  mode: string | null;
  values: ConfigValues;
}

export interface ModePolicy {
  fastOption?: string | undefined;
  allowed(mode: string): boolean;
  name(mode: string): string;
}

type SessionSettingsOutput = Extract<ProviderOutput, { kind: 'session_settings' }>;

function settingsFrom(
  options: readonly SessionConfigOption[],
  previous: TrackedSettings,
  fastOption?: string,
): TrackedSettings {
  return {
    model: currentValue(options, 'model') ?? previous.model,
    effort: currentValue(options, 'thought_level') ?? previous.effort,
    mode: currentValue(options, 'mode') ?? previous.mode,
    values: { ...previous.values, ...currentValues(options, fastOption) },
  };
}

const sameValues = (a: ConfigValues, b: ConfigValues) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([key, value]) => b[key] === value);

interface ReportedFailure extends AgentFailure {
  severity: string;
}

export function sessionFailure(meta: unknown): ReportedFailure | null {
  const failure = objectFields(
    objectFields(objectFields(objectFields(meta).jetbrains).air).sessionFailure,
  );
  const { severity, title, category } = failure;
  if (typeof severity !== 'string' || typeof title !== 'string') return null;
  return { severity, title, category: typeof category === 'string' ? category : 'provider_error' };
}

const PROVIDER_ISSUES = new Set([
  'limit',
  'access',
  'connection',
  'rate_limited',
  'auth_required',
  'transport_lost',
]);

interface OpenTool {
  name: string;
  kind: string | null;
  toolName: string | null;
  target: string | null;
  path: string | null;
  callout: string | null;
  awaitsInput: boolean;
  opensPr: boolean;
  head: string | null;
  shown: boolean;
  changes: ToolDiffs;
}

function stepOf(
  kind: 'step_started' | 'step_finished',
  open: OpenTool,
  diffs: ProviderDiff[] = [],
): ProviderOutput {
  return {
    kind,
    name: open.name,
    tool: true,
    ...(open.kind ? { toolKind: open.kind } : {}),
    ...(open.toolName ? { toolName: open.toolName } : {}),
    ...(open.target ? { target: open.target } : {}),
    ...(open.path ? { path: open.path } : {}),
    ...(open.callout ? { callout: open.callout } : {}),
    ...(diffs.length > 0 ? { diffs } : {}),
  };
}

type ToolCallUpdate = Extract<SessionUpdate, { sessionUpdate: 'tool_call_update' }>;

const noteSteps = (name: string, tool = false): ProviderOutput[] => [
  tool ? { kind: 'step_started', name, tool } : { kind: 'step_started', name },
  { kind: 'step_finished', name },
];

export function createUpdateMapper(agentName = 'The agent', checksWindow = false): UpdateMapper {
  const openTools = new Map<string, OpenTool>();
  const focus = createFocusTracker();
  const compactionLine = createCompactionLines();
  const seenLinks = new Set<string>();
  let thinking = false;
  let lastMessageId: string | null = null;
  let wroteText = false;
  const late = createLateThoughts();
  let worked = false;
  let failure: AgentFailure | null = null;
  let warned: AgentFailure | null = null;
  let tracked: TrackedSettings | null = null;
  let policy: ModePolicy | null = null;
  let unsafeMode: string | null = null;
  let plan: string | null = null;
  let draft: string | null = null;
  let windowNoted = false;

  const rememberPlan = (
    kind: string | null | undefined,
    rawInput: unknown,
    content: unknown,
  ): ProviderOutput[] => {
    const items = Array.isArray(content) ? (content as ToolCallContent[]) : null;
    const written = planFileText(rawInput);
    plan = exitPlanText(kind, rawInput, items) ?? written ?? plan;
    if (written === null || written === draft) return [];
    draft = written;
    return [{ kind: 'plan_draft', plan: written }];
  };

  const stopThinking = (): ProviderOutput[] => {
    if (!thinking) return [];
    thinking = false;
    return [{ kind: 'step_finished', name: THINKING_STEP }];
  };

  const finishTool = (id: string, end?: StepEnd): ProviderOutput[] => {
    const failed = end === 'failed';
    const open = openTools.get(id);
    if (open === undefined) return [];
    openTools.delete(id);
    focus.done(id);
    const finished = stepOf('step_finished', open, end ? [] : finishedToolDiffs(open.changes));
    const outputs = [
      ...(open.shown ? [] : [stepOf('step_started', open)]),
      failed && finished.kind === 'step_finished' ? { ...finished, failed } : finished,
    ];
    if (end) outputs.push(...noteSteps(STEP_END_PREFIXES[end] + open.name));
    else if (open.kind === 'edit' && isPlanFile(open.path)) {
      outputs.push({ kind: 'plan_file_changed', path: open.path });
    }
    return outputs;
  };

  const reveal = (update: ToolCallUpdate): ProviderOutput[] => {
    const open = openTools.get(update.toolCallId);
    if (!open || open.shown || open.awaitsInput) return [];
    const kind = update.kind ?? open.kind;
    if (awaitsAddress(update.title ?? open.name, kind)) return [];
    if (update.title) open.name = describeTool(update.title, kind, update.rawInput);
    open.shown = true;
    return [stepOf('step_started', open)];
  };

  const retarget = (update: ToolCallUpdate) => {
    const open = openTools.get(update.toolCallId);
    if (!open) return;
    open.opensPr ||= opensPullRequest(update.title, update.rawInput);
    open.head = pullRequestHead(update.rawInput) ?? open.head;
    open.toolName = toolNameOf(update) ?? open.toolName;
    const title = update.title
      ? describeTool(update.title, update.kind ?? open.kind, update.rawInput)
      : null;
    open.path = toolPath(update.locations, update.rawInput) ?? open.path;
    open.callout = calloutTarget(open.toolName, update.title, update.rawInput) ?? open.callout;
    if (update.rawInput !== undefined) {
      open.awaitsInput = awaitsCalloutInput(open.toolName, update.rawInput);
    }
    open.target =
      toolTarget(update.locations, update.rawInput) ??
      (title && title !== open.name ? title : open.target);
  };

  const note = (name: string): ProviderOutput[] => [...stopThinking(), ...noteSteps(name)];

  const settingsOutput = (settings: TrackedSettings): SessionSettingsOutput => ({
    kind: 'session_settings',
    model: settings.model,
    effort: settings.effort,
    mode: settings.mode,
    options: settings.values,
  });

  const changeSettings = (next: TrackedSettings): ProviderOutput[] => {
    if (!tracked || !policy) return [];
    const previous = tracked;
    const modeChanged = next.mode !== null && next.mode !== previous.mode;
    if (modeChanged && next.mode === unsafeMode) return [];
    if (modeChanged && !policy.allowed(next.mode!)) {
      unsafeMode = next.mode;
      return note(`Warning: ${agentName} switched to ${policy.name(next.mode!)} mode`);
    }
    const changed =
      modeChanged ||
      next.model !== previous.model ||
      next.effort !== previous.effort ||
      !sameValues(next.values, previous.values);
    if (!changed) return [];
    tracked = next;
    const shown = modeChanged
      ? note(`${agentName} switched to ${policy.name(next.mode!)} mode`)
      : [];
    return [...shown, settingsOutput(next)];
  };

  const links = (texts: readonly [string, LinkSource][]): ProviderOutput[] =>
    texts.flatMap(([text, source]) =>
      findPullRequests(text).flatMap(({ url, title }): ProviderOutput[] => {
        if (seenLinks.has(url)) return [];
        seenLinks.add(url);
        return [{ kind: 'link', url, title, source }];
      }),
    );

  const openedLink = (id: string, texts: readonly [string, LinkSource][]): ProviderOutput[] => {
    const open = openTools.get(id);
    if (!open?.opensPr) return [];
    const found = links(texts);
    const only = found.length === 1 ? found[0]! : null;
    if (only?.kind === 'link' && open.head) return [{ ...only, head: open.head }];
    return found;
  };

  const progressed = (update: SessionUpdate) => {
    if (update.sessionUpdate === 'tool_call') warned = null;
    if (update.sessionUpdate === 'agent_message_chunk' && messageText(update.content) !== '') {
      warned = null;
    }
  };

  return {
    map(update) {
      progressed(update);
      switch (update.sessionUpdate) {
        case 'agent_thought_chunk': {
          if (late.is(update.messageId)) return [];
          const text = update.content.type === 'text' ? update.content.text : '';
          const replace = update._meta?.sparkV2Replace === true;
          const thought: ProviderOutput[] = [];
          if (text || replace)
            thought.push({
              kind: 'thought_delta',
              delta: text,
              ...(update.messageId ? { messageId: update.messageId } : {}),
              ...(replace ? { replace: true } : {}),
            });
          if (thinking) return thought;
          thinking = true;
          return [{ kind: 'step_started', name: THINKING_STEP }, ...thought];
        }
        case 'agent_message_chunk': {
          const linked = [
            ...artifactLinks(update.content),
            ...(update.content.type === 'resource_link'
              ? links([[update.content.uri, 'resource_link']])
              : []),
          ];
          const chunk = messageText(update.content);
          const replace = update._meta?.sparkV2Replace === true;
          const end = messageEnd(update._meta);
          if (chunk === '' && !replace) return [...stopThinking(), ...linked, ...end];
          const messageId = update.messageId ?? null;
          const separator =
            !replace &&
            wroteText &&
            messageId !== null &&
            lastMessageId !== null &&
            messageId !== lastMessageId
              ? '\n\n'
              : '';
          if (!replace) lastMessageId = messageId ?? lastMessageId;
          wroteText = true;
          late.wrote(messageId);
          const next = separator ? { newMessage: true } : {};
          const said = {
            kind: 'text_delta',
            delta: separator + chunk,
            ...(replace ? { replace: true } : {}),
            ...next,
            ...(messageId ? { messageId } : {}),
          } as const;
          return [...stopThinking(), ...linked, { ...said, ...messagePhase(update._meta) }, ...end];
        }
        case 'tool_call': {
          late.wrote(null);
          const drafted = rememberPlan(update.kind, update.rawInput, update.content);
          const outputs = [...stopThinking(), ...finishTool(update.toolCallId), ...drafted];
          const name = describeTool(update.title, update.kind, update.rawInput);
          worked = true;
          const toolName = toolNameOf(update);
          const awaitsInput = awaitsCalloutInput(toolName, update.rawInput);
          const opened: OpenTool = {
            name,
            kind: isMcpToolName(toolName ?? update.title) ? 'other' : (update.kind ?? null),
            toolName,
            target: toolTarget(update.locations, update.rawInput),
            path: toolPath(update.locations, update.rawInput),
            callout: calloutTarget(toolName, update.title, update.rawInput),
            awaitsInput,
            opensPr: opensPullRequest(update.title, update.rawInput),
            head: pullRequestHead(update.rawInput),
            shown: !awaitsAddress(update.title, update.kind) && !awaitsInput,
            changes: newToolDiffs(),
          };
          noteToolDiffs(opened.changes, update);
          openTools.set(update.toolCallId, opened);
          outputs.push(
            ...focus.see(
              update.toolCallId,
              update.kind,
              update.locations,
              update.rawInput,
              update.content,
            ),
          );
          if (opened.shown) outputs.push(stepOf('step_started', opened));
          outputs.push(
            ...openedLink(update.toolCallId, toolTexts(update.content, update.rawOutput)),
          );
          if (update.status === 'completed' || update.status === 'failed') {
            outputs.push(...finishTool(update.toolCallId, toolEnd(update)));
          }
          return outputs;
        }
        case 'tool_call_update': {
          const drafted = rememberPlan(
            update.kind ?? openTools.get(update.toolCallId)?.kind,
            update.rawInput,
            update.content,
          );
          retarget(update);
          const open = openTools.get(update.toolCallId);
          if (open) noteToolDiffs(open.changes, update);
          const linked = [
            ...drafted,
            ...reveal(update),
            ...(open
              ? focus.see(
                  update.toolCallId,
                  update.kind ?? open.kind,
                  update.locations,
                  update.rawInput,
                  update.content,
                )
              : []),
            ...openedLink(update.toolCallId, toolTexts(update.content, update.rawOutput)),
            ...artifactLinks(update.content),
          ];
          if (update.status === 'completed' || update.status === 'failed') {
            return [...linked, ...finishTool(update.toolCallId, toolEnd(update))];
          }
          return linked;
        }
        case 'plan':
          return [...stopThinking(), { kind: 'plan', entries: planEntries(update.entries) }];
        case 'current_mode_update':
          return tracked ? changeSettings({ ...tracked, mode: update.currentModeId }) : [];
        case 'config_option_update':
          return tracked
            ? changeSettings(settingsFrom(update.configOptions, tracked, policy?.fastOption))
            : [];
        case 'session_info_update': {
          const reported = sessionFailure(update._meta);
          const titled: ProviderOutput[] = update.title
            ? [{ kind: 'session_title', title: update.title }]
            : [];
          if (!reported) return [...titled, ...planOutputs(update._meta)];
          if (reported.severity === 'error') {
            failure = { category: reported.category, title: reported.title };
            return [];
          }
          if (PROVIDER_ISSUES.has(reported.category)) {
            warned = { category: reported.category, title: reported.title };
          }
          return note(`Warning: ${reported.title}`);
        }
        case 'notice':
          return note(`${noticeLabel(update.severity)}: ${update.title}`);
        case 'compaction_update': {
          const seen = compactionLine(update);
          if (seen.line === COMPACTED_LINE) worked = true;
          const outputs = compactionOutputs(seen, update.compactionId);
          return outputs.length > 0 ? [...stopThinking(), ...outputs] : [];
        }
        case 'available_commands_update':
          return [{ kind: 'commands', commands: agentCommands(update.availableCommands) }];
        case 'usage_update': {
          const outputs = usageOutputs(update);
          const short =
            checksWindow && !windowNoted && update.cost
              ? shortWindowNote(update._meta, update.size)
              : null;
          if (!short) return outputs;
          windowNoted = true;
          return [...outputs, ...note(short)];
        }
        default:
          return [];
      }
    },
    failure: () => failure,
    stalled: () => warned,
    stopped(meta) {
      const reported = sessionFailure(meta);
      if (reported?.severity !== 'error') return;
      failure = { category: reported.category, title: reported.title };
    },
    repliedWithText: () => wroteText,
    didWork: () => worked,
    trackSettings(settings, modes) {
      tracked = settings;
      policy = modes;
    },
    unsafeModeChange: () => unsafeMode,
    currentMode: () => tracked?.mode ?? null,
    shownPlan: () => plan,
    note,
    clientAction(name) {
      worked = true;
      return [...stopThinking(), ...noteSteps(name, true)];
    },
    finish(cancelled = false, liveTools = null) {
      const outputs = cancelled ? [] : stopThinking();
      for (const id of cancelled ? [] : [...openTools.keys()]) {
        if (!liveTools) outputs.push(...finishTool(id));
        else if (!liveTools.has(id)) outputs.push(...finishTool(id, 'stopped'));
      }
      thinking = false;
      openTools.clear();
      return outputs;
    },
  };
}
