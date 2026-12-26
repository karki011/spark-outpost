import { setTimeout as delay } from 'node:timers/promises';
import { providerName } from '@spark-outpost/contracts';
import type { ProviderOutput, ProviderTurn } from './provider.ts';

const FAKE_COLD_START_TRIGGER = '#coldstart';
const FAKE_COLD_START_MS = 3_000;
const FAKE_FIRST_OUTPUT_MS = 5_000;
const FAKE_AGENT_NAME = providerName('fake');

export async function* afterPromptSent(
  turn: Pick<ProviderTurn, 'prompt' | 'signal'>,
  outputs: AsyncIterable<ProviderOutput>,
): AsyncGenerator<ProviderOutput> {
  const cold = turn.prompt.includes(FAKE_COLD_START_TRIGGER);
  if (cold) await delay(FAKE_COLD_START_MS, undefined, { signal: turn.signal });
  yield { kind: 'prompt_sent', agent: FAKE_AGENT_NAME };
  if (cold) await delay(FAKE_FIRST_OUTPUT_MS, undefined, { signal: turn.signal });
  yield* outputs;
}
