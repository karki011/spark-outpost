import { describe, expect, it } from 'vitest';
import type { ApprovalRequest } from '../../approvals/decide.ts';
import type { NewApproval } from '../../persistence/approvals.ts';
import { UNATTENDED_NEVER_WAITS } from '../../workflow/card-waits.ts';
import { raiseCommandCard, type CardRun } from './terminal-run-start.ts';

describe('raiseCommandCard', () => {
  it('raises no card in a run started by a schedule or a trigger', async () => {
    const run = {
      db: {
        query: () => {
          throw new Error('no card should be written');
        },
      },
      unattended: true,
    } as unknown as CardRun;
    const answer = await raiseCommandCard(
      run,
      {} as NewApproval,
      {} as ApprovalRequest,
      () => undefined,
    );
    expect(answer).toEqual({ outcome: 'cancelled', note: UNATTENDED_NEVER_WAITS });
  });
});
