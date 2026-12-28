import type * as acp from '@agentclientprotocol/sdk/unstable';
import { z } from 'zod';
import type {
  ModeRequests,
  ProviderMessage,
  ProviderTurn,
  SteerRequests,
  TakenMessage,
} from '../../providers/provider.ts';

import type { AttachmentFolder } from './attachment-files.ts';
import type { PromptSupport } from './attachment-parts.ts';
import { followUpBlocks } from './conversation-prompt.ts';
import type { TurnStop } from './turn-stop.ts';

type Requester = Pick<acp.ClientContext, 'request'>;

export const STEER_METHOD = '_session/steering';

const advertisedSchema = z.object({ steering: z.object({ supported: z.literal(true) }) });
const steerResponseSchema = z.object({ outcome: z.string() });
const IN_AGENT_CONVERSATION: ReadonlySet<string> = new Set(['injected', 'accepted', 'queued']);

export function steeringSupported(init: acp.InitializeResponse): boolean {
  return advertisedSchema.safeParse(init._meta).success;
}

export interface PromptFiles {
  support: PromptSupport;
  folder: AttachmentFolder;
}

async function steer(
  ctx: Requester,
  sessionId: string,
  message: ProviderMessage,
  prompt: PromptFiles,
): Promise<boolean | 'later'> {
  const paths =
    typeof message === 'string'
      ? undefined
      : await prompt.folder.prepare(message.attachments, prompt.support).catch(() => null);
  if (paths === null) return false;
  const response = await ctx
    .request<unknown, unknown>(STEER_METHOD, {
      sessionId,
      prompt:
        typeof message === 'string'
          ? [{ type: 'text', text: message }]
          : followUpBlocks(message.text, {
              attachments: message.attachments,
              support: prompt.support,
              ...(paths ? { paths } : {}),
            }),
      _meta: { steering: { idleBehavior: 'promptRequired' } },
    })
    .catch(() => null);
  const parsed = steerResponseSchema.safeParse(response);
  if (parsed.success && parsed.data.outcome === 'later') return 'later';
  return parsed.success && IN_AGENT_CONVERSATION.has(parsed.data.outcome);
}

export function attachSteering(
  ctx: Requester,
  init: acp.InitializeResponse,
  sessionId: string,
  steering: SteerRequests | undefined,
  prompt: PromptFiles,
  modes?: Pick<ModeRequests, 'settled'>,
  ready?: () => Promise<boolean>,
): () => void {
  if (!steering) return () => undefined;
  if (!steeringSupported(init)) {
    steering.cannotSteer?.();
    return () => undefined;
  }
  return steering.attach(async (text, receipt) => {
    if (receipt?.parkedOnly) return false;
    await modes?.settled();
    if (ready && !(await ready())) return false;
    return steer(ctx, sessionId, text, prompt);
  });
}

export async function nextMessage(
  turn: ProviderTurn,
  stopReason: TurnStop,
  signal: AbortSignal,
): Promise<TakenMessage | null> {
  if (!turn.inbox || stopReason !== 'end_turn' || signal.aborted) return null;
  return turn.inbox.take();
}

export function untilFailure(sent: Promise<unknown>): Promise<never> {
  return sent.then(() => new Promise<never>(() => undefined));
}
