import './camp-move.css';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CampMoveOffer as Offer, ConversationDetail, Project } from '@spark-outpost/contracts';
import { api, queryKeys } from '../../api/client.ts';
import { NO_CONVERSATION_YET } from '../../conversations/CampMoveItems.tsx';
import { ChoicePicker, type PickerChoice } from '../../ui/ChoicePicker.tsx';
import { CampIcon, MoveIcon } from '../../ui/icons.tsx';
import { InlineMarkdown } from '../markdown/InlineMarkdown.tsx';
import { turnAnchor } from '../outline/outline-model.ts';
import { useChatCampMove } from './use-chat-camp-move.tsx';

export const CAMP_MOVE_TITLE = 'Move to a camp?';
const SUGGESTED = 'named by the agent';

export function campChoices(
  projects: readonly Project[],
  suggested: string | null,
): PickerChoice[] {
  const first = projects.filter((project) => project.id === suggested);
  const rest = projects.filter((project) => project.id !== suggested);
  return [...first, ...rest].map((project) => ({
    id: project.id,
    label: project.name,
    icon: <CampIcon />,
    ...(project.id === suggested
      ? { description: SUGGESTED }
      : project.campConversationId === null
        ? { description: NO_CONVERSATION_YET }
        : {}),
  }));
}

function focusTurn(runId: string): void {
  document.getElementById(turnAnchor(runId))?.focus();
}

interface OfferLineProps {
  detail: ConversationDetail;
  offer: Offer;
  camp: ReturnType<typeof useChatCampMove>;
}

function OfferLine({ detail, offer, camp }: OfferLineProps) {
  const client = useQueryClient();
  const chat = detail.conversation;
  const choices = campChoices(camp.projects, offer.suggestedProjectId);
  const [picked, setPicked] = useState<string | null>(null);
  const value =
    picked ?? choices.find((choice) => choice.id === offer.suggestedProjectId)?.id ?? '';
  const newCamp = camp.newCampFor(chat);
  const moving = useMutation({
    mutationFn: () => camp.move(chat, value),
    onSuccess: (moved) => {
      if (moved) focusTurn(offer.runId);
    },
  });
  const dismiss = useMutation({
    mutationFn: () => api.dismissCampOffer(chat.id, offer.runId),
    onSuccess: async () => {
      focusTurn(offer.runId);
      await client.invalidateQueries({ queryKey: queryKeys.conversation(chat.id) });
    },
  });
  const busy = moving.isPending || dismiss.isPending;
  return (
    <div className="camp-move-offer" role="region" aria-label={CAMP_MOVE_TITLE}>
      <header>
        <MoveIcon />
        <h3>{CAMP_MOVE_TITLE}</h3>
        <span className="camp-move-by">Suggested by the agent</span>
      </header>
      <p>
        This chat keeps its history.
        {offer.reason && (
          <>
            {' '}
            <InlineMarkdown text={offer.reason} />
          </>
        )}
      </p>
      <div className="camp-move-actions">
        {choices.length > 0 && (
          <>
            <ChoicePicker
              label="Camp"
              choices={choices}
              value={value}
              placeholder="Choose a camp"
              showNote={false}
              actions={newCamp}
              disabled={busy}
              onChange={setPicked}
            />
            <button
              type="button"
              className="btn sm line"
              disabled={busy || value === ''}
              onClick={() => moving.mutate()}
            >
              Move
            </button>
          </>
        )}
        {newCamp.map((action) => (
          <button
            key={action.id}
            type="button"
            className="btn sm ghost"
            disabled={busy || action.disabled === true}
            title={action.description}
            onClick={action.onSelect}
          >
            {action.label}
          </button>
        ))}
        <button
          type="button"
          className="btn sm ghost"
          disabled={busy}
          onClick={() => dismiss.mutate()}
        >
          Not now
        </button>
      </div>
      {dismiss.error && (
        <p className="camp-move-error" role="alert">
          {dismiss.error.message}
        </p>
      )}
    </div>
  );
}

export function CampMoveOffer({ detail }: { detail: ConversationDetail }) {
  const camp = useChatCampMove();
  const offer = detail.campMoveOffer;
  const shown =
    offer && detail.conversation.projectIds.length === 0 && !detail.conversation.archivedAt;
  return (
    <>
      {shown && <OfferLine key={offer.runId} detail={detail} offer={offer} camp={camp} />}
      {camp.host}
    </>
  );
}
