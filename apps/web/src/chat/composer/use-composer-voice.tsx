import { useRef, useState } from 'react';
import type { Project, ProviderId } from '@spark-outpost/contracts';
import { usePaneFocused } from '../split/chat-pane.ts';
import { useDictationDraft } from '../../voice/use-dictation-draft.ts';
import { useVoicePressTarget } from '../../voice/press-target.ts';
import { PaperEditor } from '../../voice/PaperEditor.tsx';

export function useComposerVoice(
  id: string,
  draft: string,
  change: (value: string) => void,
  projects: Project[],
  provider: ProviderId | null,
) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const focus = () => textareaRef.current?.focus({ preventScroll: true });
  const voice = useDictationDraft(draft, change, id, focus);
  const [owner, setOwner] = useState<string | null>(null);
  if (owner !== null && owner !== id) setOwner(null);
  useVoicePressTarget(
    voice.dictation.toggle,
    usePaneFocused() && voice.dictation.available,
    textareaRef,
  );
  const close = () => {
    setOwner(null);
    focus();
  };
  const paper =
    owner === id ? (
      <PaperEditor
        id={id}
        projects={projects}
        provider={provider}
        draft={draft}
        change={change}
        onClose={close}
      />
    ) : null;
  return { voice, textareaRef, paper, openPaper: () => setOwner(id) };
}
