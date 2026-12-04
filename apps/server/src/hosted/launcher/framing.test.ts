import { describe, expect, it } from 'vitest';
import {
  FRAME,
  FrameDecoder,
  FrameError,
  MAX_FRAME_PAYLOAD,
  encodeFrame,
  encodeJsonFrame,
  frameJson,
} from './framing.ts';

describe('launcher framing', () => {
  it('round-trips several frames sent in one chunk', () => {
    const wire = Buffer.concat([
      encodeJsonFrame(FRAME.start, { command: 'cat' }),
      encodeFrame(FRAME.stdin, 'hello'),
      encodeFrame(FRAME.stdinEnd),
    ]);
    const frames = new FrameDecoder().push(wire);
    expect(frames.map((frame) => frame.type)).toEqual([FRAME.start, FRAME.stdin, FRAME.stdinEnd]);
    expect(frameJson(frames[0]!)).toEqual({ command: 'cat' });
    expect(frames[1]!.payload.toString()).toBe('hello');
    expect(frames[2]!.payload.length).toBe(0);
  });

  it('reassembles frames split at every byte', () => {
    const wire = Buffer.concat([
      encodeFrame(FRAME.stdout, 'abc'),
      encodeJsonFrame(FRAME.exit, { code: 3 }),
    ]);
    const decoder = new FrameDecoder();
    const frames = [...wire].flatMap((byte) => decoder.push(Buffer.from([byte])));
    expect(frames).toHaveLength(2);
    expect(frames[0]!.payload.toString()).toBe('abc');
    expect(frameJson(frames[1]!)).toEqual({ code: 3 });
  });

  it('keeps binary payloads intact', () => {
    const bytes = Buffer.from([0, 255, 10, 13, 0]);
    const [frame] = new FrameDecoder().push(encodeFrame(FRAME.stderr, bytes));
    expect(frame!.payload.equals(bytes)).toBe(true);
  });

  it('refuses an unknown frame type', () => {
    const wire = encodeFrame(FRAME.stdin, 'x');
    wire.writeUInt8(99, 0);
    expect(() => new FrameDecoder().push(wire)).toThrow(FrameError);
  });

  it('refuses a declared length over the limit before the payload arrives', () => {
    const header = Buffer.alloc(5);
    header.writeUInt8(FRAME.stdin, 0);
    header.writeUInt32BE(MAX_FRAME_PAYLOAD + 1, 1);
    expect(() => new FrameDecoder().push(header)).toThrow(FrameError);
  });

  it('refuses to encode an oversized payload', () => {
    expect(() => encodeFrame(FRAME.stdin, Buffer.alloc(MAX_FRAME_PAYLOAD + 1))).toThrow(FrameError);
  });

  it('refuses a JSON frame that is not JSON', () => {
    const [frame] = new FrameDecoder().push(encodeFrame(FRAME.start, '{nope'));
    expect(() => frameJson(frame!)).toThrow(FrameError);
  });
});
