import './memory-page.css';
import { hostWords } from '../desktop/host-words.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { CompactHelp } from '../settings/RowHelp.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { SwitchWordsProvider } from '../ui/switch-words.ts';
import { AboutMe } from './about-me/AboutMe.tsx';
import { useAboutMe } from './about-me/use-about-me.ts';
import { CampBriefing } from './camp/CampBriefing.tsx';
import { CampBriefings } from './camp/CampBriefings.tsx';
import { HistoryPreview } from './history/HistoryPreview.tsx';
import { MemoryLearning } from './learning/MemoryLearning.tsx';
import { useShownCamp } from './memory-route.ts';
import { MemorySuggestions } from './suggestions/MemorySuggestions.tsx';

interface MemoryPageProps {
  onOpenChat: (conversationId: string) => void;
}

function MemoryOnThisComputer({ onOpenChat }: MemoryPageProps) {
  const view = useAboutMe();
  return (
    <div className="mem-cols">
      <div className="mem-col">
        <QueryWait query={view} what="About me">
          <Skeleton label="Loading About me" rows={3} />
        </QueryWait>
        {view.data && <AboutMe view={view.data} />}
        <CampBriefings />
      </div>
      <div className="mem-col">
        <HistoryPreview onOpenChat={onOpenChat} />
        <MemorySuggestions onOpenChat={onOpenChat} />
        <MemoryLearning onOpenChat={onOpenChat} />
      </div>
    </div>
  );
}

export function MemoryPage({ onOpenChat }: MemoryPageProps) {
  const { remote, session } = useRemoteClient();
  const campId = useShownCamp();
  if (campId && session && !remote) {
    return (
      <main className="page" aria-labelledby="mem-title">
        <div className="mem">
          <CampBriefing key={campId} campId={campId} titleId="mem-title" />
        </div>
      </main>
    );
  }
  return (
    <main className="page" aria-labelledby="mem-title">
      <div className="mem">
        <div className="mem-wrap">
          <header className="mem-head">
            <h1 id="mem-title">Memory</h1>
            <p>What Spark knows about you and your camps, and how it learns more.</p>
          </header>
          {session && remote && <p>Memory is on your {hostWords().computer}.</p>}
          {session && !remote && (
            <CompactHelp value={true}>
              <SwitchWordsProvider value={true}>
                <MemoryOnThisComputer onOpenChat={onOpenChat} />
              </SwitchWordsProvider>
            </CompactHelp>
          )}
        </div>
      </div>
    </main>
  );
}
