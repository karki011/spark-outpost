import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import type { ProtocolObserver, ProviderOutput, ProviderTurn } from '../../providers/provider.ts';
import { objectFields } from './object-fields.ts';
import { SDK_MESSAGE_METHOD } from './request-usage.ts';

export const FIRST_USAGE_UPDATE = 'first usage update';
export const FIRST_SDK_MESSAGE = 'first sdk message';

type SeeUpdate = (update: SessionUpdate) => Promise<void>;

export interface PromptSent {
  sent(): ProviderOutput[];
  seeing(see: SeeUpdate): SeeUpdate;
  watching(audit: ProtocolObserver | undefined): ProtocolObserver;
}

export function createPromptSent(agent: string, clock: ProviderTurn['clock']): PromptSent {
  let sent = false;
  let usageSeen = false;
  let sdkSeen = false;
  return {
    sent() {
      if (sent) return [];
      sent = true;
      return [{ kind: 'prompt_sent', agent }];
    },
    seeing(see) {
      return (update) => {
        if (sent && !usageSeen && update.sessionUpdate === 'usage_update') {
          usageSeen = true;
          clock?.mark(FIRST_USAGE_UPDATE);
        }
        return see(update);
      };
    },
    watching(audit) {
      return {
        message(direction, message, marks) {
          if (sent && !sdkSeen && objectFields(message).method === SDK_MESSAGE_METHOD) {
            sdkSeen = true;
            clock?.mark(FIRST_SDK_MESSAGE);
          }
          audit?.message(direction, message, marks);
        },
        stderr: (chunk) => audit?.stderr(chunk),
      };
    },
  };
}
