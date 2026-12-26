import type { VoiceEvent, VoiceHelperMessage } from '@spark-outpost/contracts';
import type { VoiceEffects } from './voice-effects.ts';

export function createListens({ helper, sendTo }: Pick<VoiceEffects, 'helper' | 'sendTo'>) {
  const owners = new Map<string, number>();
  const commands = new Set<string>();
  const stopping = new Set<string>();
  const starting = new Set<{ owner: number }>();

  const end = (id: string) => {
    commands.delete(id);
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
      const command = commands.has(id);
      const send = (event: VoiceEvent) => sendTo(owner, event, command);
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
          return finish({ kind: 'final', id, text: message.text, reason: message.reason });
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
    add(id: string, owner: number, command: boolean) {
      owners.set(id, owner);
      if (command) commands.add(id);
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
      commands.clear();
      owners.clear();
      stopping.clear();
      for (const [id, owner] of failed) sendTo(owner, { kind: 'error', id, error: 'failed' });
    },
  };
}
