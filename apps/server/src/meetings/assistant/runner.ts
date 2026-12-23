import type * as acp from '@agentclientprotocol/sdk/unstable';
import { methods } from '@agentclientprotocol/sdk/unstable';
import {
  isGatedProvider,
  needsGatedProvider,
  type GatedProviderId,
} from '@spark-outpost/contracts';
import { agentDefinitions } from '../../agents/acp/agents.ts';
import { attachmentParts, type PromptSupport } from '../../agents/acp/attachment-parts.ts';
import { promptSupport } from '../../agents/acp/conversation-prompt.ts';
import { planConfig } from '../../agents/acp/session-config.ts';
import type { PolisherDeps } from '../../composer-polish/polisher.ts';
import { withReadOnlySession } from '../../composer-polish/run-polish.ts';
import { acpV2Enabled } from '../../persistence/acp-v2-settings.ts';
import type { Db } from '../../persistence/db.ts';
import { meetingModelView } from '../model-settings.ts';
import type { Evidence } from './context.ts';

export type Dependencies = Pick<PolisherDeps, 'secrets' | 'locateCli' | 'fake'>;
export class AssistantError extends Error {}

type Reply = (input: Evidence, update: (text: string) => void) => Promise<string>;

export function meetingBlocks(
  { prompt, files }: Pick<Evidence, 'prompt' | 'files'>,
  support: PromptSupport,
) {
  const blocks: acp.ContentBlock[] = [{ type: 'text', text: prompt }];
  for (const file of files) {
    const supported = attachmentParts(file, support).filter((part) => typeof part !== 'string');
    if (supported.length) blocks.push(...supported);
    else blocks.push({ type: 'text', text: JSON.stringify({ unavailableAttachment: file.name }) });
  }
  return blocks;
}

async function stream(session: acp.ActiveSession, update: (text: string) => void) {
  let text = '';
  for (;;) {
    const event = await session.nextUpdate();
    if (event.kind === 'stop') return text.trim();
    if (event.update.sessionUpdate === 'tool_call')
      throw new AssistantError('Meeting replies cannot use tools.');
    if (
      event.update.sessionUpdate === 'agent_message_chunk' &&
      event.update.content.type === 'text'
    ) {
      text += event.update.content.text;
      update(text);
    }
  }
}

function open(
  db: Db,
  workspaceId: string,
  deps: Dependencies,
  provider: GatedProviderId,
  model: string | null,
  effort: string | null,
) {
  const definition = agentDefinitions[provider];
  const stop = new AbortController();
  let ready!: (reply: Reply) => void;
  const started = new Promise<Reply>((resolve) => {
    ready = resolve;
  });
  const run = acpV2Enabled(db, workspaceId).then((acpV2) =>
    withReadOnlySession(
      definition,
      {
        ...deps,
        acpV2,
        model,
        signal: stop.signal,
        timeoutMs: 6 * 60 * 60_000,
      },
      async ({ ctx, session, init }) => {
        const options = session.newSessionResponse.configOptions ?? [];
        const { changes } = planConfig(options, [{ category: 'thought_level', value: effort }]);
        for (const change of changes)
          await ctx.request(methods.agent.session.setConfigOption, {
            sessionId: session.sessionId,
            ...change,
          });
        const support = promptSupport(init, definition.cli === 'claude');
        let sharedFiles = false;
        ready(async ({ prompt, files }, update) => {
          const blocks = meetingBlocks({ prompt, files: sharedFiles ? [] : files }, support);
          const [text, result] = await Promise.all([
            stream(session, update),
            session.prompt(blocks),
          ]);
          if (!text || result.stopReason !== 'end_turn')
            throw new AssistantError('The answer was interrupted. Ask again.');
          sharedFiles = true;
          return text;
        });
        if (!stop.signal.aborted)
          await new Promise<void>((resolve) =>
            stop.signal.addEventListener('abort', () => resolve(), { once: true }),
          );
      },
    ),
  );
  const exited = run.then(() => {
    throw new Error('Meeting session closed.');
  });
  exited.catch(() => undefined);
  const reply = Promise.race([started, exited]);
  reply.catch(() => undefined);
  return { reply, exited, close: () => stop.abort() };
}

export function createRunner(db: Db, workspaceId: string, deps: Dependencies) {
  let current: { key: string; session: ReturnType<typeof open> } | null = null;
  let revision = 0;
  let preparing: ReturnType<typeof openTarget> | null = null;
  function close() {
    revision++;
    preparing = null;
    current?.session.close();
    current = null;
  }
  function prepare() {
    if (preparing) return preparing;
    const task = openTarget().finally(() => {
      if (preparing === task) preparing = null;
    });
    preparing = task;
    return task;
  }
  async function openTarget() {
    const at = revision;
    const { questionsOn: target } = await meetingModelView(db, workspaceId);
    if (at !== revision) throw new Error('Meeting session changed.');
    if (!target || !isGatedProvider(target.provider))
      throw new AssistantError(needsGatedProvider('Meeting assistant'));
    const key = JSON.stringify(target);
    if (current?.key === key) return current.session;
    current?.session.close();
    const session = open(db, workspaceId, deps, target.provider, target.model, target.effort);
    current = { key, session };
    session.exited.catch(() => {
      if (current?.session === session) current = null;
    });
    return session;
  }
  return {
    warm() {
      if (!deps.fake) void prepare().catch(() => undefined);
    },
    close,
    async answer(input: Evidence, update: (text: string) => void) {
      if (deps.fake) return 'Sample reply: ' + input.question;
      const at = revision;
      const timeout = AbortSignal.timeout(90_000);
      const limit = new Promise<never>((_, reject) =>
        timeout.addEventListener(
          'abort',
          () => reject(new AssistantError('The provider took too long. Ask again.')),
          { once: true },
        ),
      );
      try {
        const session = await Promise.race([prepare(), limit]);
        const reply = await Promise.race([session.reply, limit]);
        if (revision !== at) throw new Error('Meeting session changed.');
        return await Promise.race([reply(input, update), session.exited, limit]);
      } catch (error) {
        if (revision === at) close();
        throw error;
      }
    },
  };
}
