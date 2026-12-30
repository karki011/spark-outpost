export interface BackStack {
  open(close: () => void, rank: number): () => void;
}

export type EntryMark = 'guard' | 'base' | null;

export interface HistoryHost {
  mark(): EntryMark;
  setBase(): void;
  pushGuard(): void;
  url(): string;
  setUrl(url: string): void;
  back(): void;
  onPop(listener: () => void): void;
}

export interface CloseWatcherLike {
  onclose: (() => void) | null;
  destroy(): void;
}

interface Layer {
  close: () => void;
  rank: number;
}

function addByRank(layers: Layer[], layer: Layer): void {
  const above = layers.findIndex((other) => other.rank > layer.rank);
  if (above < 0) layers.push(layer);
  else layers.splice(above, 0, layer);
}

function removeLayer(layers: Layer[], layer: Layer): boolean {
  const index = layers.indexOf(layer);
  if (index < 0) return false;
  layers.splice(index, 1);
  return true;
}

export function createHistoryStack(host: HistoryHost): BackStack {
  const layers: Layer[] = [];
  let unwinding = false;
  let listening = false;
  let onGuard = false;
  let carriedUrl: string | null = null;

  const stepBack = () => {
    unwinding = true;
    host.back();
  };

  const sync = () => {
    if (unwinding) return;
    const mark = host.mark();
    if (mark === null && onGuard) {
      carriedUrl = host.url();
      stepBack();
      return;
    }
    if (layers.length === 0) {
      if (mark === 'guard') stepBack();
      return;
    }
    if (mark === 'guard') return;
    if (mark !== 'base') host.setBase();
    host.pushGuard();
    onGuard = true;
  };

  const land = () => {
    unwinding = false;
    if (carriedUrl !== null) host.setUrl(carriedUrl);
    carriedUrl = null;
  };

  const onPop = () => {
    if (unwinding) land();
    else if (host.mark() === 'base') layers.pop()?.close();
    onGuard = host.mark() === 'guard';
    sync();
  };

  return {
    open(close, rank) {
      const layer = { close, rank };
      addByRank(layers, layer);
      if (!listening) {
        listening = true;
        host.onPop(onPop);
      }
      sync();
      return () => {
        if (removeLayer(layers, layer)) sync();
      };
    },
  };
}

export function createWatcherStack(watch: () => CloseWatcherLike): BackStack {
  const layers: Layer[] = [];
  const watchers: CloseWatcherLike[] = [];
  return {
    open(close, rank) {
      const layer = { close, rank };
      addByRank(layers, layer);
      const watcher = watch();
      watcher.onclose = () => {
        watchers.splice(watchers.indexOf(watcher), 1);
        layers.pop()?.close();
      };
      watchers.push(watcher);
      return () => {
        if (!removeLayer(layers, layer)) return;
        const spare = watchers.pop();
        if (!spare) return;
        spare.onclose = null;
        spare.destroy();
      };
    },
  };
}
