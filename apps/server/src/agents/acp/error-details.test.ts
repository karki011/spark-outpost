import { RequestError } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import { toProviderError } from './errors.ts';

const message = (error: unknown) => toProviderError('Gemini', error, '').message;

describe('an agent error with details', () => {
  it('says the reason the agent gave, not only "Internal error"', () => {
    const refused = RequestError.internalError({
      details: 'Cannot enable privileged approval modes in an untrusted folder.',
    });
    expect(message(refused)).toBe(
      "Gemini reported an error: Internal error: Cannot enable privileged approval modes in an untrusted folder. Trust this project's folder in Gemini itself, then try again.",
    );
  });

  it('keeps the message as it was when the error has no details', () => {
    expect(message(RequestError.internalError())).toBe('Gemini reported an error: Internal error');
    expect(message(RequestError.internalError({ other: 1 }))).toBe(
      'Gemini reported an error: Internal error',
    );
  });
});
