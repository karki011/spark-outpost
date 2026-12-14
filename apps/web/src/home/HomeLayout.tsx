import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { homeSession } from './home-session.ts';

interface HomeLayoutProps {
  entering: boolean;
  loading: boolean;
  strip: ReactNode;
  side: ReactNode;
  box: ReactNode;
  children: ReactNode;
  foot: ReactNode;
}

export function HomeLayout(props: HomeLayoutProps) {
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = homeSession().scrollTop;
  }, []);
  return (
    <main className="page" aria-labelledby="home-title">
      <div
        ref={scroller}
        className="home"
        onScroll={(event) => {
          homeSession().scrollTop = event.currentTarget.scrollTop;
        }}
      >
        <div className={props.entering ? 'home-wrap home-live enter' : 'home-wrap home-live'}>
          {props.strip}
          <div className="home-cols">
            <div className="home-main">
              {props.box}
              <div className="home-sections" aria-busy={props.loading}>
                {props.children}
              </div>
            </div>
            <aside className="home-side" aria-label="Your assistant">
              {props.side}
            </aside>
          </div>
          {props.foot}
        </div>
      </div>
    </main>
  );
}
