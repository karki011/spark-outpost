import type { GuideModel, GuideStep } from './guide-plan.ts';
import type { PilotRequest } from '@spark-outpost/contracts';
import type { PilotModel } from './use-pilot.ts';
import { createContext, useContext, useEffect, useRef } from 'react';
import type { InstantAnswer } from './answers.ts';
import type { TicketRef } from './commands.ts';

export type SpeechSeed =
  | { kind: 'quick'; id: number; text: string; projectId: string | null; ticket: TicketRef | null }
  | {
      kind: 'ask';
      id: number;
      screen?: boolean;
      plan?: { steps: GuideStep[]; index: number };
      handsFree?: boolean;
      question: string;
      answer: InstantAnswer | null;
    }
  | {
      kind: 'pilot';
      id: number;
      request: PilotRequest & { direct?: boolean; suggestedApp?: 'browser' | 'slack' };
    }
  | { kind: 'reply'; id: number; chatId: string; text: string };

export interface SpeechSeeds {
  seed: SpeechSeed | null;
  guide?: GuideModel | undefined;
  startGuide?: (steps: GuideStep[]) => void;
  guideListen?: string | null;
  pilot?: PilotModel;
  speakAnswers?: boolean;
  confirmed: { id: number; count: number };
  focusAsk?(): void;
  onPlaybackEnd?(seedId: number): void;
}

const NONE: SpeechSeeds = {
  seed: null,
  confirmed: { id: 0, count: 0 },
};

export const SpeechSeedContext = createContext<SpeechSeeds>(NONE);

export function useSpeechSeeds(): SpeechSeeds {
  return useContext(SpeechSeedContext);
}

export function useSeed<Kind extends SpeechSeed['kind']>(
  kind: Kind,
  apply: (seed: Extract<SpeechSeed, { kind: Kind }>) => void,
  confirm: () => void,
): Extract<SpeechSeed, { kind: Kind }> | null {
  const { seed, confirmed } = useSpeechSeeds();
  const mine = seed?.kind === kind ? (seed as Extract<SpeechSeed, { kind: Kind }>) : null;
  const handlers = useRef({ apply, confirm });
  useEffect(() => {
    handlers.current = { apply, confirm };
  });
  const applied = useRef(0);
  useEffect(() => {
    if (!mine || applied.current === mine.id) return;
    applied.current = mine.id;
    handlers.current.apply(mine);
  }, [mine]);
  const seen = useRef(confirmed.count);
  useEffect(() => {
    if (confirmed.count === seen.current) return;
    seen.current = confirmed.count;
    if (mine && confirmed.id === mine.id) handlers.current.confirm();
  }, [confirmed, mine]);
  return mine;
}
