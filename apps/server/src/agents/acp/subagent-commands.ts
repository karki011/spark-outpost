import type { ProviderOutput } from '../../providers/provider.ts';
import { createCommandTracker, type CommandTracker } from './command-output.ts';
import { subagentMark } from './subagent-stream.ts';

function attributed(output: ProviderOutput, subagent: string): ProviderOutput {
  const id = (raw: string) => `${subagent}/${raw}`;
  switch (output.kind) {
    case 'command_started':
      return { ...output, id: id(output.id), subagent };
    case 'command_described':
    case 'command_output':
    case 'command_finished':
      return { ...output, id: id(output.id) };
    default:
      return output;
  }
}

export function createSubagentCommandTracker(live: boolean): CommandTracker {
  const trackers = new Map<string, CommandTracker>();
  return {
    see(update) {
      const mark = subagentMark(update);
      if (mark?.event !== 'update') return [];
      let tracker = trackers.get(mark.id);
      if (!tracker) {
        tracker = createCommandTracker(live);
        trackers.set(mark.id, tracker);
      }
      return tracker.see(update).map((output) => attributed(output, mark.id));
    },
  };
}
