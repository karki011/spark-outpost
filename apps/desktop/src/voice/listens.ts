import type { VoiceEffects } from './voice-effects.ts';

export function createListens({ helper, sendTo }: Pick<VoiceEffects, 'helper' | 'sendTo'>) {
  const owners = new Map<string, number>();
  const stopping = new Set<string>();
  const starting = new Set<{ owner: number }>();

  const end = (id: string) => {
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
    begin(owner: number) {
      const start = { owner };
      starting.add(start);
      return () => starting.delete(start);
    },
    add: (id: string, owner: number) => void owners.set(id, owner),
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
      owners.clear();
      stopping.clear();
      for (const [id, owner] of failed) sendTo(owner, { kind: 'error', id, error: 'failed' });
    },
  };
}
