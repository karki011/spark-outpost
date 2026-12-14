import { Firefly } from '../brand/ActivityMark.tsx';
import type { CloudChat } from '@spark-outpost/contracts';
import { WarnIcon } from '../ui/icons.tsx';
import { useCloudRetry } from './use-cloud-chat.ts';

export function CloudStartLine({ chat }: { chat: CloudChat }) {
  const retry = useCloudRetry(chat.id);
  if (chat.start === 'starting') {
    return (
      <p className="cloud-working" role="status">
        <Firefly />
        Starting on {chat.sparkName}… cloning the repository can take a few minutes.
      </p>
    );
  }
  return (
    <div className="cloud-problem" role="alert">
      <p className="cloud-start-failed">
        <WarnIcon />
        {chat.startError ?? `${chat.sparkName} didn’t start this chat.`}
      </p>
      <button
        type="button"
        className="btn line sm"
        disabled={retry.isPending}
        onClick={() => retry.mutate()}
      >
        Retry
      </button>
      {retry.isError && <p>{retry.error.message}</p>}
    </div>
  );
}
