import {
  challengeMs,
  confirms,
  isPilotConfirmation,
  type VoiceEvent,
} from '@spark-outpost/contracts';
export function voiceChallenge() {
  let pending: { key: string; phrase: string; start: number; matched: boolean } | undefined;
  function clear() {
    pending = undefined;
  }
  function observe(event: VoiceEvent) {
    if (!pending) return;
    if (
      event.kind === 'wakeStop' ||
      event.kind === 'speakerRejected' ||
      event.kind === 'press' ||
      event.kind === 'screenClosed'
    )
      return clear();
    if (event.kind !== 'wake') return;
    if (pending.matched || !confirms(pending, event, performance.now())) return clear();
    pending.matched = true;
  }
  function handle(input: unknown) {
    const current = pending;
    clear();
    if (
      !input ||
      typeof input !== 'object' ||
      !('key' in input) ||
      typeof input.key !== 'string' ||
      !input.key ||
      input.key.length > 512
    )
      return false;
    if ('phrase' in input) {
      if (
        typeof input.phrase !== 'string' ||
        input.phrase.length > 160 ||
        !isPilotConfirmation(input.phrase)
      )
        return false;
      pending = { key: input.key, phrase: input.phrase, start: performance.now(), matched: false };
      return true;
    }
    return (
      !!current?.matched &&
      current.key === input.key &&
      performance.now() - current.start < challengeMs
    );
  }
  return { clear, observe, handle };
}
