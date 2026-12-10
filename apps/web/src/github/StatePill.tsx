import { Glyph } from '../tickets/ticket-icons.tsx';

export function NewCommitsPill() {
  return (
    <span className="gh-pill fresh">
      <Glyph name="redo" size={12} />
      New commits
    </span>
  );
}
