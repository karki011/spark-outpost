import { useCallback, useState } from 'react';

const FOLDS_KEY = 'spark-outpost.panel-folds';

type Folds = Record<string, boolean>;

function readFolds(): Folds {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? '{}');
    if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {};
    return Object.fromEntries(
      Object.entries(saved as Record<string, unknown>).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
      ),
    );
  } catch {
    return {};
  }
}

function saveFold(key: string, open: boolean): void {
  try {
    localStorage.setItem(FOLDS_KEY, JSON.stringify({ ...readFolds(), [key]: open }));
  } catch {
    return;
  }
}

export interface Folded {
  isOpen(key: string, fallback: boolean): boolean;
  toggle(key: string, fallback: boolean): void;
}

export function useFolds(scope: string): Folded {
  const [folds, setFolds] = useState<Folds>(readFolds);
  const isOpen = (key: string, fallback: boolean) => folds[`${scope}:${key}`] ?? fallback;
  const toggle = useCallback(
    (key: string, fallback: boolean) => {
      const id = `${scope}:${key}`;
      const next = !(readFolds()[id] ?? fallback);
      saveFold(id, next);
      setFolds((current) => ({ ...current, [id]: next }));
    },
    [scope],
  );
  return { isOpen, toggle };
}
