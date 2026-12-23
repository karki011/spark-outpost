import { createHash } from 'node:crypto';
import type { RunEvent } from '@spark-outpost/contracts';
import { createRedactionFilter } from '../audit/redact-stream.ts';
import { createTitleFilter } from '../titles/title-line.ts';
import { newId } from '../persistence/ids.ts';
import type { AgentMessageRef } from '../persistence/run-events.ts';
import type { MessagePhase, ProviderOutput } from '../providers/provider.ts';
import { runEvents } from './run-events.ts';

interface ReplyResult {
  text: string;
  messageId: string | null;
  finalReply: string | null;
  agentMessages: AgentMessageRef[];
}

type TextDelta = Extract<ProviderOutput, { kind: 'text_delta' }>;
interface ReplyText {
  soFar(): { shown: string; held: number };
  write(output: TextDelta): Promise<void>;
  releaseWord(): Promise<void>;
  flush(): Promise<void>;
  endTitle(): Promise<{ title: string | null } | null>;
  say(delta: string): Promise<void>;
  mark(phase: MessagePhase | undefined, held: number): boolean;
  noteAgent(output: Extract<ProviderOutput, { kind: 'text_delta' }>): void;
  text(): string;
  result(): ReplyResult;
}

const MESSAGE_SEPARATOR = '\n\n';

function fingerprint(text: string): string {
  return `sha256:${createHash('sha256').update(text).digest('hex')}`;
}

export function createReplyText(
  append: (event: RunEvent) => Promise<unknown>,
  secrets: readonly string[] = [],
  hideTitle = false,
): ReplyText {
  let messageId: string | null = null;
  let text = '';
  let finalStart: number | null = null;
  let inFinal = false;
  const agentTexts = new Map<string, string>();
  const finalReply = () => (finalStart === null ? null : text.slice(finalStart).trim() || null);
  let redaction = createRedactionFilter(secrets);
  let titles = hideTitle ? createTitleFilter() : null;
  const phases = new Map<string, MessagePhase | undefined>();
  const pending = () => redaction.pending() + (titles?.pending() ?? 0);
  const clean = (delta: string) => (titles ? titles.push(delta) : delta);
  let lastWork: Promise<unknown> = Promise.resolve();
  const inTurn = <Result>(work: () => Promise<Result>): Promise<Result> => {
    const working = lastWork.then(work);
    lastWork = working.catch(() => undefined);
    return working;
  };
  const writeDelta = async (output: TextDelta) => {
    reply.noteAgent(output);
    if (output.messageId && !phases.has(output.messageId))
      phases.set(output.messageId, output.phase);
    if (output.replace && output.messageId) {
      redaction = createRedactionFilter(secrets);
      titles = hideTitle ? createTitleFilter() : null;
      finalStart = null;
      inFinal = false;
      text = '';
      let first = true;
      for (const [id, raw] of agentTexts) {
        const starts = reply.mark(phases.get(id), pending());
        if (!first) titles?.endMessage(redaction.pending());
        if (starts) titles?.startMessage(redaction.pending());
        text += clean(redaction.push((first ? '' : MESSAGE_SEPARATOR) + raw));
        first = false;
      }
      if (messageId) await append(runEvents.activity(messageId, 'spark.reply.replace', { text }));
      else {
        const shown = text;
        text = '';
        await reply.say(shown);
      }
      return;
    }
    const starts = reply.mark(output.phase, pending());
    if (output.newMessage) titles?.endMessage(redaction.pending());
    if (starts) titles?.startMessage(redaction.pending());
    await reply.say(clean(redaction.push(output.delta)));
  };
  const reply: ReplyText = {
    soFar() {
      const fromTitle = titles?.heldFromTitle() ?? 0;
      return {
        shown: text,
        held: fromTitle > 0 ? (titles?.pending() ?? 0) - fromTitle : pending(),
      };
    },
    releaseWord: () => inTurn(() => reply.say(clean(redaction.releaseWord()))),
    flush: () => inTurn(() => reply.say(clean(redaction.finish()))),
    async endTitle() {
      if (!titles) return null;
      const ending = titles.finish();
      await reply.say(ending.text);
      return ending;
    },
    write: (output) => inTurn(() => writeDelta(output)),
    async say(delta) {
      if (!delta) return;
      if (!messageId) {
        messageId = newId();
        await append(runEvents.textStart(messageId));
      }
      text += delta;
      await append(runEvents.textContent(messageId, delta));
    },
    mark(phase, held) {
      const final = phase === 'final';
      const starts = final && !inFinal;
      if (starts) finalStart = text.length + held;
      inFinal = final;
      return starts;
    },
    noteAgent(output) {
      if (!output.messageId) return;
      const raw = output.newMessage ? output.delta.slice(MESSAGE_SEPARATOR.length) : output.delta;
      agentTexts.set(
        output.messageId,
        output.replace ? raw : (agentTexts.get(output.messageId) ?? '') + raw,
      );
    },
    text: () => text,
    result: () => ({
      text,
      messageId,
      finalReply: finalReply(),
      agentMessages: [...agentTexts].map(([id, said]) => ({ id, fingerprint: fingerprint(said) })),
    }),
  };
  return reply;
}
