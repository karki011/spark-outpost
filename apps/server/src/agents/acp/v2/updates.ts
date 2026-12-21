import { createHash, randomUUID, type Hash } from 'node:crypto';
import { generationId } from '@spark-outpost/contracts';
import { objectFields } from '../object-fields.ts';
import { createBackgroundList } from './background.ts';
import { createItemStatus } from './item-status.ts';
import { advertised, fromV2ConfigOptions, type Fields } from './setup.ts';
import { supportedBlock } from './tool-call.ts';
import { taskIdOf, type TaskTarget } from './task-ids.ts';
import type { TaskOutputs } from './task-output.ts';
import { createToolUpdates } from './tool-updates.ts';

function childState(state: Fields) {
  if (state.state !== 'idle') return null;
  switch (state.stopReason) {
    case 'cancelled':
      return 'cancelled';
    case 'error':
    case 'refusal':
      return 'failed';
    default:
      return Array.isArray(state.background) && state.background.length > 0 ? null : 'completed';
  }
}

interface Child {
  parent: string;
  shownId: string;
  generation: number;
  ended: boolean;
  capabilities: unknown;
  name: unknown;
  task: unknown;
}

type Children = Map<string, Child>;

const active = (state: unknown) => state === 'running' || state === 'requires_action';

const spawned = (child: Child): Fields => ({
  sessionUpdate: 'subagent_spawned',
  subagentSessionId: child.shownId,
  name: child.name,
  task: child.task,
  capabilities: child.capabilities,
});

function reopened(id: string, child: Child, aliases: Map<string, string>): Fields {
  child.generation += 1;
  child.shownId = generationId(id, child.generation);
  child.ended = false;
  aliases.set(id, child.shownId);
  return spawned(child);
}

function childSessions(parent: string, aliases: Map<string, string>, children: Children) {
  return (id: string, update: Fields): Fields[] => {
    const result: Fields[] = [];
    const state = objectFields(update.state);
    let child = children.get(id);
    if (!child) {
      child = {
        parent,
        shownId: id,
        generation: 1,
        ended: false,
        capabilities: update.capabilities,
        name: update.title ?? 'Agent',
        task: update.description ?? '',
      };
      children.set(id, child);
      result.push(spawned(child));
    } else {
      if ('capabilities' in update) child.capabilities = update.capabilities;
      if (child.ended && active(state.state)) result.push(reopened(id, child, aliases));
    }
    const ended = child.ended ? null : childState(state);
    if (ended) {
      child.ended = true;
      result.push({
        sessionUpdate: 'subagent_state_update',
        subagentSessionId: child.shownId,
        state: ended,
        _meta: { ...objectFields(update._meta), ...objectFields(state._meta) },
      });
    }
    return result;
  };
}

function messages() {
  const seen = new Map<string, { length: number; hash: Hash }>();
  return (update: Fields, fallbackId: string): Fields[] => {
    const tag = String(update.sessionUpdate);
    const chunk = tag.endsWith('_chunk');
    const sessionUpdate = chunk ? tag : tag + '_chunk';
    if (typeof update.messageId !== 'string' || !update.messageId.trim())
      update = { ...update, messageId: fallbackId };
    const key = JSON.stringify([sessionUpdate, update.messageId]);
    const items = chunk ? [update.content] : update.content === null ? [] : update.content;
    if (!Array.isArray(items)) return [];
    const supported = items.filter(supportedBlock).map(objectFields);
    const blocks =
      tag === 'agent_thought'
        ? [
            {
              type: 'text',
              text: supported
                .filter((block) => block.type === 'text')
                .map((block) => block.text)
                .join(''),
            },
          ]
        : supported;
    const previous = seen.get(key);
    const rendered = blocks.map((block) =>
      block.type === 'text' ? String(block.text) : '\0' + JSON.stringify(block) + '\0',
    );
    const current = rendered.join('');
    const hash = () => createHash('sha256');
    if (chunk) {
      seen.set(key, {
        length: (previous?.length ?? 0) + current.length,
        hash: (previous?.hash ?? hash()).update(current, 'utf16le'),
      });
      return blocks.map((content) => ({ ...update, sessionUpdate, content }));
    }
    seen.set(key, { length: current.length, hash: hash().update(current, 'utf16le') });
    const replace =
      previous !== undefined &&
      (previous.length > current.length ||
        !previous.hash
          .digest()
          .equals(hash().update(current.slice(0, previous.length), 'utf16le').digest()));
    let skip = replace ? 0 : (previous?.length ?? 0);
    const result: Fields[] = [];
    if (replace && blocks[0]?.type !== 'text') blocks.unshift({ type: 'text', text: '' });
    for (const [index, block] of blocks.entries()) {
      const length = rendered[index]?.length ?? 0;
      if (!replace && skip >= length) {
        skip -= length;
        continue;
      }
      const content = skip ? { ...block, text: String(block.text).slice(skip) } : block;
      result.push({
        ...update,
        sessionUpdate,
        content,
        ...(replace && index === 0
          ? { _meta: { ...objectFields(update._meta), sparkV2Replace: true } }
          : {}),
      });
      skip = 0;
    }
    return result;
  };
}

function sessionUpdates(
  sessionId: string,
  aliases: Map<string, string>,
  children: Children,
  outputs: TaskOutputs | undefined,
) {
  const terminalTask = (id: string) => taskIdOf({ sessionId, type: 'terminal', id });
  const tools = createToolUpdates(
    outputs && ((id, text, replace) => outputs.write(terminalTask(id), text, replace)),
    outputs && ((id) => outputs.finished(terminalTask(id))),
  );
  const message = messages();
  let fallbackId = randomUUID();
  let backgroundActive = false;
  let lastPrompt: string | undefined;
  let idle = false;
  const status = createItemStatus();
  const childCancellable = (id: string) =>
    advertised(objectFields(children.get(id)?.capabilities).cancel);
  const tasks = createBackgroundList(sessionId, status, childCancellable, outputs);
  const child = childSessions(sessionId, aliases, children);
  let checklist: unknown;
  let usage: Fields = {};
  const metadata = new Map<string, unknown>();
  const map = (update: Fields, anonymousId?: string): Fields[] => {
    if (anonymousId && anonymousId !== lastPrompt) {
      lastPrompt = anonymousId;
      fallbackId = randomUUID();
      backgroundActive = false;
    }
    switch (update.sessionUpdate) {
      case 'user_message':
      case 'user_message_chunk':
      case 'agent_message':
      case 'agent_message_chunk':
      case 'agent_thought':
      case 'agent_thought_chunk':
        return message(update, anonymousId ?? fallbackId);
      case 'tool_call_update':
      case 'tool_call_content_chunk':
      case 'terminal_update':
      case 'terminal_output_chunk':
        status.see(update);
        return [...tools(update), ...tasks.refresh()];
      case 'state_update':
        idle = update.state === 'idle';
        if (!anonymousId && (update.state === 'running' || update.state === 'requires_action')) {
          backgroundActive = true;
        } else if (update.state === 'idle' && backgroundActive) {
          backgroundActive = false;
          fallbackId = randomUUID();
        }
        return tasks.see(update.background);
      case 'subagent_update': {
        const id = update.sessionId;
        if (typeof id !== 'string' || !id || id === sessionId) return [];
        return [...child(id, update), ...tasks.refresh()];
      }
      case 'plan_update': {
        const plan = objectFields(update.plan);
        if (plan.type !== 'items' || !Array.isArray(plan.entries)) return [];
        checklist = plan.planId;
        const entries = plan.entries
          .map(objectFields)
          .filter((entry) => typeof entry.content === 'string' && entry.status !== 'cancelled')
          .map((entry) => ({
            ...entry,
            priority:
              entry.priority === 'low' || entry.priority === 'high' ? entry.priority : 'medium',
            status:
              entry.status === 'completed' || entry.status === 'in_progress'
                ? entry.status
                : 'pending',
          }));
        return [{ sessionUpdate: 'plan', entries }];
      }
      case 'plan_removed':
        if (update.planId !== checklist) return [];
        checklist = undefined;
        return [{ sessionUpdate: 'plan', entries: [] }];
      case 'available_commands_update': {
        if (!Array.isArray(update.availableCommands)) return [];
        const availableCommands = update.availableCommands
          .map(objectFields)
          .filter((item) => item.type === 'command')
          .map(({ name, description, input, _meta }) => {
            const { hint } = objectFields(input);
            return {
              name,
              description,
              ...(typeof hint === 'string' ? { input: { hint } } : {}),
              ...(_meta ? { _meta } : {}),
            };
          });
        return [{ ...update, availableCommands }];
      }
      case 'config_option_update':
        return [{ ...update, configOptions: fromV2ConfigOptions(update.configOptions) }];
      case 'usage_update': {
        usage = { ...usage, ...update };
        if (update._meta === null) metadata.clear();
        for (const [key, value] of Object.entries(objectFields(update._meta))) {
          if (value === null) metadata.delete(key);
          else metadata.set(key, value);
        }
        return [
          {
            ...usage,
            used: usage.used ?? 0,
            size: usage.size ?? 0,
            _meta: {
              ...Object.fromEntries(metadata),
              sparkV2Usage: true,
              sparkV2NoSize: usage.size == null,
            },
          },
        ];
      }
      case 'session_info_update':
      case 'notice':
      case 'compaction_update':
      case 'compaction_summary_chunk':
      case 'session_message':
      case 'session_message_chunk':
        return [update];
      default:
        return [];
    }
  };
  return {
    map,
    liveToolCalls: () => (idle ? tasks.liveToolCalls() : status.openToolCalls()),
    cancellable: (target: TaskTarget) =>
      target.type !== 'subagent' && status.cancellable(target.type, target.id),
  };
}

export interface LiveToolCalls {
  liveTools: string[];
  childLiveTools: Record<string, string[]>;
}

export interface UpdateMapper {
  (params: Fields, anonymousId?: string): Fields[];
  workerId(shownId: unknown): string | null;
  liveToolCalls(rootId: unknown): LiveToolCalls;
  cancellable(target: TaskTarget): boolean;
}

export function createUpdateMapper(outputs?: TaskOutputs): UpdateMapper {
  const sessions = new Map<string, ReturnType<typeof sessionUpdates>>();
  const aliases = new Map<string, string>();
  const children: Children = new Map();
  const shown = (id: string) => aliases.get(id) ?? id;
  const mapper = (params: Fields, anonymousId?: string): Fields[] => {
    const id = params.sessionId;
    if (typeof id !== 'string') return [];
    let map = sessions.get(id);
    if (!map) {
      map = sessionUpdates(id, aliases, children, outputs);
      sessions.set(id, map);
    }
    const update = objectFields(params.update);
    const child = children.get(id);
    const woken =
      child?.ended && update.sessionUpdate === 'state_update' && active(update.state)
        ? [{ ...params, sessionId: shown(child.parent), update: reopened(id, child, aliases) }]
        : [];
    const updates = map.map(update, anonymousId);
    const sessionId = shown(id);
    return [...woken, ...updates.map((mapped) => ({ ...params, sessionId, update: mapped }))];
  };
  mapper.workerId = (shownId: unknown) => {
    for (const [id, child] of children) if (child.shownId === shownId && !child.ended) return id;
    return null;
  };
  mapper.liveToolCalls = (rootId: unknown): LiveToolCalls => ({
    liveTools: (typeof rootId === 'string' && sessions.get(rootId)?.liveToolCalls()) || [],
    childLiveTools: Object.fromEntries(
      [...children].map(([id, child]) => [child.shownId, sessions.get(id)?.liveToolCalls() ?? []]),
    ),
  });
  mapper.cancellable = (target: TaskTarget) =>
    target.type === 'subagent'
      ? advertised(objectFields(children.get(target.id)?.capabilities).cancel)
      : sessions.get(target.sessionId)?.cancellable(target) === true;
  return mapper;
}
