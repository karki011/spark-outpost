export interface BackStack {
  open(close: () => void): () => void;
}

export interface HistoryHost {
  depth(): number;
  push(depth: number): void;
  go(delta: number): void;
  onPop(listener: () => void): void;
}

export interface CloseWatcherLike {
  onclose: (() => void) | null;
  destroy(): void;
}

interface Layer {
  close: () => void;
}

export function createHistoryStack(host: HistoryHost): BackStack {
  const layers: Layer[] = [];
  let unwinding = false;
  let listening = false;

  const sync = () => {
    if (unwinding) return;
    const depth = host.depth();
    if (depth > layers.length) {
      unwinding = true;
      host.go(layers.length - depth);
      return;
    }
    for (let next = depth + 1; next <= layers.length; next += 1) host.push(next);
  };

  const onPop = () => {
    if (unwinding) {
      unwinding = false;
      sync();
      return;
    }
    const depth = host.depth();
    while (layers.length > depth) layers.pop()!.close();
    sync();
  };

  return {
    open(close) {
      const layer = { close };
      layers.push(layer);
      if (!listening) {
        listening = true;
        host.onPop(onPop);
      }
      sync();
      return () => {
        const index = layers.indexOf(layer);
        if (index < 0) return;
        layers.splice(index, 1);
        sync();
      };
    },
  };
}

export function createWatcherStack(watch: () => CloseWatcherLike): BackStack {
  return {
    open(close) {
      const watcher = watch();
      watcher.onclose = close;
      return () => {
        watcher.onclose = null;
        watcher.destroy();
      };
    },
  };
}
