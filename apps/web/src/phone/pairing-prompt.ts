export const PAIRING_PROMPT_LABEL = 'Pairing request';
export const PAIRING_PROMPT_OPEN = 'Open Devices';
const PAIRING_PROMPT_POLL_MS = 5000;

interface PromptPollInput {
  on: boolean;
  hidden: boolean;
  onDevicesTab: boolean;
}

export function pairingPromptPollMs(input: PromptPollInput): number | false {
  if (!input.on || input.hidden || input.onDevicesTab) return false;
  return PAIRING_PROMPT_POLL_MS;
}
