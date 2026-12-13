// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@spark-outpost/contracts';
import type { PickerAction } from '../../ui/ChoicePicker.tsx';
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

function picker(onChange = vi.fn(), newCamp: PickerAction[] = []) {
  render(
    <CampPicker
      projects={[SHOP, INFRA]}
      value={INFRA.id}
      suggested={INFRA.id}
      newCamp={newCamp}
      disabled={false}
      onChange={onChange}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /camp$/i }));
  return screen.getByRole('menu', { name: 'Camp' });
}

describe('the Move to a camp? picker', () => {
  it('names the button starting with the text it shows', () => {
    const { rerender } = render(
      <CampPicker
        projects={[SHOP]}
        value={null}
        suggested={null}
        newCamp={[]}
        disabled={false}
        onChange={vi.fn()}
      />,
    );
    const button = screen.getByRole('button', { name: 'Choose a camp' });
    expect(button.textContent).toBe('Choose a camp');
    rerender(
      <CampPicker
        projects={[SHOP]}
        value={SHOP.id}
        suggested={null}
        newCamp={[]}
        disabled={false}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'shop, camp' }).textContent).toBe('shop');
  });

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
    expect(screen.getByRole('button', { name: /camp$/i }).getAttribute('title')).toBe(INFRA.name);
  });

  it('picks a camp and offers no No camp row', () => {
    const onChange = vi.fn();
    const menu = picker(onChange);
    expect(screen.queryByRole('menuitem', { name: 'No camp' })).toBeNull();
    fireEvent.click(menu.querySelectorAll('[role="menuitemradio"]')[1]!);
    expect(onChange).toHaveBeenCalledWith(SHOP.id);
  });

  it('closes when the Camp button is pressed while the menu is open', () => {
    picker();
    const button = screen.getByRole('button', { name: /camp$/i });
    fireEvent.pointerDown(button);
    fireEvent.click(button, { detail: 1 });
    expect(screen.queryByRole('menu', { name: 'Camp' })).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('stays closed after a touch tap, whose pointer leaves before the click', () => {
    picker();
    const button = screen.getByRole('button', { name: /camp$/i });
    fireEvent.pointerDown(button);
    fireEvent.pointerUp(button);
    fireEvent.pointerLeave(button);
    fireEvent.click(button, { detail: 1 });
    expect(screen.queryByRole('menu', { name: 'Camp' })).toBeNull();
  });

  it('leaves the menu open on a press of the Camp button until its click, and reopens from the keyboard', () => {
    picker();
    const button = screen.getByRole('button', { name: /camp$/i });
    fireEvent.pointerDown(button);
    expect(screen.getByRole('menu', { name: 'Camp' })).toBeTruthy();
    fireEvent.click(button, { detail: 1 });
    expect(screen.queryByRole('menu', { name: 'Camp' })).toBeNull();
    fireEvent.click(button, { detail: 0 });
    expect(screen.getByRole('menu', { name: 'Camp' })).toBeTruthy();
  });

  it('gives focus back to the Camp button before New camp opens its dialog', () => {
    let focused: Element | null = null;
    const onSelect = vi.fn(() => {
      focused = document.activeElement;
    });
    picker(vi.fn(), [{ id: 'new', label: 'New camp…', onSelect }]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'New camp…' }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(focused).toBe(screen.getByRole('button', { name: /camp$/i }));
  });
});
