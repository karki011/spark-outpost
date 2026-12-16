import { objectFields } from '../object-fields.ts';
import { fromV2ConfigOptions, type Fields } from './setup.ts';
import { supportedBlock } from './tool-call.ts';
import { createToolUpdates } from './tool-updates.ts';

function backgroundTasks(sessionId: string) {
  let active = new Set<string>();
  return (items: unknown): Fields[] => {
    if (!Array.isArray(items)) return [];
    const next = new Set<string>();
    const updates: Fields[] = [];
    for (const value of items) {
      const item = objectFields(value);
      const id =
        item.type === 'terminal'
          ? item.terminalId
          : item.type === 'tool_call'
            ? item.toolCallId
            : null;
      if (typeof id !== 'string') continue;
      const asyncTaskId = JSON.stringify([sessionId, item.type, id]);
      if (!active.has(asyncTaskId) && !next.has(asyncTaskId))
        updates.push({
          sessionUpdate: 'async_task_spawned',
          asyncTaskId,
          toolCallId: id,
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
  const lengths = new Map<string, number>();
  return (update: Fields): Fields[] => {
    const tag = String(update.sessionUpdate);
    const chunk = tag.endsWith('_chunk');
    const sessionUpdate = chunk ? tag : tag + '_chunk';
    const key = JSON.stringify([sessionUpdate, update.messageId]);
    const items = chunk ? [update.content] : update.content;
    if (!Array.isArray(items)) return [];
    let skip = chunk ? 0 : (lengths.get(key) ?? 0);
    let size = chunk ? (lengths.get(key) ?? 0) : 0;
    const result: Fields[] = [];
    for (const item of items) {
      if (!supportedBlock(item)) continue;
      const block = objectFields(item);
      const text = block.type === 'text' && typeof block.text === 'string' ? block.text : null;
      const length = text?.length ?? 1;
      size += length;
      if (skip >= length) {
        skip -= length;
        continue;
      }
      const content = skip && text !== null ? { ...block, text: text.slice(skip) } : block;
      result.push({ ...update, sessionUpdate, content });
      skip = 0;
    }
    lengths.set(key, size);
    return result;
  };
}

function sessionUpdates(sessionId: string) {
  const tools = createToolUpdates();
  const message = messages();
  const tasks = backgroundTasks(sessionId);
  const children = new Set<string>();
  let checklist: unknown;
  return (update: Fields): Fields[] => {
    switch (update.sessionUpdate) {
      case 'user_message':
      case 'user_message_chunk':
      case 'agent_message':
      case 'agent_message_chunk':
      case 'agent_thought':
      case 'agent_thought_chunk':
        return message(update);
      case 'tool_call_update':
      case 'tool_call_content_chunk':
      case 'terminal_update':
      case 'terminal_output_chunk':
        return tools(update);
      case 'state_update':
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
      case 'usage_update':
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

export function createUpdateMapper(): (params: Fields) => Fields[] {
  const sessions = new Map<string, ReturnType<typeof sessionUpdates>>();
  return (params) => {
    const id = params.sessionId;
    if (typeof id !== 'string') return [];
    let map = sessions.get(id);
    if (!map) {
      map = sessionUpdates(id);
      sessions.set(id, map);
    }
    return map(objectFields(params.update)).map((update) => ({ ...params, update }));
  };
}
