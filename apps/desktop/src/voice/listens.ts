import type { VoiceEvent, VoicePurpose, VoiceHelperMessage } from '@spark-outpost/contracts';
import type { VoiceEffects } from './voice-effects.ts';

export function createListens({ helper, sendTo }: Pick<VoiceEffects, 'helper' | 'sendTo'>) {
  const owners = new Map<string, number>();
  const purposes = new Map<string, VoicePurpose>();
  const stopping = new Set<string>();
  const starting = new Set<{ owner: number }>();

  const end = (id: string) => {
    purposes.delete(id);
    owners.delete(id);
    stopping.delete(id);
  };

  const cancel = (id: string) => {
    const owner = owners.get(id);
    if (owner === undefined) return;
    end(id);
    helper.send({ op: 'cancel', id });
    sendTo(owner, { kind: 'cancelled', id });
  };

  return {
    route(message: VoiceHelperMessage, done: () => void) {
      if (message.id === null) return;
      const id = message.id;
      const owner = owners.get(id);
      if (owner === undefined) return;
      const purpose = purposes.get(id);
      const send = (event: VoiceEvent) => sendTo(owner, event, purpose);
      const finish = (event: VoiceEvent) => {
        end(id);
        send(event);
        done();
      };
      switch (message.event) {
        case 'level':
          return send({ kind: 'level', id, level: message.level });
        case 'speech':
          return send({ kind: 'speech', id });
        case 'partial':
          return send({ kind: 'partial', id, text: message.text });
        case 'final':
          return finish({
            kind: 'final',
            id,
            ...(purpose === 'command' && message.suggestion && { suggestion: message.suggestion }),
            text: message.text,
            reason: message.reason,
          });
        case 'cancelled':
          return finish({ kind: 'cancelled', id });
        case 'error':
          return finish({ kind: 'error', id, error: message.error });
        default:
          return undefined;
      }
    },
    begin(owner: number) {
      const start = { owner };
      starting.add(start);
      return () => starting.delete(start);
    },
    add(id: string, owner: number, purpose: VoicePurpose) {
      owners.set(id, owner);
      purposes.set(id, purpose);
    },
    owner: (id: string) => owners.get(id),
    active: () => owners.size > 0,
    latest: () => [...owners.keys()].at(-1),
    stopping: (id: string) => stopping.has(id),
    end,
    cancel,
    stop(id: string) {
      if (!owners.has(id)) return;
      stopping.add(id);
      helper.send({ op: 'stop', id });
    },
    cancelAll(owner?: number) {
      for (const start of [...starting])
        if (owner === undefined || start.owner === owner) starting.delete(start);
      for (const [id, each] of [...owners]) if (owner === undefined || each === owner) cancel(id);
    },
    failAll() {
      const failed = [...owners];
      purposes.clear();
      owners.clear();
      stopping.clear();
      for (const [id, owner] of failed) sendTo(owner, { kind: 'error', id, error: 'failed' });
    },
  };
}
