import { useMutation } from '@tanstack/react-query';
import type {
  Approval,
  ApprovalOption,
  ApprovalScope,
  QuestionAnswerInput,
} from '@spark-outpost/contracts';
import { createApprovalsApi } from '../api/approvals.ts';
import { shownOptions } from '../chat/approvals/approval-outcome.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';

export interface Decided {
  title: string;
  sub: string;
}

export function findOption(approval: Approval, kind: ApprovalOption['kind']) {
  return shownOptions(approval).find((option) => option.kind === kind && !option.unavailableReason);
}

export function useDecide(
  approval: Approval | null,
  onDecided: (decided: Decided) => void,
  who: string,
) {
  const approvalsApi = usePlaceApi(createApprovalsApi);
  return useMutation({
    mutationFn: ({
      option,
      scope,
      note,
      answers,
    }: {
      option: ApprovalOption;
      scope: ApprovalScope;
      said?: Decided;
      note?: string;
      answers?: QuestionAnswerInput[];
    }) =>
      approvalsApi.decide(approval!.id, {
        optionId: option.optionId,
        scope,
        payloadHash: approval!.payloadHash,
        ...(note === undefined ? {} : { note }),
        ...(answers === undefined ? {} : { answers }),
      }),
    onSuccess: (_result, { option, scope, said }) => {
      const allowed = option.kind.startsWith('allow');
      if (said) {
        onDecided(said);
      } else if (scope === 'project') {
        onDecided({ title: 'Allowed in this camp', sub: 'It won’t ask again here.' });
      } else if (allowed) {
        onDecided({ title: 'Allowed once', sub: `${who} carries on.` });
      } else {
        onDecided({ title: 'Denied', sub: `${who} will try another way.` });
      }
    },
  });
}
