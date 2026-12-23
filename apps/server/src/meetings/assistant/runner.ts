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
import { withReadOnlySession, type PolishRunOptions } from '../../composer-polish/run-polish.ts';
import { acpV2Enabled } from '../../persistence/acp-v2-settings.ts';
import type { Db } from '../../persistence/db.ts';
import { meetingModelView } from '../model-settings.ts';
import type { Evidence } from './context.ts';

export type Dependencies = Pick<PolisherDeps, 'secrets' | 'locateCli' | 'fake'> &
  Pick<PolishRunOptions, 'launch' | 'env'>;

const CLOSE_LIMIT_MS = 5_000;
export const SESSION_PROMPT_CHARS = 400_000;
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
  const finish = new AbortController();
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
        if (!finish.signal.aborted)
          await new Promise<void>((resolve) =>
            finish.signal.addEventListener('abort', () => resolve(), { once: true }),
          );
        await ctx.notify(methods.agent.session.cancel, { sessionId: session.sessionId });
      },
    ),
  );
  const exited = run.then(() => {
    throw new Error('Meeting session closed.');
  });
  exited.catch(() => undefined);
  const reply = Promise.race([started, exited]);
  reply.catch(() => undefined);
  async function close() {
    finish.abort();
    const limit = setTimeout(() => stop.abort(), CLOSE_LIMIT_MS);
    await run.catch(() => undefined);
    clearTimeout(limit);
  }
  return { reply, exited, close };
}

export function createRunner(db: Db, workspaceId: string, deps: Dependencies) {
  let current: { key: string; session: ReturnType<typeof open> } | null = null;
  let revision = 0;
  let sent = 0;
  const closing = new Set<Promise<void>>();
  let preparing: ReturnType<typeof openTarget> | null = null;
  function close() {
    revision++;
    preparing = null;
    retire();
  }
  function retire() {
    if (!current) return;
    const ending = current.session.close().finally(() => closing.delete(ending));
    closing.add(ending);
    current = null;
    sent = 0;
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
    retire();
    sent = 0;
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
    async closed() {
      await Promise.all(closing);
    },
    async answer(input: Evidence, update: (text: string) => void) {
      if (deps.fake) return 'Sample reply: ' + input.question;
      if (sent > 0 && sent + input.prompt.length > SESSION_PROMPT_CHARS) close();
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
        sent += input.prompt.length;
        return await Promise.race([reply(input, update), session.exited, limit]);
      } catch (error) {
        if (revision === at) close();
        throw error;
      }
    },
  };
}
