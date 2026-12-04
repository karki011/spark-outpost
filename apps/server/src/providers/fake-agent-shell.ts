import { checkoutIdAt } from '../hosted/checkout/layout.ts';
import { runSandbox } from '../hosted/sandbox/run-sandbox.ts';
import type { ProviderOutput, ProviderTurn } from './provider.ts';

export const FAKE_SHELL_TRIGGER = '#agent-sh\n';
const OUTPUT_TAIL = 2_000;

export function wantsAgentShell(prompt: string): boolean {
  return prompt.startsWith(FAKE_SHELL_TRIGGER);
}

function runScript(script: string, cwd: string, signal: AbortSignal | undefined) {
  return new Promise<{ code: number | null; output: string }>((resolve) => {
    let output = '';
    const { child } = runSandbox().spawn(checkoutIdAt(cwd), {
      command: '/bin/sh',
      args: ['-c', script],
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C' },
      cwd,
      signal,
    });
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-OUTPUT_TAIL);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (error) => resolve({ code: null, output: error.message }));
    child.on('close', (code) => resolve({ code, output }));
  });
}

export async function* fakeAgentShellTurn(turn: ProviderTurn): AsyncGenerator<ProviderOutput> {
  const root = turn.projectRoots?.[0];
  if (!root || turn.mode !== 'do') {
    yield { kind: 'text_delta', delta: 'shell=unavailable' };
    return;
  }
  const step = 'Ran a shell script';
  yield { kind: 'step_started', name: step, tool: true, toolKind: 'execute' };
  const ran = await runScript(turn.prompt.slice(FAKE_SHELL_TRIGGER.length), root, turn.signal);
  yield { kind: 'step_finished', name: step, tool: true, toolKind: 'execute' };
  yield { kind: 'text_delta', delta: `shell=exit ${ran.code ?? 'error'}\n${ran.output}` };
}
