import { describe, expect, it } from 'vitest';
import {
  sidebarRoom,
  hidesWaitingRow,
  PLAN_PANEL_LIMITS,
  planFillsPanel,
  shownWorkTab,
  workPanelWidth,
  workTabs,
} from './work-tabs.ts';

const NONE = { todo: false, steps: false, subChats: false, plan: false, crew: false };

describe('the Work panel tabs', () => {
  it('always end with Links, Changes and Cost', () => {
    expect(workTabs(NONE)).toEqual(['links', 'changes', 'cost']);
  });

  it('put the Plan tab after To-do, Steps and Sub-chats and before Crew', () => {
    expect(workTabs({ todo: true, steps: true, subChats: true, plan: true, crew: true })).toEqual([
      'todo',
      'steps',
      'sub-chats',
      'plan',
      'crew',
      'links',
      'changes',
      'cost',
    ]);
  });

  it('fall back to the first tab when the asked one is not offered', () => {
    expect(shownWorkTab(workTabs(NONE), 'plan')).toBe('links');
    expect(shownWorkTab(workTabs({ ...NONE, plan: true }), 'plan')).toBe('plan');
  });
});

describe('the plan filling the Work panel', () => {
  it('fills only on the Plan tab', () => {
    expect(planFillsPanel({ tab: 'plan', phone: false, remote: false })).toBe(true);
    expect(planFillsPanel({ tab: 'links', phone: false, remote: false })).toBe(false);
  });

  it('never fills on a phone or a paired device', () => {
    expect(planFillsPanel({ tab: 'plan', phone: true, remote: false })).toBe(false);
    expect(planFillsPanel({ tab: 'plan', phone: false, remote: true })).toBe(false);
  });

  it('uses the plan width while it fills, and the remembered width otherwise', () => {
    const other = {
      width: 500,
      limits: { key: 'other', min: 340, max: 640, fallback: 432 },
      setWidth: undefined,
    };
    const plan = { width: null, limits: PLAN_PANEL_LIMITS, setWidth: undefined };
    expect(workPanelWidth(true, plan, other)).toBe(plan);
    expect(workPanelWidth(false, plan, other)).toBe(other);
    expect(PLAN_PANEL_LIMITS.fallback).toBe(640);
    expect(PLAN_PANEL_LIMITS.key).not.toBe(other.limits.key);
  });
});

describe('a waiting row', () => {
  it('is hidden only for the approval the Plan tab is answering', () => {
    expect(hidesWaitingRow('a', 'a')).toBe(true);
    expect(hidesWaitingRow('a', 'b')).toBe(false);
    expect(hidesWaitingRow('a', null)).toBe(false);
    expect(hidesWaitingRow(null, null)).toBe(false);
  });
});

describe('room kept for the chat list beside the plan', () => {
  it('is the docked width, the default without a saved one, and none when collapsed', () => {
    expect(sidebarRoom({ collapsed: false, width: 340 }, 300)).toBe(340);
    expect(sidebarRoom({ collapsed: false, width: null }, 300)).toBe(300);
    expect(sidebarRoom({ collapsed: true, width: 340 }, 300)).toBe(0);
    expect(sidebarRoom(null, 300)).toBe(0);
  });
});
