import { describe, expect, it } from 'vitest';
import type { ProviderOutput } from '../../providers/provider.ts';
import { createTurnMapper } from './subagent-updates.ts';
import { finishTurn } from './turn-finish.ts';
import { stopMeta, type TurnStop } from './turn-stop.ts';

const agent = { name: 'Test' };

function turn() {
  const mapper = createTurnMapper('Test', false);
  const outputs: ProviderOutput[] = [];
  const finish = (stop: TurnStop) =>
    finishTurn(agent, {}, stop, mapper, (pushed) => outputs.push(...pushed));
  const names = () =>
    outputs.flatMap((output) => (output.kind === 'step_started' ? [output.name] : []));
  return { mapper, outputs, finish, names };
}

const openCall = {
  sessionUpdate: 'tool_call',
  toolCallId: 't1',
  title: 'Watch the build',
  kind: 'other',
  status: 'in_progress',
} as const;

describe('a turn that stopped without a reported reason', () => {
  it('finishes with a note that says so, not with an error about a missing reply', () => {
    const { finish, names } = turn();
    expect(() => finish('unreported')).not.toThrow();
    expect(names()).toEqual(['Test stopped without saying why']);
  });

  it('still fails when the agent reported a failure', () => {
    const { mapper, finish } = turn();
    mapper.stopped({
      jetbrains: { air: { sessionFailure: { severity: 'error', title: 'Out of credit' } } },
    });
    expect(() => finish('unreported')).toThrow(/Out of credit/);
  });

  it('keeps the error for a clean finish with no reply and no work', () => {
    expect(() => turn().finish('end_turn')).toThrow(/finished without a reply/);
  });
});

describe('tool steps still open when the turn ends', () => {
  const finished = (outputs: ProviderOutput[]) =>
    outputs.filter((output) => output.kind === 'step_finished' && output.tool === true);

  it('stay open when the agent may still be running them', () => {
    const { mapper, outputs, finish } = turn();
    outputs.push(...mapper.map(openCall));
    mapper.stopped(stopMeta({ reasonReported: true, liveTools: ['t1'] }));
    finish('end_turn');
    expect(finished(outputs)).toEqual([]);
    expect(outputs).not.toContainEqual(expect.objectContaining({ kind: 'tool_result' }));
  });

  it('close as stopped when the agent went idle and its reported list leaves them out', () => {
    const { mapper, outputs, finish, names } = turn();
    outputs.push(...mapper.map(openCall));
    mapper.stopped(stopMeta({ reasonReported: true, liveTools: [] }));
    finish('end_turn');
    expect(finished(outputs)).toHaveLength(1);
    expect(names()).toContainEqual(expect.stringMatching(/^Stopped: /));
  });

  it('close when only a sub-agent still runs a call with the same id', () => {
    const { mapper, outputs, finish } = turn();
    outputs.push(...mapper.map(openCall));
    mapper.stopped(
      stopMeta({ reasonReported: true, liveTools: [], childLiveTools: { child: ['t1'] } }),
    );
    finish('end_turn');
    expect(finished(outputs)).toHaveLength(1);
  });

  it('follow the list sent with the end of work the agent started on its own', () => {
    const { mapper, outputs, finish } = turn();
    outputs.push(...mapper.map(openCall));
    mapper.stopped(stopMeta({ reasonReported: true, liveTools: [] }));
    mapper.map({
      sessionUpdate: 'session_info_update',
      _meta: { sparkV2Idle: true, ...stopMeta({ liveTools: ['t1'] }) },
    });
    finish('end_turn');
    expect(finished(outputs)).toEqual([]);
  });

  it('close as finished on protocol v1, where no list exists', () => {
    const { mapper, outputs, finish, names } = turn();
    outputs.push(...mapper.map(openCall));
    finish('end_turn');
    expect(finished(outputs)).toHaveLength(1);
    expect(names()).not.toContainEqual(expect.stringMatching(/^Stopped: /));
  });
});
