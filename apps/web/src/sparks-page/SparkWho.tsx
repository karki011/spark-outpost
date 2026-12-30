import './spark-who.css';
import type { ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { TeammateView } from '@spark-outpost/contracts';
import { queryKeys } from '../api/client.ts';
import { requestChat } from '../app/chat-request.ts';
import { useWorkflowRuns } from '../crew-flows/use-workflow-runs.ts';
import { useModelNamer } from '../tasks/model-names.ts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { createTeammatesApi } from '../teammates/teammates-api.ts';
import { WarnIcon } from '../ui/icons.tsx';
import { useCheckNow, useSparkChecks } from './SparkChecks.tsx';
import { SparkStatePill, SparkStateSaid } from './SparkNow.tsx';
import type { SparkCheck } from './spark-checks-model.ts';
import { agentLine, statusLine } from './spark-live-model.ts';

const FACE_SIZE = 52;

function useTalkTo(spark: TeammateView) {
  const client = useQueryClient();
  const teammatesApi = usePlaceApi(createTeammatesApi);
  return useMutation({
    mutationFn: () => teammatesApi.openHome(spark.id),
    onSuccess: (chat) => {
      void client.invalidateQueries({ queryKey: queryKeys.conversations });
      requestChat(chat.conversationId);
    },
  });
}

function CheckNow({ check }: { check: SparkCheck }) {
  const runs = useWorkflowRuns(check.workflowId);
  const start = useCheckNow(check, runs.data);
  return (
    <>
      <button
        type="button"
        className="btn line sm"
        aria-label={`Check now: ${check.name}`}
        disabled={start.busy}
        onClick={start.send}
      >
        Check now
      </button>
      {start.error && (
        <p className="spk-problem spk-who-problem" role="alert">
          <WarnIcon /> Couldn’t start the check. {start.error.message}
        </p>
      )}
    </>
  );
}

interface SparkWhoProps {
  spark: TeammateView;
  titleId: string;
  now: number;
  menu: ReactNode;
}

export function SparkWho({ spark, titleId, now, menu }: SparkWhoProps) {
  const talk = useTalkTo(spark);
  const { checks } = useSparkChecks(spark.id);
  const nameModel = useModelNamer(spark.provider ? [spark.provider] : []);
  const [onlyCheck] = checks.length === 1 ? checks : [];
  return (
    <aside className="spk-who-col" aria-labelledby={titleId}>
      <div className="spk-portrait">
        <TeammateFace
          face={spark.face}
          state={spark.state}
          found={spark.foundSomething}
          size={FACE_SIZE}
          marks
          awake
        />
      </div>
      <div className="spk-who-name">
        <h1 id={titleId}>{spark.name}</h1>
        <p>
          {spark.role || 'Spark'} · {agentLine(spark, nameModel)}
        </p>
        <SparkStatePill spark={spark} />
      </div>
      <p className="spk-say">{statusLine(spark, now)}</p>
      <SparkStateSaid spark={spark} />
      <div className="spk-who-acts">
        <button
          type="button"
          className="btn primary sm"
          disabled={talk.isPending}
          onClick={() => talk.mutate()}
        >
          Talk to {spark.name}
        </button>
        {onlyCheck && <CheckNow key={onlyCheck.workflowId} check={onlyCheck} />}
        {menu}
      </div>
      {talk.isError && (
        <p className="spk-problem" role="alert">
          Couldn’t open the chat. {talk.error.message}
        </p>
      )}
    </aside>
  );
}
