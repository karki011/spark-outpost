import './teammates.css';
import './teammate-chips.css';
import './face-marks.css';
import { Blobatar } from 'blobatar/react';
import type { TeammateFace as Face, TeammateState } from '@spark-outpost/contracts';
import { useReducedMotion } from '../ui/motion.ts';
import { LOOK_EXPRESSIONS } from './face-looks.ts';
import { faceRender, foundBadge, lookMoves, sparkLook } from './face-style.ts';
import { useFaceAwake } from './face-wake.ts';

const SMALL_FACE = 48;

interface TeammateFaceProps {
  face: Face;
  size: number;
  state?: TeammateState;
  found?: number;
  listening?: boolean;
  marks?: boolean;
  awake?: boolean;
}

export function TeammateFace({
  face,
  size,
  state = 'idle',
  found = 0,
  listening = false,
  marks = false,
  awake = false,
}: TeammateFaceProps) {
  const reduced = useReducedMotion();
  const woken = useFaceAwake();
  const render = faceRender(face);
  const look = sparkLook(state, { found: found > 0, listening });
  const blob = {
    name: render.seed,
    hue: render.hue,
    tone: render.tone,
    traits: render.traits,
    size,
    expression: LOOK_EXPRESSIONS[look],
    className: 'tm-face-blob',
  };
  return (
    <span
      className={woken ? 'tm-face' : 'tm-face asleep'}
      data-look={look}
      data-shape={face.shape}
      data-small={size < SMALL_FACE || undefined}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {reduced ? (
        <Blobatar {...blob} alt="" />
      ) : (
        <Blobatar {...blob} animate={awake || lookMoves(look) ? 'always' : 'hover'} />
      )}
      {marks && look === 'working' && <span className="tm-face-ring" />}
      {marks && look === 'found' && (
        <span className="tm-face-badge" data-mark="found">
          {foundBadge(found)}
        </span>
      )}
      {marks && look === 'needs_you' && (
        <span className="tm-face-badge" data-mark="needs">
          ?
        </span>
      )}
    </span>
  );
}
