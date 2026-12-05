import type { ProviderOutput } from './provider.ts';

const FAKE_COMMENTARY_TRIGGER = '#commentary';
export const FAKE_COMMENTARY = [
  'I will read the message before I answer.',
  'Now I will write the reply.',
];

const FAKE_LIST_TRIGGER = '#commentary-list';
const FAKE_LIST = '- **First finding.** It names `src/a/file.ts` in the text.\n- Second finding.';

function narrates(prompt: string): boolean {
  return prompt.includes(FAKE_COMMENTARY_TRIGGER);
}

export function fakeCommentary(prompt: string): ProviderOutput[] {
  if (!narrates(prompt)) return [];
  const lines = prompt.includes(FAKE_LIST_TRIGGER)
    ? [...FAKE_COMMENTARY, FAKE_LIST]
    : FAKE_COMMENTARY;
  return lines.map((line, index): ProviderOutput => ({
    kind: 'text_delta',
    delta: index === 0 ? line : `\n\n${line}`,
    phase: 'commentary',
  }));
}

export function asFinalMessage(prompt: string, outputs: ProviderOutput[]): ProviderOutput[] {
  if (!narrates(prompt)) return outputs;
  const first = outputs.findIndex((output) => output.kind === 'text_delta');
  return outputs.map((output, index): ProviderOutput => {
    if (output.kind !== 'text_delta') return output;
    return {
      ...output,
      delta: index === first ? `\n\n${output.delta}` : output.delta,
      phase: 'final',
    };
  });
}
