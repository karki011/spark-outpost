import { useCallback, useEffect, useState } from 'react';
import { CheckIcon } from '../ui/icons.tsx';

const COPIED_MS = 1600;

export function useCopiedUrl(): [boolean, () => void] {
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (copied === 0) return;
    const timer = setTimeout(() => setCopied(0), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const flash = useCallback(() => setCopied((count) => count + 1), []);
  return [copied > 0, flash];
}

export function CopiedUrl({ shown }: { shown: boolean }) {
  if (!shown) return null;
  return (
    <span className="bp-copied" role="status">
      <CheckIcon />
      <span>Copied URL</span>
    </span>
  );
}
