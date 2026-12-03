import { useId, useRef, type KeyboardEvent } from 'react';
import { HOSTED_TASK_MAX_LENGTH } from '@spark-outpost/contracts';
import { ComposerShell, composerRows } from '../chat/composer/ComposerShell.tsx';
import { SendButton } from '../chat/composer/SendButton.tsx';
import { CloudIcon, FolderIcon } from '../ui/icons.tsx';
import { clearCloudDraft, setCloudDraft, useCloudDraft } from './cloud-drafts.ts';

interface CloudComposerProps {
  chatId: string;
  sparkName: string;
  projectName: string | null;
  working: boolean;
  busy: boolean;
  stopping: boolean;
  error: string | null;
  autoFocus: boolean;
  onSend: (text: string, sent: () => void) => void;
  onStop: () => void;
}

const SEND_KEYS_TIP = 'Enter to send, Shift + Enter for a new line';

export function CloudComposer({
  chatId,
  sparkName,
  projectName,
  working,
  busy,
  stopping,
  error,
  autoFocus,
  onSend,
  onStop,
}: CloudComposerProps) {
  const text = useCloudDraft(chatId);
  const box = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();
  const canSend = !busy && text.trim() !== '';
  const submit = () => {
    if (!canSend) return;
    const sentText = text;
    onSend(sentText, () => clearCloudDraft(chatId, sentText));
    box.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };
  return (
    <ComposerShell
      error={error}
      warning={null}
      foot={
        <>
          {projectName && (
            <span className="ctx-repo cloud-foot-chip">
              <FolderIcon />
              <span className="ctx-name">{projectName}</span>
            </span>
          )}
          <span className="ctx-repo ctx-cloud on cloud-foot-chip">
            <CloudIcon />
            <span className="ctx-name">Runs on Cloud · {sparkName}</span>
          </span>
          <span className="cloud-foot-note">
            {sparkName} sets the model and mode. Attachments stay on this Mac.
          </span>
        </>
      }
      bar={
        <>
          <span className="cloud-bar-space" aria-hidden="true" />
          {working && (
            <SendButton
              busy={false}
              label="Send"
              tip={SEND_KEYS_TIP}
              disabled={!canSend}
              onSend={submit}
              onStop={onStop}
            />
          )}
          <SendButton
            busy={working}
            stopping={stopping}
            label="Send"
            tip={SEND_KEYS_TIP}
            disabled={!canSend}
            onSend={submit}
            onStop={onStop}
          />
        </>
      }
    >
      <label className="sr-only" htmlFor={inputId}>
        Message to the cloud run
      </label>
      <textarea
        ref={box}
        id={inputId}
        className="cloud-input"
        autoFocus={autoFocus}
        rows={composerRows(text)}
        maxLength={HOSTED_TASK_MAX_LENGTH}
        placeholder="Send a message to the cloud run"
        value={text}
        onChange={(event) => setCloudDraft(chatId, event.target.value)}
        onKeyDown={onKeyDown}
      />
    </ComposerShell>
  );
}
