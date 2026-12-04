import type { ProviderOutput } from '../providers/provider.ts';

export interface StartClock {
  mark(phase: string): void;
  firstOutput(): string | null;
}

const AGENT_OUTPUT = new Set<ProviderOutput['kind']>([
  'text_delta',
  'thought_delta',
  'tool_started',
]);

export function startsReply(output: ProviderOutput): boolean {
  return AGENT_OUTPUT.has(output.kind);
}

export function createStartClock(now: () => number = () => performance.now()): StartClock {
  const phases: string[] = [];
  const began = now();
  let last = began;
  let reported = false;
  const mark = (phase: string) => {
    if (reported) return;
    const at = now();
    phases.push(`${phase} ${Math.round(at - last)} ms`);
    last = at;
  };
  return {
    mark,
    firstOutput() {
      if (reported) return null;
      mark('first output');
      reported = true;
      return `${phases.join(', ')}; total ${Math.round(last - began)} ms`;
    },
  };
}
