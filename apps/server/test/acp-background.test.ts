import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import type {
  AgentSettings,
  ProviderMessage,
  TurnInbox,
  ProviderOutput,
  SteerOutcome,
  SteerRequests,
} from '../src/providers/provider.ts';
import { childEnvironment } from '../src/setup/environment.ts';
import { WRITE_UP_STEP } from '@spark-outpost/contracts';
import { FAKE_AGENT_MODES } from './fake-agent-modes.ts';
import { FAKE_ACP_LAUNCH as launch, replyText } from './fake-acp-support.ts';

const claude = createAcpProvider({
  definition: { ...agentDefinitions.claude, name: 'Fake', ...FAKE_AGENT_MODES },
  launch,
  env: {
    ...childEnvironment(process.env),
    FAKE_ACP_PROMPT_CAPABILITIES: JSON.stringify({ image: true }),
  },
  cancelGraceMs: 2_000,
});
const codexLike = createAcpProvider({
  definition: { ...agentDefinitions.codex, name: 'Fake', ...FAKE_AGENT_MODES },
  launch,
  cancelGraceMs: 2_000,
});
const writingUp = createAcpProvider({
  definition: { ...agentDefinitions.claude, name: 'Fake', ...FAKE_AGENT_MODES },
  launch,
  cancelGraceMs: 2_000,
  writeUpMs: 1_500,
});
const holding = createAcpProvider({
  definition: { ...agentDefinitions.claude, id: 'zai', name: 'Fake', ...FAKE_AGENT_MODES },
  launch,
  cancelGraceMs: 2_000,
});
const impatient = createAcpProvider({
  definition: { ...agentDefinitions.claude, id: 'zai', name: 'Fake', ...FAKE_AGENT_MODES },
  launch,
  cancelGraceMs: 2_000,
  holdCeilingMs: 700,
});
const unwaiting = createAcpProvider({
  definition: { ...agentDefinitions.claude, id: 'zai', name: 'Fake', ...FAKE_AGENT_MODES },
  launch,
  cancelGraceMs: 2_000,
  holdCeilingMs: 0,
});
const settings: AgentSettings = { method: 'cli', model: null, modelLabel: null, effort: null };

interface Watch {
  onOutput?: (output: ProviderOutput, controller: AbortController) => void;
  steering?: SteerRequests;
  inbox?: TurnInbox;
  provider?: typeof claude;
}

async function collect(prompt: string, watch: Watch = {}) {
  const controller = new AbortController();
  const outputs: ProviderOutput[] = [];
  for await (const output of (watch.provider ?? claude).run({
    prompt,
    history: [],
    settings,
    signal: controller.signal,
    ...(watch.steering ? { steering: watch.steering } : {}),
    ...(watch.inbox ? { inbox: watch.inbox } : {}),
  })) {
    outputs.push(output);
    watch.onOutput?.(output, controller);
  }
  return outputs;
}

function backgroundReports(outputs: readonly ProviderOutput[]) {
  return outputs.filter((output) => output.kind === 'background_work');
}

describe(
  'ACP provider when a Claude turn ends with background work running',
  { timeout: 20_000 },
  () => {
    it('keeps the run open and records the agent continuing on its own', async () => {
      const outputs = await collect('#background');

      expect(replyText(outputs)).toBe(
        "Started the schema agent. I'll send the write-up once it reports.\n\nSchema finished: turns live in events.",
      );
      expect(backgroundReports(outputs)).toEqual([
        { kind: 'background_work', agents: 1, tasks: 0, names: ['Schema'] },
        { kind: 'background_work', agents: 1, tasks: 0, names: ['Schema'], agentWorks: true },
        { kind: 'background_work', agents: 0, tasks: 0, names: [] },
      ]);
      const started = outputs.flatMap((output) =>
        output.kind === 'subagent_started' ? [output.id] : [],
      );
      expect(started).toEqual(['bg-1', 'bg-1:generation:2']);
      const tokens = outputs.filter((output) => output.kind === 'tokens').at(-1);
      expect(tokens).toMatchObject({ tokens: { total: 280 } });
      expect(outputs.some((output) => output.kind === 'usage' && output.costUsd === 0.5)).toBe(
        true,
      );
    });

    it('keeps the turn writing up when sub-agents handed back, and records the write-up there', async () => {
      const outputs = await collect('#handback', { provider: writingUp });

      expect(replyText(outputs)).toBe('Waiting for the report. \n\nAll reports are in.');
      expect(outputs).toContainEqual({ kind: 'step_started', name: WRITE_UP_STEP });
      expect(outputs).toContainEqual({ kind: 'step_finished', name: WRITE_UP_STEP });
    });

    it('ends the write-up wait when no cycle follows', async () => {
      const started = Date.now();
      const outputs = await collect('#handbackquiet', { provider: writingUp });

      expect(replyText(outputs)).toBe('Waiting for the report. ');
      expect(Date.now() - started).toBeGreaterThanOrEqual(1_400);
      expect(
        outputs.filter(
          (output) => output.kind === 'step_finished' && output.name === WRITE_UP_STEP,
        ),
      ).toHaveLength(1);
    });

    it('ends at the reply as before for an agent that is not Claude', async () => {
      const outputs = await collect('#background', { provider: codexLike });

      expect(replyText(outputs)).toBe(
        "Started the schema agent. I'll send the write-up once it reports.",
      );
      expect(backgroundReports(outputs)).toEqual([]);
    });

    it('stops the waiting run and its background work on Stop', async () => {
      const outputs = await collect('#backgroundforever', {
        onOutput: (output, controller) => {
          if (output.kind === 'background_work' && output.agents > 0) controller.abort();
        },
      });

      expect(backgroundReports(outputs)).toEqual([
        { kind: 'background_work', agents: 1, tasks: 0, names: ['Schema'] },
      ]);
      expect(replyText(outputs)).toBe(
        "Started the schema agent. I'll send the write-up once it reports.",
      );
    });

    describe('a message sent while the agent runs its own follow-up after the prompt ended', () => {
      function steeringInto(sent: SteerOutcome[]) {
        let send: ((text: ProviderMessage) => Promise<SteerOutcome>) | null = null;
        const steering: SteerRequests = {
          attach(sender) {
            send = sender;
            return () => {
              send = null;
            };
          },
        };
        const offer = async (text: string) => {
          const outcome = (await send?.(text)) ?? false;
          sent.push(outcome);
          return outcome;
        };
        return { steering, offer };
      }

      const lastTokens = (outputs: readonly ProviderOutput[]) =>
        outputs.filter((output) => output.kind === 'tokens').at(-1)?.tokens.total;
      const timesAnswered = (outputs: readonly ProviderOutput[]) =>
        replyText(outputs).match(/prompt=Any news\?/g)?.length ?? 0;

      it('gives Claude the message at once during a tool call, and one answer covers both', async () => {
        const sent: SteerOutcome[] = [];
        const { steering, offer } = steeringInto(sent);
        const outputs = await collect('#ownfollowup', {
          steering,
          onOutput: (output) => {
            if (output.kind === 'tool_started') void delay(30).then(() => offer('Any news?'));
          },
        });

        expect(sent).toEqual([true]);
        expect(replyText(outputs)).toContain('FIRST-DONE.');
        expect(timesAnswered(outputs)).toBe(1);
        expect(lastTokens(outputs)).toBe(280);
      });

      it.each([
        ['while Claude writes its answer', 50],
        ['just before Claude finishes', 390],
      ])('sends it at once %s, and counts both answers', async (_when, wait) => {
        const sent: SteerOutcome[] = [];
        const { steering, offer } = steeringInto(sent);
        let asked = false;
        const outputs = await collect('#ownfollowup #longanswer', {
          steering,
          onOutput: (output) => {
            const writes = output.kind === 'text_delta' && output.delta.includes('FIRST-DONE.');
            if (!writes || asked) return;
            asked = true;
            void delay(wait).then(() => offer('Any news?'));
          },
        });

        expect(sent).toEqual([true]);
        expect(timesAnswered(outputs)).toBe(1);
        expect(lastTokens(outputs)).toBe(460);
      });

      it('ends as stopped when the user stops after sending it', async () => {
        const sent: SteerOutcome[] = [];
        const { steering, offer } = steeringInto(sent);
        const outputs = await collect('#ownfollowup', {
          steering,
          onOutput: (output, controller) => {
            if (output.kind !== 'tool_started') return;
            void delay(30)
              .then(() => offer('Any news?'))
              .then(() => controller.abort());
          },
        });

        expect(sent).toEqual([true]);
        expect(timesAnswered(outputs)).toBeLessThanOrEqual(1);
      });

      it('holds the message until the follow-up ends and keeps the follow-up reply', async () => {
        const sent: SteerOutcome[] = [];
        const { steering, offer } = steeringInto(sent);
        const outputs = await collect('#ownfollowup', {
          provider: holding,
          steering,
          onOutput: (output) => {
            if (output.kind !== 'tool_started') return;
            void delay(30).then(() => offer('Any news?'));
          },
        });
        expect(sent).toEqual(['later']);
        expect(replyText(outputs)).toBe('Started. \n\nFIRST-DONE.');
      });

      it('finishes on its own when nothing is sent', async () => {
        const outputs = await collect('#ownfollowup');
        expect(replyText(outputs)).toBe('Started. \n\nFIRST-DONE.');
      });

      it('stops while the message is held, and the message never reaches the agent', async () => {
        const sent: SteerOutcome[] = [];
        const { steering, offer } = steeringInto(sent);
        const outputs = await collect('#ownfollowup', {
          provider: holding,
          steering,
          onOutput: (output, controller) => {
            if (output.kind !== 'tool_started') return;
            void delay(30)
              .then(() => offer('Any news?'))
              .then(() => controller.abort());
          },
        });
        expect(sent).toEqual(['later']);
        expect(replyText(outputs)).not.toContain('Any news?');
      });

      it('keeps a message held while the end of the follow-up checks the queue', async () => {
        const sent: SteerOutcome[] = [];
        const { steering, offer } = steeringInto(sent);
        let claims = 0;
        const outputs = await collect('#ownfollowup', {
          provider: holding,
          steering,
          inbox: {
            take: async () => {
              claims += 1;
              if (claims === 2) await offer('Any news?');
              return null;
            },
          },
        });
        expect(sent).toEqual(['later']);
        expect(replyText(outputs)).not.toContain('Any news?');
      });

      it('sends a held message as a new prompt once it has waited for the ceiling, and the turn ends normally', async () => {
        const sent: SteerOutcome[] = [];
        const { steering, offer } = steeringInto(sent);
        let asking = false;
        const askUntilTaken = async () => {
          while ((await offer('Any news?')) === 'later') await delay(50);
        };
        const outputs = await collect('#ownfollowup #nocycleend', {
          provider: impatient,
          steering,
          onOutput: (output) => {
            if (output.kind !== 'tool_started' || asking) return;
            asking = true;
            void askUntilTaken();
          },
        });

        expect(sent.at(-1)).toBe('overdue');
        expect(sent.slice(0, -1).every((outcome) => outcome === 'later')).toBe(true);
        expect(sent.length).toBeGreaterThan(2);
        expect(replyText(outputs)).toContain('FIRST-DONE.');
        expect(replyText(outputs)).toContain('prompt=Any news?');
        expect(replyText(outputs).match(/prompt=Any news\?/g)).toHaveLength(1);
      });

      it('sends a held message as a new prompt at once when the ceiling is zero', async () => {
        const sent: SteerOutcome[] = [];
        const { steering, offer } = steeringInto(sent);
        let asked = false;
        const outputs = await collect('#ownfollowup #nocycleend', {
          provider: unwaiting,
          steering,
          onOutput: (output) => {
            const done = output.kind === 'text_delta' && output.delta.includes('FIRST-DONE.');
            if (!done || asked) return;
            asked = true;
            void offer('Any news?');
          },
        });

        expect(sent).toEqual(['overdue']);
        expect(replyText(outputs).match(/prompt=Any news\?/g)).toHaveLength(1);
      });

      it('sends a message claimed from the inbox at the end of the follow-up', async () => {
        const waiting = ['Queued while it ran'];
        let claims = 0;
        const outputs: ProviderOutput[] = [];
        for await (const output of claude.run({
          prompt: '#ownfollowup',
          history: [],
          settings,
          signal: new AbortController().signal,
          inbox: {
            take: async () => {
              claims += 1;
              const message = claims === 1 ? undefined : waiting.shift();
              return message === undefined ? null : { message };
            },
          },
        })) {
          outputs.push(output);
        }
        expect(replyText(outputs)).toContain('prompt=Queued while it ran');
      });
    });

    it.each([false, true])(
      'sends a message during background work with attachments=%s',
      async (rich) => {
        let send: ((text: ProviderMessage) => Promise<SteerOutcome>) | null = null;
        const delivered: SteerOutcome[] = [];
        const steering: SteerRequests = {
          attach(sender) {
            send = sender;
            return () => {
              send = null;
            };
          },
        };
        let waits = 0;
        const outputs = await collect('#backgroundforever', {
          steering,
          onOutput: (output, controller) => {
            if (output.kind !== 'background_work' || output.agents === 0) return;
            waits += 1;
            if (waits === 1)
              void send?.(
                rich
                  ? {
                      text: '#blocks',
                      attachments: [
                        {
                          name: 'screen.png',
                          mediaType: 'image/png',
                          kind: 'image',
                          data: Buffer.from('pixels'),
                        },
                      ],
                    }
                  : 'Any news?',
              ).then((ok) => delivered.push(ok));
            else controller.abort();
          },
        });

        expect(delivered).toEqual([true]);
        if (!rich) expect(replyText(outputs)).toContain('prompt=Any news?');
        if (rich) expect(replyText(outputs)).toContain('image:image/png:8');
        expect(backgroundReports(outputs).map((output) => output.agents)).toEqual([1, 0, 1]);
      },
    );
  },
);
