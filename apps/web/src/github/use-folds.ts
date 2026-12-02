import { useState } from 'react';

export interface Folds {
  isFolded: (key: string) => boolean;
  toggle: (key: string) => void;
}

export function useFolds(
  initial: readonly string[],
  openId: string | null,
  openKeys: readonly string[],
): Folds {
  const [folded, setFolded] = useState(() => new Set(initial));
  const [shownFor, setShownFor] = useState<string | null>(null);
  if (openId !== shownFor) {
    setShownFor(openId);
    if (openKeys.some((key) => folded.has(key)))
      setFolded((current) => new Set([...current].filter((key) => !openKeys.includes(key))));
  }
  return {
    isFolded: (key) => folded.has(key),
    toggle: (key) =>
      setFolded((current) => {
        const next = new Set(current);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
  };
}
