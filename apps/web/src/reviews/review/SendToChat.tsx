import { useState } from 'react';
import type { GithubReview, ReviewFinding } from '@spark-outpost/contracts';
import { newDraftId, useApi } from '../../api/client.ts';
import { queueDraftWithFiles } from '../../chat/composer/pending-draft.ts';
import { Glyph } from '../../tickets/ticket-icons.tsx';
import type { PullRow } from '../pull-rows.ts';
import { chatOpening, findingNote, reviewFileName, reviewNote } from './review-share.ts';

interface ChatSettingsWriter {
  updateChatSettings: (
    conversationId: string,
    update: { projectIds: string[] },
  ) => Promise<unknown>;
}

export async function draftInChat(
  api: ChatSettingsWriter,
  row: PullRow,
  file: File,
): Promise<string> {
  const owner = row.item?.conversationId;
  if (owner) {
    queueDraftWithFiles(owner, '', [file]);
    return owner;
  }
  const id = newDraftId();
  const { projectId } = row;
  if (projectId) await api.updateChatSettings(id, { projectIds: [projectId] });
  queueDraftWithFiles(id, chatOpening(row), [file]);
  return id;
}

interface SendToChatProps {
  row: PullRow;
  review: GithubReview;
  finding?: ReviewFinding;
  onOpenChat: (conversationId: string) => void;
}

export function SendToChat({ row, review, finding, onOpenChat }: SendToChatProps) {
  const api = useApi();
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (sending) return;
    setSending(true);
    setProblem(null);
    const note = finding ? findingNote(row, review, finding) : reviewNote(row, review);
    const file = new File([note], reviewFileName(row, finding !== undefined), {
      type: 'text/markdown',
    });
    try {
      onOpenChat(await draftInChat(api, row, file));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'It could not go to a chat.');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="btn line xs rv-send"
        disabled={sending}
        title={
          finding
            ? 'Send this finding to a chat as a draft'
            : 'Send the review to a chat as a draft'
        }
        onClick={() => void send()}
      >
        <Glyph name="chat" size={13} />
        <span className="rv-send-word">Send to chat</span>
      </button>
      {problem && (
        <p className="rv-error" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
