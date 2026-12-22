import { describe, expect, it } from 'vitest';
import {
  DOCK_ABOVE,
  FLOAT_BELOW,
  SPLIT_FLOAT_BELOW,
  dockedSideWidth,
  floatsSidebar,
} from './sidebar-room.ts';

const base = { sideWidth: 300, sideInLayout: 300, floating: false };
const floating = { ...base, sideInLayout: 0, floating: true };
const hidden = { ...base, sideInLayout: 0 };

describe('floatsSidebar', () => {
  it('keeps the sidebar docked while the chat has room', () => {
    expect(floatsSidebar({ ...base, rooms: [900] })).toBe(false);
    expect(floatsSidebar({ ...base, rooms: [FLOAT_BELOW] })).toBe(false);
  });

  it('floats it once the docked sidebar squeezes the chat', () => {
    expect(floatsSidebar({ ...base, rooms: [FLOAT_BELOW - 1] })).toBe(true);
  });

  it('judges the narrowest of two chats side by side, against a lower bar', () => {
    expect(floatsSidebar({ ...base, rooms: [800, 380] })).toBe(false);
    expect(floatsSidebar({ ...base, rooms: [800, SPLIT_FLOAT_BELOW - 1] })).toBe(true);
  });

  it('counts the room the sidebar would take back when it is not docked', () => {
    expect(floatsSidebar({ ...floating, rooms: [760] })).toBe(true);
    expect(floatsSidebar({ ...hidden, rooms: [650] })).toBe(true);
    expect(floatsSidebar({ ...hidden, rooms: [800] })).toBe(false);
  });

  it('stays docked while the sidebar slides closed or open', () => {
    for (let shown = 300; shown >= 0; shown -= 25) {
      const rooms = [560 + (300 - shown)];
      expect(floatsSidebar({ ...base, sideInLayout: shown, rooms })).toBe(false);
    }
  });

  it('stays floating while the sidebar is out of the layout, however the chat moves', () => {
    for (let chat = 700; chat <= 760; chat += 10) {
      expect(floatsSidebar({ ...floating, rooms: [chat] })).toBe(true);
    }
  });

  it('shares the sidebar between two chats side by side', () => {
    expect(floatsSidebar({ ...hidden, rooms: [520, 520] })).toBe(false);
    expect(floatsSidebar({ ...hidden, rooms: [500, 500] })).toBe(true);
    expect(floatsSidebar({ ...base, sideInLayout: 150, rooms: [445, 445] })).toBe(false);
  });

  it('waits for clear room before docking again, so it never flickers at the edge', () => {
    expect(floatsSidebar({ ...floating, rooms: [300 + FLOAT_BELOW + 20] })).toBe(true);
    expect(floatsSidebar({ ...floating, rooms: [300 + DOCK_ABOVE] })).toBe(false);
  });

  it('keeps its choice while no chat is on screen', () => {
    expect(floatsSidebar({ ...base, rooms: [], floating: true })).toBe(true);
    expect(floatsSidebar({ ...base, rooms: [] })).toBe(false);
  });
});

describe('dockedSideWidth', () => {
  it('tracks the docked CSS widths across laptop and compact breakpoints', () => {
    expect(dockedSideWidth(null, 300, 1000)).toBe(248);
    expect(dockedSideWidth(null, 300, 1001)).toBe(280);
    expect(dockedSideWidth(null, 300, 1240)).toBe(280);
    expect(dockedSideWidth(null, 300, 1241)).toBe(300);
  });

  it('caps the saved width at the responsive sidebar limit', () => {
    expect(dockedSideWidth(360, 300, 1600)).toBe(360);
    expect(dockedSideWidth(null, 300, 1600)).toBe(300);
    expect(dockedSideWidth(400, 300, 1000)).toBe(320);
    expect(dockedSideWidth(480, 300, 1200)).toBe(432);
  });
});
