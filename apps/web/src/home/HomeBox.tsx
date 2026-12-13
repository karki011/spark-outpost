import './home-box.css';
import { useState } from 'react';
import {
  assistantSpeaker,
  type AssistantActs,
  type AssistantIdentity,
  type TeammateView,
} from '@spark-outpost/contracts';
import { BlobScout } from '../brand/BlobScout.tsx';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { PlusIcon } from '../ui/icons.tsx';
import { AssistantBox } from './AssistantBox.tsx';
import { HomeComposer } from './HomeComposer.tsx';
import type { HandoffCamp } from './handoff-model.ts';
import { homeSession, rememberHomeTarget, type HomeTarget } from './home-session.ts';

interface HomeBoxProps {
  identity: AssistantIdentity;
  acts: AssistantActs;
  sparks: readonly TeammateView[];
  camps: readonly HandoffCamp[];
  draftId: string;
  onRotateDraft: (nextDraftId: string) => void;
  onOpenId: (conversationId: string) => void;
}

export function HomeBox(props: HomeBoxProps) {
  const { identity } = props;
  const [target, setTarget] = useState<HomeTarget>(() => homeSession().target);
  const pick = (next: HomeTarget) => {
    rememberHomeTarget(next);
    setTarget(next);
  };
  const targets = (
    <div className="hbox-targets" role="group" aria-label="Send to">
      <button
        type="button"
        className={target === 'assistant' ? 'btn soft xs' : 'btn ghost xs'}
        aria-pressed={target === 'assistant'}
        onClick={() => pick('assistant')}
      >
        {identity.face ? <TeammateFace face={identity.face} size={16} /> : <BlobScout size={16} />}
        {assistantSpeaker(identity)}
      </button>
      <button
        type="button"
        className={target === 'chat' ? 'btn soft xs' : 'btn ghost xs'}
        aria-pressed={target === 'chat'}
        onClick={() => pick('chat')}
      >
        <PlusIcon /> New chat
      </button>
    </div>
  );
  if (target === 'assistant') {
    return (
      <AssistantBox
        identity={identity}
        acts={props.acts}
        sparks={props.sparks}
        camps={props.camps}
        targets={targets}
        onOpenId={props.onOpenId}
      />
    );
  }
  return (
    <div className="hbox-chat">
      {targets}
      <HomeComposer
        draftId={props.draftId}
        onRotate={props.onRotateDraft}
        onOpenId={props.onOpenId}
      />
    </div>
  );
}
