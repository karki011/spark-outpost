import { ProviderError, type ProviderOutput, type ProviderTurn } from '../../providers/provider.ts';
import type { AgentDefinition } from './agents.ts';
import { failureError } from './errors.ts';
import type { TurnMapper } from './subagent-updates.ts';
import { UNREPORTED_STOP, type TurnStop } from './turn-stop.ts';

export function finishTurn(
  definition: Pick<AgentDefinition, 'name'>,
  turn: Pick<ProviderTurn, 'live'>,
  stopReason: TurnStop,
  mapper: TurnMapper,
  push: (outputs: ProviderOutput[]) => void,
): void {
  push(mapper.finish(stopReason === 'cancelled'));
  const continuation = turn.live?.continuation === true;
  const stalled = stopReason === 'end_turn' && !continuation ? mapper.stalled() : null;
  const failure = mapper.failure() ?? stalled;
  if (failure && stopReason !== 'cancelled') throw failureError(definition.name, failure);
  if (stopReason === 'end_turn' && !continuation && !mapper.repliedWithText()) {
    if (!mapper.didWork()) {
      throw new ProviderError(
        `${definition.name} finished without a reply. It may not be able to reach its model, so check that it's signed in and try again.`,
      );
    }
    push(mapper.note('Finished without a written reply'));
  }
  if (stopReason === UNREPORTED_STOP) {
    push(mapper.note(`${definition.name} stopped without saying why`));
  }
  if (stopReason === 'max_tokens') push(mapper.note('Reply stopped at the length limit'));
  if (stopReason === 'refusal') {
    throw new ProviderError(`${definition.name} declined to answer this request.`);
  }
  if (stopReason === 'max_turn_requests') {
    throw new ProviderError(`${definition.name} stopped after reaching its turn limit.`);
  }
}
