import { expect, it } from 'vitest';
import { pilotCandidate } from './pilot-apps.ts';
import { quickCommand } from './quick-command.ts';
it.each(['Could you please open Zoom Workplace?', 'Bring Zoom Workplace to the front'])(
  'matches the whole alias for %s',
  (text) => {
    expect(pilotCandidate(text)).toMatchObject({ intent: 'open_app', app: 'Zoom' });
  },
);
it.each(['Close PRs', 'Close pull requests'])('leaves %s out of window controls', (text) =>
  expect(quickCommand(text)).toBeNull(),
);
