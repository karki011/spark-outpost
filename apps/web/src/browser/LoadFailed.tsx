import type { ReactNode } from 'react';
import { loadError } from './load-error.ts';

interface LoadFailedProps {
  error: string;
  onRetry(): void;
  children?: ReactNode;
}

export function LoadFailed({ error, onRetry, children }: LoadFailedProps) {
  const { line, code } = loadError(error);
  return (
    <div className="bp-start">
      <div role="status">
        <b>This page didn’t load</b>
        <p>{line}</p>
        {code && <p className="bp-start-code">{code}</p>}
      </div>
      <div>
        <button type="button" className="btn line sm" onClick={onRetry}>
          Try again
        </button>
      </div>
      {children}
    </div>
  );
}
