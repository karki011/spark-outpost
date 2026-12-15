import { providerName, type TeammateView } from '@spark-outpost/contracts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { sparkCardId } from './spark-places.ts';

interface SparkCardProps {
  spark: TeammateView;
  workflows: number | undefined;
  onOpen: () => void;
}

export function SparkCard({ spark, workflows, onOpen }: SparkCardProps) {
  const agent = spark.provider ? providerName(spark.provider) : 'Default agent';
  const count =
    workflows === undefined ? '' : workflows === 1 ? '1 workflow' : `${workflows} workflows`;
  const description =
    spark.instructions.slice(0, 180).trim() ||
    (spark.instructionsPath ? 'Instructions from file' : '');
  return (
    <li className="spk-crew">
      <button
        id={sparkCardId(spark.id)}
        type="button"
        className="spk-crew-open"
        aria-label={`Open ${spark.name}. ${spark.role || 'Spark'}. ${agent}. ${count}`}
        onClick={onOpen}
      >
        <span className="spk-crew-who">
          <TeammateFace face={spark.face} size={42} />
          <span className="spk-crew-name">
            <b>{spark.name}</b>
            <small>{spark.role || 'Spark'}</small>
          </span>
        </span>
        {description && <span className="spk-crew-description">{description}</span>}
        <span className="spk-crew-meta">
          <span>{agent}</span>
          <span>{count}</span>
        </span>
      </button>
    </li>
  );
}
