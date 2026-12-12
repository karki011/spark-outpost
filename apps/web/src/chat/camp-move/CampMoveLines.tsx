import './camp-move.css';
import { campMoveLine, type CampMove } from '@spark-outpost/contracts';
import { MoveIcon } from '../../ui/icons.tsx';

interface CampMoveLinesProps {
  moves: readonly CampMove[] | undefined;
  runIds: readonly string[];
}

export function CampMoveLines({ moves, runIds }: CampMoveLinesProps) {
  const shown = moves?.filter((move) => runIds.includes(move.runId)) ?? [];
  return shown.map((move) => (
    <p key={move.id} className="camp-move-line" role="note">
      <MoveIcon />
      <span>{campMoveLine(move)}</span>
    </p>
  ));
}
