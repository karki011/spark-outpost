import './page-chat-dock.css';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { BrowserPick, InvolvementLevel } from '@spark-outpost/contracts';
import { useApi } from '../api/client.ts';
import { pickLabel, pickText } from '../browser/pick-files.ts';
import { useProjects } from '../chat/project/use-chat-repos.ts';
import { CloseIcon } from '../tasks/TaskIcons.tsx';
import { DockChip } from './DockChip.tsx';
import { ArrowUpIcon, EyeIcon } from '../ui/icons.tsx';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { SecretWarning } from '../ui/SecretWarning.tsx';
import { useSecretGuard } from '../ui/use-secret-guard.ts';
import { startPageChat, type PageRef } from './page-chat.ts';

export interface DockRequest {
  key: number;
  tabId: string | null;
  page?: PageRef | null;
  selection: string | null;
  link: string | null;
  picks: readonly BrowserPick[];
}

interface PageChatDockProps {
  page: PageRef | null;
  request: DockRequest;
  onSend(): (chatId: string) => void;
  onBack: (() => void) | null;
  onRemovePick(pick: BrowserPick): void;
  onClose(): void;
}

const LEVELS: { id: InvolvementLevel; label: string; description: string }[] = [
  { id: 'hands-off', label: 'Automatic', description: 'Keeps changes; publishes nothing' },
  { id: 'full-auto', label: 'Full auto → PR', description: 'Keeps changes, then opens a PR' },
];

export function PageChatDock({
  page,
  request,
  onSend,
  onBack,
  onRemovePick,
  onClose,
}: PageChatDockProps) {
  const projects = useProjects();
  const ids = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [withPageText, setWithPageText] = useState(page !== null);
  const [selection, setSelection] = useState(request.selection);
  const [text, setText] = useState(request.link ? `Open ${request.link} and ` : '');
  const [projectId, setProjectId] = useState<string>('');
  const [level, setLevel] = useState<InvolvementLevel>('hands-off');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const secrets = useSecretGuard(text);
  const api = useApi();

  useEffect(() => {
    input.current?.focus();
  }, []);

  const send = async () => {
    if (text.trim() === '' || sending || secrets.blocks(text)) return;
    setSending(true);
    setProblem(null);
    const started = onSend();
    try {
      const chatId = await startPageChat(api, {
        page,
        withPageText,
        selection,
        picks: request.picks,
        text: text.trim(),
        projectId: projectId || null,
        level,
      });
      started(chatId);
    } catch (error) {
      setProblem((error as Error).message || 'The chat didn’t start.');
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  return (
    <aside className="pcd" aria-labelledby={`${ids}-title`} onKeyDown={onKeyDown}>
      <header className="pcd-head">
        <h2 id={`${ids}-title`}>New chat</h2>
        <span className="pcd-badge">For this tab</span>
        {onBack && (
          <button type="button" className="btn sm pcd-back" onClick={onBack}>
            Back to this tab’s chat
          </button>
        )}
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      <p className="pcd-note">
        <EyeIcon />
        The page and your selection go with your first message as attachments marked untrusted, read
        when you send. Only what you type is your message.
      </p>
      <form
        className="pcd-form"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        {((page && withPageText) || selection || request.picks.length > 0) && (
          <ul className="pcd-chips" aria-label="Attached">
            {page && withPageText && (
              <DockChip
                label={page.title || page.url}
                detail="page text"
                removeLabel="Remove page text"
                onRemove={() => {
                  setWithPageText(false);
                  input.current?.focus();
                }}
              />
            )}
            {selection && (
              <DockChip
                label="Selected text"
                detail={`${selection.length} chars`}
                removeLabel={`Remove ${selection.length} chars`}
                onRemove={() => {
                  setSelection(null);
                  input.current?.focus();
                }}
              />
            )}
            {request.picks.map((pick, index) => {
              const label = pickLabel(pickText(pick)) ?? 'Selected';
              return (
                <DockChip
                  key={index}
                  label={label}
                  detail={pick.image ? 'note and picture' : 'note'}
                  removeLabel={`Remove ${label}`}
                  onRemove={() => {
                    onRemovePick(pick);
                    input.current?.focus();
                  }}
                />
              );
            })}
          </ul>
        )}
        <textarea
          ref={input}
          className="inp pcd-input"
          aria-label="Message"
          placeholder="What should the agent do with this page?"
          rows={4}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void send();
          }}
        />
        <SecretWarning
          guard={secrets}
          input={input}
          onText={setText}
          onSendAnyway={() => void send()}
        />
        <div className="pcd-row">
          <ChoicePicker
            label="Camp"
            choices={[
              { id: '', label: 'No camp' },
              ...(projects.data ?? []).map((project) => ({
                id: project.id,
                label: project.name,
              })),
            ]}
            value={projectId}
            onChange={setProjectId}
          />
          <ChoicePicker
            label="Autonomy"
            choices={LEVELS}
            value={level}
            onChange={(id) => setLevel(id === 'full-auto' ? 'full-auto' : 'hands-off')}
          />
          <button
            type="submit"
            className="icon-btn pcd-send"
            aria-label="Send"
            disabled={text.trim() === '' || sending}
          >
            <ArrowUpIcon />
          </button>
        </div>
        {problem && (
          <p className="pcd-problem" role="alert">
            {problem}
          </p>
        )}
      </form>
    </aside>
  );
}
