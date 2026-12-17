import { TextDecoder } from 'node:util';
import { objectFields } from '../object-fields.ts';
import { fromV2ToolCall } from './tool-call.ts';

type Fields = Record<string, unknown>;

interface Terminal {
  decoder: TextDecoder;
  nextOffset: number;
  toolCallId?: string;
  meta: Fields;
}

export type TerminalOutput = (terminalId: string, text: string, replace: boolean) => void;
export type TerminalEnded = (terminalId: string) => void;

export function createToolUpdates(onOutput?: TerminalOutput, onEnded?: TerminalEnded) {
  const seen = new Set<string>();
  const terminals = new Map<string, Terminal>();
  const associated = new Map<string, string>();
  const text = new Map<string, string[]>();

  function terminal(id: string): Terminal {
    let known = terminals.get(id);
    if (!known) {
      known = { decoder: new TextDecoder(), nextOffset: 0, meta: {} };
      terminals.set(id, known);
    }
    return known;
  }

  function output(update: Fields): Fields[] {
    const id = update.terminalId;
    if (typeof id !== 'string') return [];
    const current = terminal(id);
    const { meta, toolCallId } = current;
    if (update.cwd) meta.terminal_info = { terminal_id: id, cwd: update.cwd };
    if (update.exitStatus)
      meta.terminal_exit = { terminal_id: id, exit_code: objectFields(update.exitStatus).exitCode };
    const delta = update.sessionUpdate === 'terminal_output_chunk';
    const source = delta ? update : objectFields(update.output);
    const data = !delta && update.output === null ? '' : source.data;
    if (typeof data === 'string') {
      const key = delta && !meta.terminal_output ? 'terminal_output_delta' : 'terminal_output';
      const previous = objectFields(meta[key]).data;
      const bytes = Buffer.from(data, 'base64');
      const offset =
        typeof source.offset === 'number' &&
        Number.isSafeInteger(source.offset) &&
        source.offset >= 0
          ? source.offset
          : delta
            ? current.nextOffset
            : 0;
      const overlap = delta ? Math.max(0, current.nextOffset - offset) : 0;
      if (delta && overlap >= bytes.length) return [];
      const gap = delta && offset > current.nextOffset;
      if (!delta || gap) current.decoder = new TextDecoder();
      const decoded =
        (gap ? '\n[… output discontinuity …]\n' : '') +
        current.decoder.decode(bytes.subarray(overlap), { stream: true });
      current.nextOffset = offset + bytes.length;
      onOutput?.(id, decoded, !delta);
      if (!delta) delete meta.terminal_output_delta;
      meta[key] = {
        terminal_id: id,
        data: delta && typeof previous === 'string' ? previous + decoded : decoded,
      };
    }
    if (!toolCallId || !Object.keys(meta).length) return [];
    current.meta = meta.terminal_exit ? { terminal_exit: meta.terminal_exit } : {};
    return [{ sessionUpdate: 'tool_call_update', toolCallId, _meta: meta }];
  }

  return (update: Fields): Fields[] => {
    if (update.terminalId) return output(update);
    const id = update.toolCallId;
    if (typeof id !== 'string') return [];
    const chunk = update.sessionUpdate === 'tool_call_content_chunk';
    const call = fromV2ToolCall(chunk ? { ...update, content: [update.content] } : update);
    const first = !seen.has(id);
    if (first) {
      seen.add(id);
      call.title ??= call.name ?? 'Tool';
    }
    call.sessionUpdate = first ? 'tool_call' : 'tool_call_update';
    if ('content' in update && !chunk) text.delete(id);
    if (Array.isArray(call.content)) {
      for (const item of call.content) {
        const block = objectFields(item);
        if (block.type === 'terminal' && typeof block.terminalId === 'string')
          associated.set(id, block.terminalId);
        const value = objectFields(block.content).text;
        if (block.type === 'content' && typeof value === 'string') {
          const parts = text.get(id) ?? [];
          parts.push(value);
          text.set(id, parts);
        }
      }
    }
    const final = call.status === 'completed' || call.status === 'failed';
    const terminalId = associated.get(id) ?? id;
    const current = associated.has(id) ? terminal(terminalId) : terminals.get(terminalId);
    if (current) {
      current.toolCallId = id;
      call._meta = { ...objectFields(call._meta), ...current.meta };
      current.meta = current.meta.terminal_exit
        ? { terminal_exit: current.meta.terminal_exit }
        : {};
      if (final) {
        terminals.delete(terminalId);
        onEnded?.(terminalId);
      }
    }
    if (final) {
      const parts = text.get(id);
      if (parts?.length) {
        const items = Array.isArray(call.content)
          ? call.content.filter((item) => objectFields(objectFields(item).content).type !== 'text')
          : [];
        call.content = [
          ...items,
          { type: 'content', content: { type: 'text', text: parts.join('') } },
        ];
      }
      text.delete(id);
      associated.delete(id);
    }
    return [call];
  };
}
