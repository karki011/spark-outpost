// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TeammateFace } from './TeammateFace.tsx';

const FACE = { shape: 'round', color: 'sky' } as const;

let frames: FrameRequestCallback[];

beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function nextFrame() {
  const callbacks = frames;
  frames = [];
  act(() => callbacks.forEach((callback) => callback(0)));
}

const asleep = () => document.querySelectorAll('.tm-face.asleep').length;

describe('faces starting to move', () => {
  it('mount still and start one per frame', () => {
    render(
      <>
        <TeammateFace face={FACE} size={32} state="working" />
        <TeammateFace face={FACE} size={32} state="working" />
        <TeammateFace face={FACE} size={32} />
      </>,
    );

    expect(asleep()).toBe(3);
    nextFrame();
    expect(asleep()).toBe(2);
    nextFrame();
    nextFrame();
    expect(asleep()).toBe(0);
    expect(frames).toEqual([]);
  });

  it('skip a face that left before its turn', () => {
    const first = render(<TeammateFace face={FACE} size={32} />);
    render(<TeammateFace face={FACE} size={32} />);
    first.unmount();

    nextFrame();

    expect(asleep()).toBe(0);
    expect(frames).toEqual([]);
  });
});
