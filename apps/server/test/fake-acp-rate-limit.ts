import { existsSync, readFileSync, rmSync } from 'node:fs';
import * as acp from '@agentclientprotocol/sdk/unstable';

type Update = (value: acp.SessionUpdate) => Promise<void>;
type Say = (chunk: string) => Promise<void>;

export const RATE_LIMIT_TRIGGER = '#ratelimit';
export const USAGE_LIMIT_TRIGGER = '#usagelimit';
const USAGE_LIMIT_ONCE_TRIGGER = '#usagelimitonce';
const PARTIAL_REPLY = 'Partial work before the limit.';

const RESUME_MARK = 'Your usage limit has reset';

function usageLimitError(): acp.RequestError {
  return acp.RequestError.internalError({ errorKind: 'rate_limit' }, "You've hit your usage limit");
}

async function onceTurn(text: string, say: Say): Promise<acp.StopReason> {
  const armed = process.env.FAKE_ACP_USAGE_LIMIT_ONCE;
  if (armed && existsSync(armed)) {
    rmSync(armed);
    await say(PARTIAL_REPLY);
    throw usageLimitError();
  }
  await say(
    `Finished after the reset, resume note ${text.includes(RESUME_MARK) ? 'given' : 'missing'}.`,
  );
  return 'end_turn';
}

function recordedUpdate(): acp.SessionUpdate | null {
  const file = process.env.FAKE_ACP_RATE_LIMIT;
  if (!file) return null;
  const recorded = JSON.parse(readFileSync(file, 'utf8')) as { update: acp.SessionUpdate };
  return recorded.update;
}

export async function rateLimitTurn(
  text: string,
  update: Update,
  say: Say,
): Promise<acp.StopReason | null> {
  if (text.includes(USAGE_LIMIT_ONCE_TRIGGER)) return onceTurn(text, say);
  if (!text.includes(RATE_LIMIT_TRIGGER)) return null;
  const recorded = recordedUpdate();
  if (recorded) await update(recorded);
  if (text.includes(USAGE_LIMIT_TRIGGER)) throw usageLimitError();
  await say('ok');
  return 'end_turn';
}
