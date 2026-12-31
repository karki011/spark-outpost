import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  HOSTED_TASK_MAX_LENGTH,
  type HostedPublishChoice,
  type StartHostedRunRequest,
} from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { usePhoneSheet } from '../spark-run/use-phone-sheet.ts';
import { sparkRunKeys } from '../spark-run/spark-run-api.ts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { XIcon } from '../ui/icons.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { AgentField, agentPick, defaultAgentKey } from './AgentField.tsx';
import { createHostedRunApi, hostedRunKeys } from './hosted-run-api.ts';
import { PublishChoiceField } from './PublishResult.tsx';
import './hosted-run.css';

const NO_REPOSITORY = '';

export interface StartedRun {
  id: string;
  title: string;
}

interface NewRunPanelProps {
  onClose: () => void;
  onStarted: (run: StartedRun) => void;
}

function titleOf(task: string): string {
  return task.trim().split('\n')[0]!.slice(0, 80);
}

type RunAsk = Omit<StartHostedRunRequest, 'id' | 'messageId'>;

function sameTry(last: StartHostedRunRequest | null, ask: RunAsk): StartHostedRunRequest {
  const same =
    last &&
    last.task === ask.task &&
    last.repositoryId === ask.repositoryId &&
    last.publish === ask.publish &&
    last.agent === ask.agent &&
    last.model === ask.model;
  if (same) return last;
  return { id: crypto.randomUUID(), messageId: crypto.randomUUID(), ...ask };
}

export function NewRunPanel({ onClose, onStarted }: NewRunPanelProps) {
  const client = useQueryClient();
  const hostedRunApi = usePlaceApi(createHostedRunApi);
  const options = useQuery({ queryKey: hostedRunKeys.options, queryFn: hostedRunApi.options });
  const [task, setTask] = useState('');
  const [repositoryId, setRepositoryId] = useState(NO_REPOSITORY);
  const [publish, setPublish] = useState<HostedPublishChoice>('pull_request');
  const [agentChoice, setAgentChoice] = useState<string | null>(null);
  const lastTry = useRef<StartHostedRunRequest | null>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const taskRef = useRef<HTMLTextAreaElement>(null);
  const { phone, trapTab } = usePhoneSheet(sheetRef);
  const repoId = useId();
  const start = useMutation({
    mutationFn: hostedRunApi.start,
    onSuccess: () => void client.invalidateQueries({ queryKey: sparkRunKeys.all }),
  });
  useEffect(() => taskRef.current?.focus(), []);

  const ready = options.data?.canStart === true;
  const agents = options.data?.agents ?? [];
  const chosenPick = agentChoice === null ? null : agentPick(agents, agentChoice);
  const agentValue = chosenPick ? agentChoice! : defaultAgentKey(agents);
  const picked = chosenPick ?? agentPick(agents, agentValue);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready || task.trim() === '' || start.isPending) return;
    const chosen = repositoryId || null;
    const request = sameTry(lastTry.current, {
      task,
      repositoryId: chosen,
      publish: chosen ? publish : 'keep',
      ...(picked ? { agent: picked.agent, model: picked.model } : {}),
    });
    lastTry.current = request;
    start.mutate(request, {
      onSuccess: ({ id }) => onStarted({ id, title: titleOf(request.task) }),
    });
  };
  const choices = [
    { id: NO_REPOSITORY, label: 'No repository' },
    ...(options.data?.repositories ?? []).map(({ id, name }) => ({
      id,
      label: name,
      description: id,
    })),
  ];

  return (
    <aside
      ref={sheetRef}
      className="sr-detail hr-panel"
      role={phone ? 'dialog' : undefined}
      aria-labelledby="hr-new-title"
      onKeyDown={trapTab}
    >
      <header className="sr-detail-head">
        <h3 id="hr-new-title">New run</h3>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close new run"
          title="Close · Esc"
          onClick={onClose}
        >
          <XIcon />
          <span className="sr-close-word">Close</span>
        </button>
      </header>
      <form className="hr-form" onSubmit={submit}>
        <label className="field">
          <span>Task</span>
          <textarea
            ref={taskRef}
            className="inp hr-task"
            rows={6}
            maxLength={HOSTED_TASK_MAX_LENGTH}
            placeholder="What should the agent do?"
            value={task}
            onChange={(event) => setTask(event.target.value)}
          />
        </label>
        <div className="field">
          <span id={repoId}>Repository</span>
          <ChoicePicker
            label="Repository"
            describedBy={repoId}
            value={repositoryId}
            choices={choices}
            onChange={setRepositoryId}
          />
        </div>
        {repositoryId !== NO_REPOSITORY && (
          <PublishChoiceField value={publish} onChange={setPublish} />
        )}
        {agents.length > 0 && (
          <AgentField agents={agents} value={agentValue} onChange={setAgentChoice} />
        )}
        {options.data && !options.data.canStart && (
          <p className="hr-note" role="status">
            {options.data.reason}
          </p>
        )}
        <QueryWait query={options} what="what this Spark can run">
          <Skeleton label="Loading" shape="lines" rows={2} />
        </QueryWait>
        {start.isError && (
          <p className="hr-error" role="alert">
            Could not start the run: {start.error.message}
          </p>
        )}
        <div className="hr-buttons">
          <button
            type="submit"
            className="btn primary"
            disabled={!ready || task.trim() === '' || start.isPending}
          >
            {start.isPending ? 'Starting…' : 'Start'}
          </button>
        </div>
      </form>
    </aside>
  );
}
