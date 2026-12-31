import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createScheduleApi, scheduleKeys } from '../crew-flows/schedule-api.ts';
import { createTriggersApi, triggerKeys } from '../crew-flows/triggers-api.ts';
import { saveDraft, saveFailureText } from '../crew-flows/workflow-draft.ts';
import { createWorkflowsApi, workflowKeys } from '../crew-flows/workflows-api.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { teammateKeys } from '../teammates/teammates-api.ts';
import {
  checkBaseline,
  checkDraft,
  checkName,
  checkWorkflowId,
  type CheckForm,
  type SavedWorkflowName,
} from './spark-check.ts';

interface SparkName {
  id: string;
  name: string;
}

const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : 'Couldn’t read your workflows.';

export function useSparkCheck(spark: SparkName) {
  const client = useQueryClient();
  const workflowsApi = usePlaceApi(createWorkflowsApi);
  const scheduleApi = usePlaceApi(createScheduleApi);
  const triggersApi = usePlaceApi(createTriggersApi);
  const [baseline, setBaseline] = useState(() => checkBaseline(new Date()));
  const [hash, setHash] = useState<string | null>(null);
  const [target, setTarget] = useState<SavedWorkflowName | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const pickTarget = async (): Promise<SavedWorkflowName> => {
    if (target) return target;
    const saved = await client.fetchQuery({
      queryKey: workflowKeys.all,
      queryFn: workflowsApi.list,
      staleTime: 0,
    });
    const name = checkName(spark.name, saved);
    return { id: checkWorkflowId(name, saved), name };
  };

  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: workflowKeys.all }),
      client.invalidateQueries({ queryKey: scheduleKeys.all }),
      client.invalidateQueries({ queryKey: triggerKeys.all }),
      client.invalidateQueries({ queryKey: teammateKeys.usage(spark.id) }),
    ]);

  const create = async (form: CheckForm): Promise<string | null> => {
    setSaving(true);
    setFailure(null);
    try {
      const { id, name } = await pickTarget();
      const draft = checkDraft(spark, form, name, baseline);
      const outcome = await saveDraft(id, draft, baseline, hash, {
        workflow: (input) => workflowsApi.save(input),
        schedule: (schedule) => scheduleApi.save(id, schedule),
        triggers: (triggers) => triggersApi.save(id, triggers),
      });
      setHash(outcome.hash);
      setBaseline(outcome.baseline);
      if (outcome.baseline.file !== null) setTarget({ id, name: draft.name });
      if (outcome.saved.length > 0) await refresh();
      const text = saveFailureText(outcome);
      setFailure(text);
      return text === null ? id : null;
    } catch (error) {
      setFailure(reasonOf(error));
      return null;
    } finally {
      setSaving(false);
    }
  };

  return { create, saving, failure, savedName: target?.name ?? null };
}
