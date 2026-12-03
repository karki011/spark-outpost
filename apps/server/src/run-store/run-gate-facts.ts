import type { Approval } from '@spark-outpost/contracts';
import type { BaseUpdate } from '../approvals/base-update.ts';
import type { ApprovalRequest, DecideOptions } from '../approvals/decide.ts';
import type { SparkRuleContext } from '../approvals/gh-rules.ts';
import type { OwnRepo } from '../approvals/own-repo.ts';
import type { PublishGrant } from '../approvals/publish-policy.ts';
import type { Held } from '../crew-flows/held-sends.ts';

type DecidedCard = Pick<Approval, 'kind' | 'title' | 'payload'>;

export interface GateRules {
  allowed: DecidedCard[];
  rejected: DecidedCard[];
  projectAllowlist: string[];
  instructionGrants: ReadonlySet<string>;
}

export interface GateFactsAsked {
  runId: string;
  request: ApprovalRequest;
  baseUpdateRoot: string | null;
  publish: PublishGrant | undefined;
}

export interface GateFacts {
  baseUpdate: BaseUpdate | null;
  own: OwnRepo | null;
  outsideWriteGrant: boolean;
  sparkRules: SparkRuleContext;
  publish: Pick<DecideOptions, 'publish'>;
}

export interface RunGateFacts {
  gateRules(runId: string): Promise<GateRules>;
  gateFacts(asked: GateFactsAsked): Promise<GateFacts>;
  outsideWriteSession(runId: string): Promise<string | null>;
  recordHeldSend(runId: string, held: Held): Promise<void>;
}
