import { ChatFace } from '../brand/ChatFace.tsx';
import { useVoice } from '../spark/use-voice.ts';
import { greeting } from '../spark/voice.ts';
import { GlobeIcon } from '../ui/icons.tsx';
import { lookoutSummary } from './all-threads-model.ts';

interface WelcomeProps {
  counts: ReadonlyMap<string, number> | null;
  onExplore: () => void;
}

export function LookoutWelcome({ counts, onExplore }: WelcomeProps) {
  const voice = useVoice();
  return (
    <div className="at-welcome">
      <div className="at-scenery" aria-hidden="true">
        <ChatFace chatId="pinewater-camp" size="strip" />
      </div>
      <div className="at-greeting">
        <h2>{greeting(voice, new Date().getHours())}</h2>
        <p>{counts ? lookoutSummary(counts) : <span className="skel-bar" aria-hidden="true" />}</p>
        <button className="btn sm ghost line" type="button" onClick={onExplore}>
          <GlobeIcon /> Explore camp world
        </button>
      </div>
    </div>
  );
}
