// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RunState } from './RunState.tsx';

afterEach(cleanup);

describe('RunState', () => {
  it('says a running workflow waits for the usage limit and when it resumes', () => {
    const until = new Date();
    until.setHours(23, 59, 0, 0);
    const { container } = render(
      <RunState status="running" usageWaitUntil={until.toISOString()} />,
    );
    const state = container.querySelector('.wf-state')!;
    expect(state.getAttribute('data-state')).toBe('waiting');
    expect(state.querySelector('svg')).not.toBeNull();
    expect(state.textContent).toMatch(/^Waiting for usage limit · resumes at \S/);
  });

  it('shows Running when nothing waits and ignores a wait once the run ended', () => {
    const until = new Date().toISOString();
    expect(render(<RunState status="running" />).container.textContent).toBe('Running');
    cleanup();
    expect(render(<RunState status="failed" usageWaitUntil={until} />).container.textContent).toBe(
      'Failed',
    );
  });
});
