import type { FakePull } from './fake-github.ts';

interface FakeAnswer {
  status: number;
  body: unknown;
}

const REVIEW = /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)\/reviews\/(\d+)(\/comments)?$/;
const COMMENT = /^\/repos\/([^/]+)\/([^/]+)\/pulls\/comments\/(\d+)$/;

const NOT_FOUND: FakeAnswer = { status: 404, body: { message: 'Not Found' } };

function inRepo(pulls: readonly FakePull[], owner: string, repo: string) {
  return pulls.filter((pull) => pull.owner === owner && pull.repo === repo);
}

function reviewAnswer(
  pulls: readonly FakePull[],
  method: string,
  match: RegExpExecArray,
  body: Record<string, unknown>,
): FakeAnswer {
  const [, owner, repo, number, reviewId, comments] = match as unknown as string[];
  const pull = inRepo(pulls, owner!, repo!).find((entry) => entry.number === Number(number));
  const review = pull?.reviews?.find((entry) => entry.id === Number(reviewId));
  if (!pull || !review) return NOT_FOUND;
  if (method === 'GET' && comments) {
    const own = (pull.reviewComments ?? []).filter(
      (comment) => comment.pull_request_review_id === review.id,
    );
    return { status: 200, body: own };
  }
  if (method === 'PUT' && !comments) {
    review.body = String(body.body ?? '');
    return { status: 200, body: { id: review.id, html_url: review.html_url } };
  }
  return { status: 405, body: { message: 'Method not allowed' } };
}

function commentAnswer(
  pulls: readonly FakePull[],
  match: RegExpExecArray,
  body: Record<string, unknown>,
): FakeAnswer {
  const [, owner, repo, commentId] = match as unknown as string[];
  const comment = inRepo(pulls, owner!, repo!)
    .flatMap((pull) => pull.reviewComments ?? [])
    .find((entry) => entry.id === Number(commentId));
  if (!comment) return NOT_FOUND;
  if (comment.locked) return { status: 403, body: { message: 'Resource not accessible' } };
  comment.body = String(body.body ?? '');
  return { status: 200, body: { id: comment.id, html_url: comment.html_url } };
}

export function reviewEditAnswer(
  pulls: readonly FakePull[],
  method: string,
  pathname: string,
  body: () => Promise<Record<string, unknown>>,
): Promise<FakeAnswer> | null {
  const review = REVIEW.exec(pathname);
  if (review) return body().then((read) => reviewAnswer(pulls, method, review, read));
  const comment = COMMENT.exec(pathname);
  if (comment && method === 'PATCH')
    return body().then((read) => commentAnswer(pulls, comment, read));
  return null;
}
