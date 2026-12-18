import './chat-loading.css';
import { isConnectionLoss } from '../app/connection/connection-failure.ts';
import { Skeleton } from '../ui/loading/Skeleton.tsx';

interface ChatLoadingProps {
  fetching: boolean;
  failed: boolean;
  onRetry: () => void;
}

export function ChatLoading({ fetching, failed, onRetry }: ChatLoadingProps) {
  return (
    <div className="thread-wrap" aria-busy={fetching}>
      {fetching ? (
        <div className="thread thread-preview">
          <Skeleton label="Opening this chat…" className="col" rows={9} />
        </div>
      ) : failed ? (
        <div className="thread-loading" role="alert">
          <p>Couldn’t open this chat. Your draft is kept.</p>
          <button className="btn" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function ChatRefreshError({ error }: { error: Error | null }) {
  if (!error || isConnectionLoss(error)) return null;
  return (
    <p className="error-line" role="alert">
      {error.message}
    </p>
  );
}
