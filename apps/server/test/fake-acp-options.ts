import * as acp from '@agentclientprotocol/sdk/unstable';
import { legacySession, recordMethod } from './fake-acp-sessions.ts';

export function fakeSessionOptions(
  configOptions: acp.SessionConfigOption[],
  config: Record<string, string>,
): acp.SessionOptionsResponse | Promise<acp.SessionOptionsResponse> {
  recordMethod('session/options');
  const behaviour = process.env.FAKE_ACP_OPTIONS;
  if (behaviour === 'fail') throw acp.RequestError.internalError();
  if (behaviour === 'hang') return new Promise(() => undefined);
  if (behaviour === 'malformed') {
    return {
      configOptions: [{ id: 'model', type: 'select' }],
    } as unknown as acp.SessionOptionsResponse;
  }
  if (behaviour === 'no-efforts') {
    return { configOptions: configOptions.filter((option) => option.category !== 'thought_level') };
  }
  if (process.env.FAKE_ACP_LEGACY) return { modes: legacySession(config).modes };
  return { configOptions };
}
