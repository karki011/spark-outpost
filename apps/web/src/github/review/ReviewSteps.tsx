import type { GithubReview } from '@spark-outpost/contracts';
import { StepResult } from '../../crew-flows/StepResult.tsx';
import { StepState } from '../../crew-flows/StepState.tsx';

type ReviewStep = GithubReview['steps'][number];

const plainDone = (step: ReviewStep) =>
  step.outcome === 'done' && step.notChecked.length === 0 && step.refused.length === 0;

export function ReviewSteps({ review }: { review: GithubReview }) {
  if (review.steps.length < 2 && review.steps.every(plainDone)) return null;
  return (
    <ol className="gh-review-steps" aria-label="Review steps">
      {review.steps.map((step) => (
        <li key={step.stepId}>
          <span className="gh-review-step-name">{step.label}</span>
          <StepState state={step.state} outcome={step.outcome} />
          <StepResult step={step} />
        </li>
      ))}
    </ol>
  );
}
