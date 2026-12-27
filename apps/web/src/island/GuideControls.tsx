import { useState } from 'react';
import { BackIcon, ForwardIcon, PenIcon, StrokeIcon } from '../ui/icons.tsx';
import type { SpeechSeeds } from '../voice/speech-seed.tsx';
import type { ScreenAction, ScreenResult } from '@spark-outpost/contracts';
import { GuidePencil } from './GuidePencil.tsx';
import './guide-controls.css';

const tools = [
  {
    id: 'circle',
    name: 'Circle',
    icon: <StrokeIcon path="M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0" />,
  },
  { id: 'arrow', name: 'Arrow', icon: <StrokeIcon path="M5 19 19 5M7 5h12v12" /> },
  {
    id: 'spotlight',
    name: 'Spotlight',
    icon: (
      <StrokeIcon path="M3 9V5Q3 3 5 3h4m6 0h4q2 0 2 2v4m0 6v4q0 2-2 2h-4m-6 0H5q-2 0-2-2v-4m13-3a4 4 0 1 1-8 0 4 4 0 1 1 8 0" />
    ),
  },
  { id: 'pencil', name: 'Pencil', icon: <PenIcon /> },
] as const;
type Style = NonNullable<ScreenAction['style']>;
type Guide = NonNullable<SpeechSeeds['guide']>;
interface Props {
  guide: Guide;
  name?: string | undefined;
  error?: string | undefined;
  busy: boolean;
  result: ScreenResult;
  confirming: boolean;
  confirm: (value: boolean) => void;
  press: () => void;
  show: (style: Style, strokes?: number[][][]) => void;
}

export function GuideControls({
  guide,
  name,
  error,
  busy,
  result,
  confirming,
  confirm,
  press,
  show,
}: Props) {
  const { step, total, label } = guide;
  const [style, setStyle] = useState(guide.style);
  const [editing, setEditing] = useState(false);
  const [strokes, setStrokes] = useState(guide.strokes ?? []);
  const done = step === total;
  const canPoint = !!name && !busy && !result.pressed;
  const active = canPoint && result.pointed && !error;
  function apply(next: Style, lines?: number[][][]) {
    setStyle(next);
    setEditing(false);
    show(next, lines);
  }
  const status =
    error ??
    (result.pressed
      ? 'Press sent. Check the result in ' + name + '.'
      : busy || !name
        ? 'Finding the control…'
        : confirming
          ? 'Confirm the press below.'
          : 'Highlighted in ' + name + '.');
  return (
    <section className="isl-screen isl-guide" aria-label="Guide me">
      <div className="isl-guide-row">
        <span className="isl-guide-step">
          Step {step} of {total}
        </span>
        <strong>{guide.caption || label}</strong>
        <span role="status" className="isl-guide-hint">
          {status}
        </span>
        <button type="button" className="isl-btn link" onClick={guide.finish}>
          Stop
        </button>
      </div>
      {confirming && active && result.target ? (
        <div className="isl-guide-row">
          <button type="button" className="isl-btn primary" onClick={press}>
            Press “{result.target}” in {name}
          </button>
          <button type="button" className="isl-btn link" onClick={() => confirm(false)}>
            Cancel
          </button>
        </div>
      ) : editing && canPoint ? (
        <GuidePencil
          initial={strokes}
          cancel={() => setEditing(false)}
          draw={(lines) => {
            setStrokes(lines);
            apply('pencil', lines);
          }}
        />
      ) : (
        <div className="isl-guide-row">
          {!result.pressed && (
            <div className="isl-guide-tools" role="group" aria-label="Drawing tools">
              {tools.map((tool) => (
                <button
                  type="button"
                  className="isl-btn link"
                  key={tool.id}
                  aria-pressed={!!active && style === tool.id}
                  disabled={!canPoint}
                  onClick={() => (tool.id === 'pencil' ? setEditing(true) : apply(tool.id))}
                >
                  {tool.icon}
                  {tool.name}
                </button>
              ))}
            </div>
          )}
          <div className="isl-guide-nav">
            {active && (
              <button
                type="button"
                className="isl-btn link"
                onClick={() => (result.target ? confirm(true) : guide.takeOver())}
              >
                Do it for me
              </button>
            )}
            {step > 1 && (
              <button type="button" className="isl-btn" onClick={guide.back}>
                <BackIcon />
                Back
              </button>
            )}
            <button
              type="button"
              className="isl-btn primary"
              onClick={done ? guide.finish : guide.next}
            >
              {done ? 'Done' : 'Next'}
              {!done && <ForwardIcon />}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
