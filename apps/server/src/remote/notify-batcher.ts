interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const REAL_TIMERS: Timers = {
  set: (run, ms) => {
    const timer = setTimeout(run, ms);
    timer.unref();
    return timer;
  },
  clear: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

export class NotifyBatcher<Item> {
  private readonly waiting = new Map<string, { items: Item[]; timer: unknown }>();

  constructor(
    private readonly batchMs: number,
    private readonly flush: (key: string, items: Item[]) => void,
    private readonly timers: Timers = REAL_TIMERS,
  ) {}

  add(key: string, item: Item): void {
    const batch = this.waiting.get(key);
    if (batch) {
      batch.items.push(item);
      return;
    }
    const timer = this.timers.set(() => this.release(key), this.batchMs);
    this.waiting.set(key, { items: [item], timer });
  }

  release(key: string): void {
    const batch = this.waiting.get(key);
    if (!batch) return;
    this.timers.clear(batch.timer);
    this.waiting.delete(key);
    this.flush(key, batch.items);
  }

  releaseAll(): void {
    for (const key of [...this.waiting.keys()]) this.release(key);
  }
}
