import './history.css';
import { useId } from 'react';
import { memoryHistoryApi } from '../../../api/memory-history.ts';
import { QueryWait } from '../../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../../ui/loading/Skeleton.tsx';
import { SwitchSettingRow } from '../../SwitchSettingRow.tsx';
import { HISTORY_HINT, HISTORY_LABEL, NO_PROVIDER } from './history-words.ts';
import { PreviewChooser } from './PreviewChooser.tsx';
import { PreviewResult } from './PreviewResult.tsx';
import { useHistoryChange, useMemoryHistory } from './use-memory-history.ts';

export function HistoryPreview({ onOpenChat }: { onOpenChat: (conversationId: string) => void }) {
  const headingId = useId();
  const state = useMemoryHistory();
  const setEnabled = useHistoryChange(memoryHistoryApi.setEnabled);
  const data = state.data;
  return (
    <section className="mh" aria-labelledby={headingId}>
      <h4 id={headingId} className="set-part-title">
        Past chats
      </h4>
      <QueryWait query={state} what="the memory preview">
        <Skeleton label="Loading the memory preview" rows={2} />
      </QueryWait>
      {data && (
        <>
          <SwitchSettingRow
            label={HISTORY_LABEL}
            hint={HISTORY_HINT}
            checked={data.enabled}
            disabled={setEnabled.isPending}
            onChange={(enabled) => setEnabled.mutate(enabled)}
          />
          {setEnabled.error && (
            <p className="mh-error" role="alert">
              {setEnabled.error.message}
            </p>
          )}
          {data.enabled && !data.available && <p className="mh-line mh-muted">{NO_PROVIDER}</p>}
          {data.preview && (
            <PreviewResult preview={data.preview} canRead={data.enabled} onOpenChat={onOpenChat} />
          )}
          {data.enabled && data.available && !data.preview && <PreviewChooser />}
        </>
      )}
    </section>
  );
}
