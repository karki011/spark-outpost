import './crew-empty.css';
import { useId, type CSSProperties, type ReactNode } from 'react';
import { TEAMMATE_STARTERS } from '@spark-outpost/contracts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';

interface CrewEmptyProps {
  title: string;
  lede: string;
  children?: ReactNode;
  after?: ReactNode;
}

const FACES = TEAMMATE_STARTERS.map((starter) => starter.face);
const BIG = 1;

export function CrewEmpty({ title, lede, children, after }: CrewEmptyProps) {
  const headingId = useId();
  return (
    <section className="crew-empty" aria-labelledby={headingId}>
      <div className="crew-empty-blobs" aria-hidden="true">
        {FACES.map((face, index) => (
          <span
            key={`${face.shape}-${face.color}`}
            className="crew-empty-blob"
            style={{ '--i': index } as CSSProperties}
          >
            <TeammateFace face={face} size={index === BIG ? 76 : 54} />
          </span>
        ))}
      </div>
      <h2 id={headingId}>{title}</h2>
      <p className="crew-empty-lede">{lede}</p>
      {children && <div className="crew-empty-acts">{children}</div>}
      {after}
    </section>
  );
}
