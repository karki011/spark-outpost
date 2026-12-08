import { sentOutTitle, type RailFlag } from '@spark-outpost/contracts';

const RUN = '11111111-1111-4111-8111-111111111111';

export function sendFlag(index: number, over: Partial<RailFlag> = {}): RailFlag {
  const target = `to site${index}.example.com`;
  return {
    id: `7f3c1a2e-0c4b-4a61-9a4e-${String(index).padStart(12, '0')}`,
    runId: RUN,
    turnRunId: RUN,
    rail: 'sent_out',
    title: sentOutTitle('Claude', target, ['web page https://docs.example.com']),
    paths: [target],
    inside: false,
    originals: [],
    status: 'open',
    createdAt: new Date(Date.UTC(2026, 8, 26, 10, 0, index)).toISOString(),
    ...over,
  };
}
