import type { VoiceEvent } from './voice.ts';
export const VOICE_APPROVAL_NOTE = 'Confirmed with Voice ID';
export const challengeMs = 20000;
export function isPilotConfirmation(text: string) {
  return /^allow (?:opening|reading) .+ code \d{4}$/.test(normalized(text));
}
const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
function normalized(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[.!?]$/, '')
    .replace(/\b(?:zero|one|two|three|four|five|six|seven|eight|nine)\b/g, (d) =>
      String(digits.indexOf(d)),
    )
    .replace(/[, ]+/g, ' ')
    .replace(/(\d) (?=\d)/g, '$1');
}
export function confirms(
  challenge: { phrase: string; start: number },
  event: VoiceEvent,
  now: number,
) {
  return (
    event.kind === 'wake' &&
    event.verifiedAddressed === true &&
    !event.meetingId &&
    !event.conversation &&
    now >= challenge.start &&
    now - challenge.start < challengeMs &&
    normalized(event.text) === normalized(challenge.phrase)
  );
}
