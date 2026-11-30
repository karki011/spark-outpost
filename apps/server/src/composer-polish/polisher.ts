import type { PolishRequest, PolishResult } from '@spark-outpost/contracts';
import type { CliLocator } from '../agents/acp/agent-cli.ts';
import { agentDefinitions, type AgentDefinition } from '../agents/acp/agents.ts';
import { delegationModelsFor } from '../delegation-tiers/load.ts';
import type { Db } from '../persistence/db.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { parsePolish, polishPrompt } from './polish-prompt.ts';
import { runPolish, type PolishReply, type PolishRunOptions } from './run-polish.ts';

export type PolishRunner = (
  definition: AgentDefinition,
  prompt: string,
  options: PolishRunOptions,
) => Promise<PolishReply>;

export interface PolisherDeps {
  db: Db;
  workspaceId: string;
  secrets: Pick<SecretStore, 'get'>;
  locateCli?: CliLocator;
  run?: PolishRunner;
  fake?: boolean;
  now?: () => number;
}

export interface Polisher {
  polish(request: PolishRequest, signal: AbortSignal): Promise<PolishResult>;
  running(): number;
  stopAll(): Promise<void>;
}

export const FAKE_POLISH_PREFIX = 'Polished: ';

export const fakePolishRunner: PolishRunner = async (_definition, prompt) => {
  const draft = /<draft>\n([\s\S]*)\n<\/draft>/.exec(prompt)?.[1] ?? '';
  return {
    text: `<prompt>${FAKE_POLISH_PREFIX}${draft}</prompt><questions></questions>`,
    model: null,
  };
};

export function createPolisher(deps: PolisherDeps): Polisher {
  const inFlight = new Map<AbortController, Promise<unknown>>();
  const run = deps.run ?? (deps.fake ? fakePolishRunner : runPolish);
  const now = deps.now ?? Date.now;
  return {
    async polish(request, signal) {
      const started = now();
      const definition = agentDefinitions[request.provider];
      const tiers = await delegationModelsFor(deps.db, deps.workspaceId, request.provider);
      const model = tiers.find((tier) => tier.tier === 'medium')?.id ?? null;
      const stop = new AbortController();
      const forward = () => stop.abort();
      signal.addEventListener('abort', forward, { once: true });
      if (signal.aborted) stop.abort();
      const prompt = polishPrompt({
        draft: request.draft,
        agent: definition.name,
      });
      const replying = run(definition, prompt, {
        model,
        signal: stop.signal,
        secrets: deps.secrets,
        ...(deps.locateCli ? { locateCli: deps.locateCli } : {}),
      });
      inFlight.set(
        stop,
        replying.catch(() => undefined),
      );
      try {
        const reply = await replying;
        const label = tiers.find((tier) => tier.id === reply.model)?.label ?? null;
        return { ...parsePolish(reply.text), model: label, ms: Math.max(0, now() - started) };
      } finally {
        inFlight.delete(stop);
        signal.removeEventListener('abort', forward);
      }
    },
    running: () => inFlight.size,
    async stopAll() {
      const settling = [...inFlight.entries()].map(([stop, settled]) => {
        stop.abort();
        return settled;
      });
      await Promise.all(settling);
    },
  };
}
