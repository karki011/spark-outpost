import { requestReadyList } from '../../reviews/ready-request.ts';
import { useRemoteClient } from '../../phone/use-remote-client.ts';

export function ReadyListLink() {
  const { remote, session } = useRemoteClient();
  if (session === undefined || remote) return null;
  return (
    <button type="button" className="btn xs ghost" onClick={requestReadyList}>
      See all ready
    </button>
  );
}
