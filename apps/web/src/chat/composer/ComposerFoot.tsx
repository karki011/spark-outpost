import type { ReactNode } from 'react';
import type {
  ConversationUsage,
  Project,
  ProviderId,
  Run,
  TeammateView,
} from '@spark-outpost/contracts';
import { SparkSuggestion } from '../../teammates/SparkSuggestion.tsx';
import type { usePopover } from '../../ui/use-popover.ts';
import { ContextBar } from '../project/ContextBar.tsx';
import { ContextRing } from './ContextRing.tsx';

interface ComposerFootProps {
  conversationId: string;
  repos: Project[];
  popover: ReturnType<typeof usePopover<HTMLButtonElement, HTMLDivElement>>;
  runs: Run[];
  contextBar: boolean;
  sessionChip: ReactNode;
  provider: ProviderId | null;
  usageTotals: ConversationUsage;
  onAudit: (() => void) | undefined;
  modeSlot: (slot: HTMLSpanElement | null) => void;
  sparks: readonly TeammateView[];
  draft: string;
  onApply: (draft: string) => void;
}

export function ComposerFoot({
  conversationId,
  repos,
  popover,
  runs,
  contextBar,
  sessionChip,
  provider,
  usageTotals,
  onAudit,
  modeSlot,
  sparks,
  draft,
  onApply,
}: ComposerFootProps) {
  return (
    <>
      {contextBar && (
        <ContextBar
          conversationId={conversationId}
          repos={repos}
          popover={popover}
          fresh={runs.length === 0}
          suggestion={
            <SparkSuggestion
              conversationId={conversationId}
              sparks={sparks}
              draft={draft}
              onApply={onApply}
            />
          }
        />
      )}
      {sessionChip}
      <span className="comp-foot-end">
        <ContextRing
          conversationId={conversationId}
          runs={runs}
          provider={provider}
          usageTotals={usageTotals}
          {...(onAudit ? { onAudit } : {})}
        />
        <span ref={modeSlot} className="comp-foot-mode" />
      </span>
    </>
  );
}
