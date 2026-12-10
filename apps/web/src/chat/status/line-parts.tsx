import { queuedCount } from '../queue/queue-model.ts';
import { AgentMark } from '../../brand/ProviderMark.tsx';

export function Dot() {
  return (
    <>
      {' '}
      <span className="cs-dot" aria-hidden="true">
        ·
      </span>{' '}
    </>
  );
}

export function Indicator({ provider }: { provider: string }) {
  return (
    <span className="cs-blob" aria-hidden="true">
      <AgentMark provider={provider} size={18} />
    </span>
  );
}

export function QueuedTail({ queued }: { queued: number }) {
  if (queued === 0) return null;
  return (
    <>
      <Dot />
      <span className="cs-queued">{queuedCount(queued)}</span>
    </>
  );
}
