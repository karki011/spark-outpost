import { createHash, randomUUID, type Hash } from 'node:crypto';
import { objectFields } from '../object-fields.ts';
import { fromV2ConfigOptions, type Fields } from './setup.ts';
import { supportedBlock } from './tool-call.ts';
import { createToolUpdates } from './tool-updates.ts';

function backgroundTasks(sessionId: string) {
  let active = new Set<string>();
  return (items: unknown): Fields[] => {
    if (items === null) items = [];
    if (!Array.isArray(items)) return [];
    const next = new Set<string>();
    const updates: Fields[] = [];
    for (const value of items) {
      const item = objectFields(value);
      const child = item.type === 'subagent';
      const id = child
        ? item.sessionId
        : item.type === 'terminal'
          ? item.terminalId
          : item.type === 'tool_call'
            ? item.toolCallId
            : null;
      if (typeof id !== 'string' || !id || (child && id === sessionId)) continue;
      const asyncTaskId = JSON.stringify([sessionId, item.type, id]);
      if (!active.has(asyncTaskId) && !next.has(asyncTaskId))
        updates.push({
          sessionUpdate: 'async_task_spawned',
          asyncTaskId,
          toolCallId: id,
          ...(child ? { taskType: 'sparkV2Subagent' } : {}),
          canStop: false,
        });
      next.add(asyncTaskId);
    }
    for (const asyncTaskId of active) {
      if (!next.has(asyncTaskId))
        updates.push({ sessionUpdate: 'async_task_state_update', asyncTaskId, state: 'completed' });
    }
    active = next;
    return updates;
  };
}

function childState(state: Fields) {
  if (state.state !== 'idle') return null;
  switch (state.stopReason) {
    case 'cancelled':
      return 'cancelled';
    case 'error':
    case 'refusal':
      return 'failed';
    default:
      return 'completed';
  }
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

function sessionUpdates(sessionId: string) {
  const tools = createToolUpdates();
  const message = messages();
  let fallbackId = randomUUID();
  let backgroundActive = false;
  let lastPrompt: string | undefined;
  const tasks = backgroundTasks(sessionId);
  const children = new Set<string>();
  let checklist: unknown;
  let usage: Fields = {};
  const metadata = new Map<string, unknown>();
  return (update: Fields, anonymousId?: string): Fields[] => {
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
        return tools(update);
      case 'state_update':
        if (!anonymousId && (update.state === 'running' || update.state === 'requires_action')) {
          backgroundActive = true;
        } else if (update.state === 'idle' && backgroundActive) {
          backgroundActive = false;
          fallbackId = randomUUID();
        }
        return tasks(update.background);
      case 'subagent_update': {
        const id = update.sessionId;
        if (typeof id !== 'string' || !id || id === sessionId) return [];
        const result: Fields[] = [];
        if (!children.has(id)) {
          children.add(id);
          result.push({
            sessionUpdate: 'subagent_spawned',
            subagentSessionId: id,
            name: update.title ?? 'Agent',
            task: update.description ?? '',
          });
        }
        const state = objectFields(update.state);
        const ended = childState(state);
        if (ended)
          result.push({
            sessionUpdate: 'subagent_state_update',
            subagentSessionId: id,
            state: ended,
            _meta: { ...objectFields(update._meta), ...objectFields(state._meta) },
          });
        return result;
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
}

export function createUpdateMapper(): (params: Fields, anonymousId?: string) => Fields[] {
  const sessions = new Map<string, ReturnType<typeof sessionUpdates>>();
  return (params, anonymousId) => {
    const id = params.sessionId;
    if (typeof id !== 'string') return [];
    let map = sessions.get(id);
    if (!map) {
      map = sessionUpdates(id);
      sessions.set(id, map);
    }
    return map(objectFields(params.update), anonymousId).map((update) => ({ ...params, update }));
  };
}
