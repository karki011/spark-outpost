import { isAccessSignInUrl, type RemoteSparkPhase } from '@spark-outpost/contracts';

export interface PhaseFacts {
  signedIn: boolean;
  signingIn: boolean;
  pairAnswered: boolean;
}

export function remoteSparkPhase(facts: PhaseFacts): RemoteSparkPhase | null {
  if (facts.signedIn) return null;
  if (facts.signingIn) return 'signing-in';
  return facts.pairAnswered ? 'confirming' : null;
}

export interface PhaseTracker {
  signingIn(): boolean;
  shows(url: string): void;
  pairAnswered(): void;
  signInChanged(): void;
  end(): void;
}

export function trackPhase(
  hostname: string,
  signedIn: () => boolean,
  send: (phase: RemoteSparkPhase | null) => void,
): PhaseTracker {
  let signingIn = false;
  let pairAnswered = false;
  let sent: RemoteSparkPhase | null = null;
  let ended = false;
  const tell = (phase: RemoteSparkPhase | null) => {
    if (phase === sent) return;
    sent = phase;
    send(phase);
  };
  const report = () => {
    if (!ended) tell(remoteSparkPhase({ signedIn: signedIn(), signingIn, pairAnswered }));
  };
  return {
    signingIn: () => signingIn,
    shows(url) {
      signingIn = isAccessSignInUrl(url, hostname);
      if (signingIn) pairAnswered = false;
      report();
    },
    pairAnswered() {
      pairAnswered = true;
      report();
    },
    signInChanged() {
      pairAnswered = false;
      report();
    },
    end() {
      if (ended) return;
      ended = true;
      tell(null);
    },
  };
}
