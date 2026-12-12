import { useRemoteClient } from '../phone/use-remote-client.ts';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { ChevronIcon } from '../ui/icons.tsx';
import { isReady, readyHeadline } from './ready-model.ts';
import { requestReadyList } from './ready-request.ts';
import { useGithubInboxQuery } from './use-github-inbox.ts';

export function ReadyLine() {
  const { remote, session } = useRemoteClient();
  const onMac = session !== undefined && !remote;
  const inbox = useGithubInboxQuery(onMac);
  const ready = (inbox.data?.items ?? []).filter(isReady);
  if (!onMac || ready.length === 0) return null;
  const repos = new Set(ready.map((item) => item.repo)).size;
  return (
    <button type="button" className="home-ready hlink" onClick={requestReadyList}>
      <Glyph name="check" size={15} />
      <span className="home-ready-t">{readyHeadline(ready.length, repos)}</span>
      <span className="home-ready-go">
        Open list <ChevronIcon />
      </span>
    </button>
  );
}
