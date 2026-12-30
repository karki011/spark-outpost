// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  SaveWorkflow,
  WorkflowSchedule,
  WorkflowSummary,
  WorkflowTriggers,
} from '@spark-outpost/contracts';

const api = vi.hoisted(() => ({
  calls: [] as string[],
  saved: [] as Pick<WorkflowSummary, 'id' | 'name'>[],
  workflow: null as SaveWorkflow | null,
  schedule: null as WorkflowSchedule | null,
  triggers: null as WorkflowTriggers | null,
  failSchedule: false,
}));

vi.mock('../crew-flows/workflows-api.ts', async (original) => {
  const workflowsApi = {
    list: async () => api.saved,
    save: async (input: SaveWorkflow) => {
      api.calls.push('workflow');
      api.workflow = input;
      return { workflow: input.workflow, hash: 'hash-1' };
    },
  };
  return {
    ...(await original<Record<string, unknown>>()),
    workflowsApi,
    createWorkflowsApi: () => workflowsApi,
  };
});
vi.mock('../crew-flows/schedule-api.ts', async (original) => {
  const scheduleApi = {
    save: async (id: string, schedule: WorkflowSchedule) => {
      api.calls.push(`schedule:${id}`);
      if (api.failSchedule) throw new Error('That project is not in Spark');
      api.schedule = schedule;
      return {};
    },
  };
  return {
    ...(await original<Record<string, unknown>>()),
    scheduleApi,
    createScheduleApi: () => scheduleApi,
  };
});
vi.mock('../crew-flows/triggers-api.ts', async (original) => {
  const triggersApi = {
    save: async (id: string, triggers: WorkflowTriggers) => {
      api.calls.push(`triggers:${id}`);
      api.triggers = triggers;
      return {};
    },
  };
  return {
    ...(await original<Record<string, unknown>>()),
    triggersApi,
    createTriggersApi: () => triggersApi,
  };
});
vi.mock('../chat/project/use-chat-repos.ts', () => ({ useProjects: () => ({ data: [] }) }));
vi.mock('../projects/use-add-folder.tsx', () => ({
  useAddFolder: () => ({
    actions: [{ id: 'add-folder', label: 'Add folder…', onSelect: () => {} }],
    flow: null,
  }),
}));

const { SparkCheckDialog } = await import('./SparkCheckDialog.tsx');

const SPARK = { id: '11111111-1111-4111-8111-111111111111', name: 'Scout' };

function show() {
  const onCreated = vi.fn();
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SparkCheckDialog spark={SPARK} onCreated={onCreated} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onCreated, onClose };
}

const fill = () => {
  fireEvent.change(screen.getByLabelText('What to check'), {
    target: { value: 'Tell me about stale reviews.' },
  });
  fireEvent.change(screen.getByLabelText('Every'), { target: { value: '30' } });
};
const create = () => fireEvent.click(screen.getByRole('button', { name: 'Create check' }));

beforeEach(() => {
  api.calls = [];
  api.saved = [];
  api.workflow = null;
  api.schedule = null;
  api.triggers = null;
  api.failSchedule = false;
});
afterEach(cleanup);

describe('SparkCheckDialog', () => {
  it('opens as a labelled dialog with the duty focused, and says where checks run', () => {
    show();
    const dialog = screen.getByRole('dialog', { name: 'Check on a schedule' });
    expect(document.activeElement).toBe(screen.getByLabelText('What to check'));
    expect(dialog.textContent).toContain('Checks run only while Spark is open on your');
    expect(dialog.textContent).toContain('Missed checks are skipped');
    expect(screen.getByRole('group', { name: 'How often' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /camp$/i })).toBeTruthy();
  });

  it('closes on Esc and on Cancel', () => {
    const { onClose } = show();
    fireEvent.keyDown(screen.getByLabelText('What to check'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('closes only the project menu on Esc while it is open', () => {
    const { onClose } = show();
    const picker = screen.getByRole('button', { name: /camp$/i });
    fireEvent.click(picker);
    expect(picker.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menuitem', { name: 'Add folder…' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Camp' }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(picker.getAttribute('aria-expanded')).toBe('false');
  });

  it('asks for the duty and the interval before saving anything', async () => {
    show();
    create();
    expect(await screen.findByText('Say what to check.')).toBeTruthy();
    expect(screen.getByText(/Every takes a whole number/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('What to check'));
    expect(screen.getByLabelText('What to check').getAttribute('aria-invalid')).toBe('true');
    expect(api.calls).toEqual([]);
  });

  it('saves one step for the Spark, quiet on, missed checks skipped, schedule last', async () => {
    api.saved = [{ id: 'scout-check', name: 'scout CHECK' }];
    const { onCreated } = show();
    fill();
    create();
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('scout-check-2'));
    expect(api.calls).toEqual(['workflow', 'triggers:scout-check-2', 'schedule:scout-check-2']);
    expect(api.workflow).toEqual({
      baseHash: null,
      workflow: {
        id: 'scout-check-2',
        name: 'Scout check 2',
        steps: [
          {
            id: 'scout',
            sparkId: SPARK.id,
            prompt: 'Tell me about stale reviews.',
            dependsOn: [],
            join: 'all',
            onFailure: 'stop',
          },
        ],
      },
    });
    expect(api.triggers).toMatchObject({ quietWhenClean: true, projectId: null, commit: false });
    expect(api.schedule).toMatchObject({
      enabled: true,
      every: 30,
      unit: 'hours',
      missed: 'skip',
      projectId: null,
    });
  });

  it('keeps what saved and retries only the rest', async () => {
    api.failSchedule = true;
    const { onCreated } = show();
    fill();
    create();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('The schedule didn’t save');
    expect(onCreated).not.toHaveBeenCalled();
    api.failSchedule = false;
    api.calls = [];
    create();
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('scout-check'));
    expect(api.calls).toEqual(['schedule:scout-check']);
  });
});
