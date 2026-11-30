import type { ReactNode } from 'react';

export function ComposerNotices({ live, more }: { live: ReactNode; more: readonly ReactNode[] }) {
  return (
    <>
      <p className="composer-notice" role="status">
        {live}
      </p>
      {more.map((text, index) =>
        text ? (
          <p key={index} className="composer-notice" role="status">
            {text}
          </p>
        ) : null,
      )}
    </>
  );
}
