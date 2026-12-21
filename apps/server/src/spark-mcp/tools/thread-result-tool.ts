import { redactText, storableText } from '../../audit/redact.ts';
import { saveStatedResult, taskAskOfTurn } from '../../persistence/task-asks.ts';
import { oneLine, statedResultShape, type StatedResult } from '../../threads/stated-result.ts';
import { sparkTool, SparkToolError } from '../tool.ts';

export const NOT_A_TASK_TURN =
  'Only a thread’s task turn states its result, and this turn’s report has already been sent.';

const RECORDED =
  'Spark records this as your report. End your turn now; do not repeat the report in your reply.';

function cleaned(text: string): string {
  return storableText(redactText(text)).trim();
}

function storable(result: StatedResult): StatedResult {
  const sections = (['changed', 'proof', 'risks', 'blockers', 'suggested'] as const).flatMap(
    (key) => {
      const text = result[key];
      return text === undefined ? [] : [[key, cleaned(text)] as const];
    },
  );
  return {
    outcome: result.outcome,
    summary: oneLine(cleaned(result.summary)),
    ...Object.fromEntries(sections.filter(([, text]) => text !== '')),
  };
}

export const threadResultTool = sparkTool({
  name: 'spark_thread_result',
  title: 'State the thread’s result',
  needs: 'thread_result',
  description:
    'End this thread’s task with its report: the outcome, a one-line summary and optional sections. Spark sends it to the chat that started this thread, with its own branch and pull request record. Call once, as your last step.',
  input: statedResultShape,
  run: async (args, context) => {
    const { conversationId, runId } = context.scope;
    const askId =
      conversationId && runId ? await taskAskOfTurn(context.deps.db, conversationId, runId) : null;
    if (!askId) throw new SparkToolError(NOT_A_TASK_TURN);
    if (!(await saveStatedResult(context.deps.db, askId, storable(args)))) {
      throw new SparkToolError(NOT_A_TASK_TURN);
    }
    return { outcome: args.outcome, message: RECORDED };
  },
});
