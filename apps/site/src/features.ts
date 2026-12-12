import './site.ts';
import './styles/story.css';
import './styles/demos.css';
import './styles/demos-mac.css';
import './styles/demos-more.css';
import './styles/demos-flow.css';
import { mountBranchGraph } from './features/branch-graph.ts';
import { mountConnectors } from './features/connectors.ts';
import { mountDelegation } from './features/delegation.ts';
import { mountMacControl } from './features/mac-control.ts';
import { mountMeetingDrop } from './features/meeting-drop.ts';
import { mountModes } from './features/modes.ts';
import { mountPhone } from './features/phone.ts';
import { mountPrFollowUp } from './features/pr-follow-up.ts';
import { mountPrivacy } from './features/privacy.ts';
import { mountThreads } from './features/threads.ts';
import { mountWaterfall } from './features/waterfall.ts';
import { mountStory } from './story.ts';
import { reducedMotion } from './motion.ts';

const DEMOS: Record<string, (host: HTMLElement, still: boolean) => void> = {
  modes: mountModes,
  delegation: mountDelegation,
  threads: mountThreads,
  branch: mountBranchGraph,
  'pr-follow-up': mountPrFollowUp,
  waterfall: mountWaterfall,
  mac: mountMacControl,
  meeting: mountMeetingDrop,
  connectors: mountConnectors,
  phone: mountPhone,
  privacy: mountPrivacy,
};

function mountDemos(): void {
  const still = reducedMotion();
  for (const host of document.querySelectorAll<HTMLElement>('[data-demo]')) {
    DEMOS[host.dataset.demo ?? '']?.(host, still);
  }
}

mountStory();
mountDemos();
