// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { WorkTab } from '../../tasks/work-tabs.ts';
import { useChatAgents } from './use-chat-agents.ts';

const RUN = '00000000-0000-4000-8000-0000000000a1';

function useAgentsOn(start: WorkTab) {
  const [tab, setTab] = useState<WorkTab>(start);
  const agents = useChatAgents();
  return { tab, setTab, agents };
}

describe('opening the agents list', () => {
  it('leaves the Plan tab, which hides the list, and opens Work', () => {
    const setView = vi.fn();
    const { result } = renderHook(() => useAgentsOn('plan'));
    act(() => result.current.agents.open({ setView }, result.current.setTab, RUN));
    expect(result.current.tab).toBe('crew');
    expect(setView).toHaveBeenCalledWith('work');
  });

  it('switches from Changes to Agents', () => {
    const { result } = renderHook(() => useAgentsOn('changes'));
    act(() => result.current.agents.open({ setView: vi.fn() }, result.current.setTab, RUN));
    expect(result.current.tab).toBe('crew');
  });
});
