import { useMutation } from '@tanstack/react-query';
import type { Approval } from '@spark-outpost/contracts';
import { approvalsApi } from '../../api/approvals.ts';
import { useRemoteClient } from '../../phone/use-remote-client.ts';
import { RestoreIcon } from '../../ui/icons.tsx';

export function RestoreDiscard({ approval }: { approval: Approval }) {
  const { remote } = useRemoteClient();
  const restore = useMutation({ mutationFn: () => approvalsApi.restore(approval.id) });
  const saved = approval.payload.recovery!;
  const restored = saved.restored || restore.isSuccess;
  return (
    <div className="appr resolved" role="status">
      <RestoreIcon />
      <span title={saved.root}>
        {restored ? 'Restored' : 'Saved'} {saved.stash ? 'stash' : 'changes'} in{' '}
        {saved.root.split(/[/\\]/).at(-1)}
      </span>
      {!restored &&
        (remote ? (
          <span>Restore on desktop</span>
        ) : (
          <button
            type="button"
            className="link"
            disabled={restore.isPending}
            onClick={() => restore.mutate()}
          >
            {restore.isPending ? 'Restoring…' : 'Restore'}
          </button>
        ))}
      {restore.error && <span role="alert">{restore.error.message}</span>}
    </div>
  );
}
