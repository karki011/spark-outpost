// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@spark-outpost/contracts';
import { CampPicker } from './CampPicker.tsx';

afterEach(cleanup);

function project(id: string, name: string, campConversationId: string | null): Project {
  return { id, name, campConversationId } as Project;
}

const SHOP = project('00000000-0000-4000-8000-000000000001', 'shop', 'chat-1');
const INFRA = project(
  '00000000-0000-4000-8000-000000000002',
  'infra-very-long-camp-name-for-the-offer-picker',
  null,
);

function picker(onChange = vi.fn()) {
  render(
    <CampPicker
      projects={[SHOP, INFRA]}
      value={INFRA.id}
      suggested={INFRA.id}
      newCamp={[]}
      disabled={false}
      onChange={onChange}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Camp' }));
  return screen.getByRole('menu', { name: 'Camp' });
}

describe('the Move to a camp? picker', () => {
  it('lists the named camp first, each camp named with its note after a comma', () => {
    const menu = picker();
    const names = [...menu.querySelectorAll('[role="menuitemradio"]')].map(
      (item) => item.getAttribute('aria-label') ?? item.textContent,
    );
    expect(names).toEqual([`${INFRA.name}, named by the agent`, 'shop']);
  });

  it('keeps the whole name and note in a tooltip when the row is cut short', () => {
    const menu = picker();
    const row = menu.querySelector('[role="menuitemradio"]')!;
    expect(row.getAttribute('title')).toBe(`${INFRA.name}, named by the agent`);
    expect(screen.getByRole('button', { name: 'Camp' }).getAttribute('title')).toBe(INFRA.name);
  });

  it('picks a camp and offers no No camp row', () => {
    const onChange = vi.fn();
    const menu = picker(onChange);
    expect(screen.queryByRole('menuitem', { name: 'No camp' })).toBeNull();
    fireEvent.click(menu.querySelectorAll('[role="menuitemradio"]')[1]!);
    expect(onChange).toHaveBeenCalledWith(SHOP.id);
  });
});
