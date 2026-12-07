import { SkelTableRows, SkeletonCard } from './charts/Skeleton.tsx';

const ROWS = ['cache rebuilds', 'context', 'effort', 'loops', 'approval cards'];

export function InsightsSkeleton() {
  return (
    <div className="an-grid">
      {ROWS.map((title) => (
        <SkeletonCard key={title} title={title} wide>
          <SkelTableRows rows={2} />
        </SkeletonCard>
      ))}
    </div>
  );
}
