import { TOOL_REPEAT_ACTIVITY, type ToolRepeat } from '@spark-outpost/contracts';
import { withoutSecretValues } from '../audit/secret-values.ts';
import type { ProviderOutput } from '../providers/provider.ts';
import type { Append } from './agent-turn.ts';
import { runEvents } from './run-events.ts';
import {
  NO_LOOP,
  repeatNote,
  repeatWhat,
  seeCall,
  seenCallOf,
  type LoopState,
  type Repeat,
} from './tool-loops.ts';

export type SteerNote = (text: string) => Promise<boolean>;

export interface RepeatWatchOptions {
  runId: string;
  append: Append;
  steer?: SteerNote | undefined;
  secretValues?: readonly string[] | undefined;
  log?: (line: string) => void;
}

export interface RepeatWatcher {
  observe(output: ProviderOutput): void;
  settled(): Promise<void>;
  finish(): Promise<void>;
}

interface Track {
  loop: LoopState;
  noted: boolean;
  shown: string | null;
}

const freshTrack = (): Track => ({ loop: NO_LOOP, noted: false, shown: null });

export function watchRepeats(options: RepeatWatchOptions): RepeatWatcher {
  const { runId, append } = options;
  const secrets = options.secretValues ?? [];
  const log = options.log ?? ((line: string) => console.warn(line));
  const tracks = new Map<string, Track>();
  let work: Promise<unknown> = Promise.resolve();
  const later = (step: () => Promise<unknown>) => {
    work = work.then(step).catch(() => undefined);
  };
  const record = (content: ToolRepeat) => {
    const event = runEvents.activity(TOOL_REPEAT_ACTIVITY, TOOL_REPEAT_ACTIVITY, content);
    later(() => append(event, { bestEffort: true }));
  };
  const anyShown = () => [...tracks.values()].some((track) => track.shown !== null);
  const note = (repeat: Repeat, agent: string) => {
    const text = withoutSecretValues(repeatNote(repeat, agent), secrets);
    const steer = options.steer;
    log(
      `Run ${runId}: the agent is repeating a tool call (${repeatWhat(repeat)}). It keeps running.`,
    );
    if (!steer) return;
    void steer(text)
      .catch(() => false)
      .then((reached) => {
        if (!reached) log(`Run ${runId}: the repeat note did not reach the agent.`);
      });
  };
  const show = (track: Track, repeat: Repeat) => {
    const what = repeatWhat(repeat);
    const shown = `${what}:${repeat.count}`;
    if (track.shown === shown) return;
    track.shown = shown;
    const call = withoutSecretValues(repeat.title, secrets).slice(0, 200);
    record({ repeating: true, what, count: repeat.count, call });
  };
  const clear = (track: Track) => {
    if (track.shown === null) return;
    track.shown = null;
    if (!anyShown()) record({ repeating: false });
  };
  const progressed = (agent: string, track: Track) => {
    clear(track);
    tracks.set(agent, freshTrack());
  };
  return {
    observe(output) {
      const seen = seenCallOf(output);
      if (!seen) return;
      const track = tracks.get(seen.agent) ?? freshTrack();
      tracks.set(seen.agent, track);
      const next = seeCall(track.loop, seen.call);
      if (next.progress) return progressed(seen.agent, track);
      track.loop = next.state;
      if (!next.repeat) return clear(track);
      if (track.noted) return show(track, next.repeat);
      track.noted = true;
      note(next.repeat, seen.agent);
    },
    settled: () => work.then(() => undefined),
    finish() {
      if (anyShown()) record({ repeating: false });
      for (const track of tracks.values()) track.shown = null;
      return work.then(() => undefined);
    },
  };
}
