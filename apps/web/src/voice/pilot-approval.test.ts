import { expect, it } from 'vitest';
import type { Approval, VoiceEvent } from '@spark-outpost/contracts';
import { isPilotConfirmation, confirms, voiceApproval, challengeMs } from './pilot-approval.ts';

const challenge = { phrase: 'Allow opening Notes code 1 2 3 4', start: 100 };
const wake = {
  kind: 'wake',
  verifiedAddressed: true,
  handsFree: false,
  text: 'Allow opening Notes, code one two three four.',
} as const;
it('only suppresses challenge-shaped replies', () => {
  expect(isPilotConfirmation(wake.text)).toBe(true);
  expect(isPilotConfirmation('Allow reading Notes code 0000')).toBe(true);
  expect(isPilotConfirmation('Allow reading Notes')).toBe(false);
  expect(isPilotConfirmation('Allow opening the app in Settings')).toBe(false);
});
it('requires an addressed speaker match, exact task, app and fresh code', () => {
  expect(confirms(challenge, wake, 101)).toBe(true);
  expect(confirms(challenge, { ...wake, text: 'Allow opening Notes code 1234' }, 101)).toBe(true);
  for (const event of [
    { ...wake, meetingId: 'm' },
    { ...wake, conversation: true },
    { kind: 'wake', text: wake.text, handsFree: true },
    { kind: 'wakeStop' },
    ...[
      'Yes',
      'Allow opening Notes',
      'Allow reading Notes code 1234',
      'Allow opening Finder code 1234',
      'Allow opening Notes code 1234 actually no',
    ].map((text) => ({ ...wake, text })),
  ] satisfies VoiceEvent[]) {
    expect(confirms(challenge, event, 101)).toBe(false);
  }
  expect(confirms(challenge, wake, 99)).toBe(false);
  expect(confirms(challenge, wake, 100 + challengeMs)).toBe(false);
});

it('rejects generic access, other actions, mismatched apps and ambiguous cards', () => {
  const action = {
    action: 'mac_use_app',
    pilot: true,
    pilotIntent: 'read_app',
    app: 'Notes',
    bundleId: 'com.apple.Notes',
  };
  const card = {
    id: 'card',
    runId: 'run',
    kind: 'spark_action',
    status: 'pending',
    payloadHash: 'bound',
    options: [{ kind: 'allow_once', optionId: 'confirm' }],
    payload: { sparkAction: action },
  } as unknown as Approval;
  const eligible = (...cards: Approval[]) => voiceApproval(cards, 'run', 'Nova');
  expect(eligible(card)).toMatchObject({
    read: true,
    name: 'Nova',
    decision: { scope: 'once', payloadHash: 'bound' },
  });
  expect(eligible({ ...card, payload: { ...card.payload, destroy: {} } } as Approval)).toBeNull();
  expect(eligible(card, card)).toBeNull();
  expect(eligible({ ...card, runId: 'old' })).toBeNull();
  expect(eligible({ ...card, status: 'allowed' })).toBeNull();
  expect(eligible({ ...card, options: [] })).toBeNull();
  for (const patch of [
    { action: 'mac_act' },
    { action: 'mac_draft' },
    { pilot: false },
    { pilotIntent: undefined },
    { bundleId: 'com.apple.finder' },
  ]) {
    expect(
      eligible({
        ...card,
        payload: { sparkAction: { ...action, ...patch } },
      } as unknown as Approval),
    ).toBeNull();
  }
});
