import { describe, expect, it } from 'vitest';
import { publishRequested } from '../src/approvals/publish-policy.ts';
import { userText } from '../src/threads/user-asked.ts';
import { explicitlyAsked } from '../src/spark-mcp/actions/action-policy.ts';

const OPEN_A_PR = 'Add the endpoint and open a PR.';
const FILE_A_BUG = 'File a bug for the crash on save.';

describe('whose text a turn carries', () => {
  it('is the user’s for an ordinary message', () => {
    expect(userText({ userRequest: OPEN_A_PR })).toBe(OPEN_A_PR);
    expect(publishRequested(userText({ userRequest: OPEN_A_PR }))).toBe(true);
  });

  it('is empty when another chat wrote "open a PR"', () => {
    const text = userText({ userRequest: OPEN_A_PR, assistantSent: true });
    expect(text).toBe('');
    expect(publishRequested(text)).toBe(false);
  });

  it('is empty when another chat wrote "file a bug"', () => {
    const text = userText({ userRequest: FILE_A_BUG, assistantSent: true });
    expect(explicitlyAsked('create_ticket', FILE_A_BUG)).toBe(true);
    expect(explicitlyAsked('create_ticket', text)).toBe(false);
  });
});
