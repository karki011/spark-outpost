import { setTimeout as delay } from 'node:timers/promises';
import * as acp from '@agentclientprotocol/sdk/unstable';
import { z } from 'zod';

const meta = z.record(z.string(), z.unknown()).nullish();

const choiceSchema = z.looseObject({
  value: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  _meta: meta,
});

const choiceGroupSchema = z.looseObject({
  group: z.string(),
  name: z.string(),
  options: z.array(choiceSchema),
});

const described = {
  id: z.string().min(1),
  name: z.string(),
  description: z.string().nullish(),
  category: z.string().nullish(),
  _meta: meta,
};

const configOptionSchema = z.discriminatedUnion('type', [
  z.looseObject({
    ...described,
    type: z.literal('select'),
    currentValue: z.string(),
    options: z.union([z.array(choiceSchema), z.array(choiceGroupSchema)]),
  }),
  z.looseObject({ ...described, type: z.literal('boolean'), currentValue: z.boolean() }),
]);

const sessionOptionsSchema = z.looseObject({
  configOptions: z.array(configOptionSchema).nullish(),
});

export type OfferedOptions = Pick<acp.SessionOptionsResponse, 'configOptions' | 'modes'>;

export function advertisesSessionOptions(init: acp.InitializeResponse): boolean {
  const capability = init.agentCapabilities?.sessionCapabilities?.options;
  return capability !== undefined && capability !== null;
}

export function parseSessionOptions(response: unknown): OfferedOptions | null {
  return sessionOptionsSchema.safeParse(response).success ? (response as OfferedOptions) : null;
}

export const SESSION_OPTIONS_WAIT_MS = 15_000;

export async function readSessionOptions(
  ctx: Pick<acp.ClientContext, 'request'>,
  init: acp.InitializeResponse,
  session: Pick<acp.NewSessionRequest, 'cwd' | '_meta'>,
  waitMs = SESSION_OPTIONS_WAIT_MS,
): Promise<OfferedOptions | null> {
  if (!advertisesSessionOptions(init)) return null;
  const waited = new AbortController();
  const response: unknown = await Promise.race([
    ctx
      .request(acp.methods.agent.session.options, {
        cwd: session.cwd,
        ...(session._meta ? { _meta: session._meta } : {}),
      })
      .catch(() => null),
    delay(waitMs, null, { signal: waited.signal }).catch(() => null),
  ]);
  waited.abort();
  return parseSessionOptions(response);
}
