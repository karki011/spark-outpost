import { describe, expect, it } from 'vitest';
import { loadError } from './load-error.ts';

describe('loadError', () => {
  it('says what went wrong in plain words and keeps the code', () => {
    expect(loadError('ERR_CONNECTION_REFUSED')).toEqual({
      line: 'Nothing is answering at this address.',
      code: 'ERR_CONNECTION_REFUSED',
    });
    expect(loadError("ERR_NAME_NOT_RESOLVED (-105) loading 'https://nope.example/'").code).toBe(
      'ERR_NAME_NOT_RESOLVED',
    );
    expect(loadError('ERR_CERT_DATE_INVALID').line).toContain('certificate');
  });

  it('shows text it does not know as it is', () => {
    expect(loadError('The page stopped working.')).toEqual({
      line: 'The page stopped working.',
      code: null,
    });
    expect(loadError('ERR_SOMETHING_NEW')).toEqual({ line: 'ERR_SOMETHING_NEW', code: null });
  });
});
