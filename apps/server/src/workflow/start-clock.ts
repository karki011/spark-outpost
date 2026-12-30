import type { ProviderOutput } from '../providers/provider.ts';

export interface StartClock {
  mark(phase: string): void;
  negotiated(version: 1 | 2): void;
  metrics(): { acpVersion: 1 | 2; firstOutputMs: number } | null;
  firstOutput(): string | null;
}

const AGENT_OUTPUT = new Set<ProviderOutput['kind']>([
  'text_delta',
  'thought_delta',
  'tool_started',
  'command_started',
]);

export function startsReply(output: ProviderOutput): boolean {
  return AGENT_OUTPUT.has(output.kind);
}

export function createStartClock(
  now: () => number = () => performance.now(),
  queuedMs: number | null = null,
): StartClock {
  const phases: string[] = [];
  const began = now();
  let last = began;
  let version: 1 | 2 | undefined;
  let reported = false;
  const mark = (phase: string) => {
    if (reported) return;
    const at = now();
    phases.push(`${phase} ${Math.round(at - last)} ms`);
    last = at;
  };
  return {
    mark,
    negotiated(value) {
      if (!reported) version = value;
    },
    metrics() {
      return reported && version
        ? { acpVersion: version, firstOutputMs: Math.round(last - began) }
        : null;
    },
    firstOutput() {
      if (reported) return null;
      mark('first output');
      reported = true;
      const queued = queuedMs === null ? '' : `, after ${Math.round(queuedMs)} ms in the queue`;
      return `${phases.join(', ')}; total ${Math.round(last - began)} ms${queued}`;
    },
  };
}
