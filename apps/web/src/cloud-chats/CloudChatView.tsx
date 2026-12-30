import { ActivityScout } from '../brand/ActivityMark.tsx';
import { useEffect, useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  SPARK_RUN_STATUS_WORDS,
  type CloudChatPage,
  type HostedEntry,
} from '@spark-outpost/contracts';
import { RenameInput } from '../conversations/RenameInput.tsx';
import { SidebarToggle, useSidebarLayout } from '../conversations/sidebar-layout.tsx';
import { RunCards, RunConversation } from '../hosted/RunConversation.tsx';
import { useProjects } from '../chat/project/use-chat-repos.ts';
import { requestSettings } from '../settings/settings-request.ts';
import { CloudIcon } from '../ui/icons.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { useMinuteClock } from '../ui/use-minute-clock.ts';
import { CloudChatMenu } from './CloudChatMenu.tsx';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { cloudChatKeys, createCloudChatsApi } from './cloud-chats-api.ts';
import { CloudComposer } from './CloudComposer.tsx';
import { cloudMessageId, failCloudMessage, settleCloudMessage } from './cloud-drafts.ts';
import { CloudWork } from './CloudWork.tsx';
import { CloudStartLine } from './CloudStartLine.tsx';
import { definitelyRefused } from './use-cloud-send.ts';
import { failedWhat, useCloudChat } from './use-cloud-chat.ts';
import '../hosted/hosted-run.css';
import './cloud-chats.css';

const cloudChatsApi = apiFor(LOCAL_CONNECTION, createCloudChatsApi);

function lastAsked(entries: readonly HostedEntry[]): string | null {
  const asked = entries.filter((entry) => entry.kind === 'message' && entry.role === 'user');
  const last = asked.at(-1);
  return last?.kind === 'message' ? last.at : null;
}

function WorkingLine({ since }: { since: string | null }) {
  const now = useMinuteClock();
  const minutes = since ? Math.max(0, Math.floor((now - Date.parse(since)) / 60_000)) : null;
  return (
    <p className="cloud-working" role="status">
      <ActivityScout action="think" />
      Working in the cloud{minutes !== null && minutes > 0 ? ` · ${minutes}m` : ''}
    </p>
  );
}

function Problem({ page }: { page: CloudChatPage }) {
  return (
    <div className="cloud-problem" role="alert">
      <p>{page.problem}</p>
      <button type="button" className="btn line sm" onClick={() => requestSettings('hosted')}>
        Open Hosted Spark settings
      </button>
    </div>
  );
}

function useRename(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (title: string) => cloudChatsApi.update(id, { title }),
    onSuccess: () => void client.invalidateQueries({ queryKey: cloudChatKeys.all }),
  });
}

export function CloudChatView({ id }: { id: string }) {
  const layout = useSidebarLayout();
  const client = useQueryClient();
  const { page, change } = useCloudChat(id);
  const rename = useRename(id);
  const [renaming, setRenaming] = useState(false);
  const [workOpen, setWorkOpen] = useState(true);
  const workLabel = useId();
  const projects = useProjects().data ?? [];
  const updatedAt = page.data?.chat.updatedAt;
  useEffect(() => {
    if (updatedAt) void client.invalidateQueries({ queryKey: cloudChatKeys.list });
  }, [updatedAt, client]);
  const data = page.data;
  if (!data) {
    return (
      <main className="main cloud-chat" aria-label="Cloud chat">
        <header className="head chat-head">
          <SidebarToggle />
          <h1 className="chat-title">Cloud chat</h1>
        </header>
        <QueryWait query={page} what="this cloud chat">
          <Skeleton label="Loading the cloud chat" shape="lines" rows={4} />
        </QueryWait>
      </main>
    );
  }
  const { chat, view } = data;
  const projectName = projects.find((project) => project.id === chat.projectId)?.name ?? null;
  const busy = change.isPending;
  return (
    <main className="main cloud-chat" aria-label={`Cloud chat: ${chat.title}`}>
      <header className="head chat-head">
        <SidebarToggle />
        {projectName && <span className="crumb cloud-crumb">{projectName} /</span>}
        {renaming ? (
          <RenameInput
            title={chat.title}
            label="Chat name on this Mac"
            onDone={(title) => {
              setRenaming(false);
              if (title) rename.mutate(title);
            }}
          />
        ) : (
          <h1 className="chat-title">{chat.title}</h1>
        )}
        <span className="cloud-tag">
          <CloudIcon />
          Cloud · {chat.sparkName}
        </span>
        <div className="head-r">
          <button
            type="button"
            className="btn ghost xs"
            aria-expanded={workOpen}
            aria-controls={workLabel}
            onClick={() => setWorkOpen((open) => !open)}
          >
            Work
          </button>
          <CloudChatMenu chat={chat} onRename={() => setRenaming(true)} />
        </div>
      </header>
      <div className="cloud-body">
        <section className="cloud-thread" aria-label="Conversation">
          <p className="sr-only" role="status">
            Status: {view ? SPARK_RUN_STATUS_WORDS[view.status] : 'unknown'}
          </p>
          {data.problem && <Problem page={data} />}
          {!data.problem && chat.start !== 'started' && <CloudStartLine chat={chat} />}
          {view && <RunConversation entries={view.entries} starter={view.owner} />}
          {!data.problem && chat.start === 'started' && view?.working && (
            <WorkingLine since={lastAsked(view.entries)} />
          )}
          {view && (
            <RunCards
              cards={view.cards}
              canAct={view.canAct}
              busy={busy}
              onAnswer={(cardId, answer) => change.mutate({ kind: 'answer', cardId, answer })}
            />
          )}
          {view && !view.canAct && (
            <p className="cloud-note">
              You can read this chat. Only {view.owner ?? 'the person who started it'} or an admin
              of {chat.sparkName} can change it.
            </p>
          )}
        </section>
        {workOpen && (
          <div id={workLabel} className="cloud-work-wrap">
            <CloudWork page={data} labelId={`${workLabel}-title`} />
          </div>
        )}
      </div>
      {view?.canAct && (
        <CloudComposer
          chatId={chat.id}
          sparkName={chat.sparkName}
          projectName={projectName}
          working={view.working}
          busy={busy}
          stopping={busy && change.variables?.kind === 'stop'}
          error={
            change.isError
              ? `Could not ${failedWhat(change.variables)}: ${change.error.message}`
              : null
          }
          autoFocus={!layout?.drawer && !document.activeElement?.matches('.side-toggle')}
          onSend={(text, sent) => {
            const messageId = cloudMessageId(chat.id, text);
            void change.mutateAsync({ kind: 'send', text, messageId }).then(
              () => {
                settleCloudMessage(chat.id, messageId);
                sent();
              },
              (error: unknown) => failCloudMessage(chat.id, messageId, definitelyRefused(error)),
            );
          }}
          onStop={() => change.mutate({ kind: 'stop' })}
        />
      )}
      {rename.isError && (
        <p className="composer-error" role="alert">
          {rename.error.message}
        </p>
      )}
    </main>
  );
}
