import './autonomy-section.css';
import { AdoptPullList } from '../chat/project/AdoptPullList.tsx';
import { useChatWorkspace } from '../chat/project/use-chat-workspace.ts';
import { useFolds } from '../ui/use-folds.ts';

const ADOPT_FOLD = 'adopt';

export function AdoptPullSection({ conversationId }: { conversationId: string }) {
  const workspace = useChatWorkspace(conversationId);
  const folds = useFolds(conversationId);
  const data = workspace.data;
  if (!data?.projectId || data.place !== 'worktree') return null;
  if (data.current && !data.current.worktree) return null;
  return (
    <section className="wauto" aria-label="Pull request">
      <AdoptPullList
        conversationId={conversationId}
        projectId={data.projectId}
        switchesFrom={data.current?.branch ?? null}
        shown={folds.isOpen(ADOPT_FOLD, false)}
        onToggle={() => folds.toggle(ADOPT_FOLD, false)}
      />
    </section>
  );
}
