import type { TeammateView } from '@spark-outpost/contracts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { CommentIcon } from '../ui/icons.tsx';
import { HomeCard, HomeRow, HomeRows, StatusLabel } from './HomeCards.tsx';
import type { WorkRow } from './working-now-model.ts';

interface WorkingNowProps {
  rows: readonly WorkRow<TeammateView>[];
  onOpenId: (conversationId: string) => void;
  onRuns: (() => void) | null;
}

export function WorkingNow({ rows, onOpenId, onRuns }: WorkingNowProps) {
  if (rows.length === 0) return null;
  return (
    <HomeCard
      id="home-working"
      className="home-working"
      title="Working now"
      count={rows.length}
      action={
        onRuns && (
          <button type="button" className="btn ghost xs" onClick={onRuns}>
            All runs
          </button>
        )
      }
    >
      <HomeRows label="Working now">
        {rows.map((row, index) => (
          <HomeRow
            key={row.key}
            index={index}
            label={
              <span className="hrow-face">
                {row.spark ? (
                  <TeammateFace face={row.spark.face} size={24} state="working" />
                ) : (
                  <CommentIcon />
                )}
              </span>
            }
            title={row.title}
            line={row.line}
            onTitle={{
              name: `Open ${row.title}`,
              open: () => onOpenId(row.conversationId),
            }}
            trailing={<StatusLabel word="Running" tone="run" />}
          />
        ))}
      </HomeRows>
    </HomeCard>
  );
}
