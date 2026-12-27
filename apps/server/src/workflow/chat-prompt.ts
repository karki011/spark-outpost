import type { InvolvementLevel } from '@spark-outpost/contracts';
import { aboutMeForSettings } from '../about-me/lines.ts';
import { ASSIGNED_WORK_LINE, delegationPolicy } from '../agents/delegation-policy.ts';
import type { SpawnModel } from '../delegation-tiers/slots.ts';
import * as text from './chat-prompt-text.ts';

export interface ChatPromptProject {
  folder: string;
  branch: string | null;
  repo: string | null;
  place: 'worktree' | 'checkout';
  linkedRepos: readonly string[];
  hasRemote: boolean;
  gitRepo?: boolean;
}

export interface ChatPromptFacts {
  project: ChatPromptProject | null;
  chatDelegation?: boolean;
  threadsTool?: boolean;
  threadProviders?: readonly string[];
  movesToCamp?: boolean;
  level: InvolvementLevel;
  asksWithTool?: boolean;
  builderChat?: { spark: { id: string; name: string } | null };
  customInstructions: string | null;
  aboutMe?: readonly string[];
  delegationModels?: readonly SpawnModel[];
}

function placeNote(project: ChatPromptProject): string {
  const kind = project.place === 'worktree' ? 'a worktree' : "the user's checkout";
  const repo = project.repo === null ? '' : text.oneLine(project.repo);
  return repo ? `${kind} of ${repo}` : kind;
}

function whereLines(project: ChatPromptProject): string[] {
  const folder = `Folder: ${text.oneLine(project.folder)}`;
  const branch = project.branch === null ? '' : text.oneLine(project.branch);
  const lines = [branch ? `${folder} · Branch: ${branch} (${placeNote(project)})` : folder];
  const linked = project.linkedRepos.map(text.oneLine).filter(Boolean);
  if (linked.length > 0) lines.push(`Linked repos: ${linked.join(', ')}`);
  return lines;
}

function splitSection(facts: ChatPromptFacts): string {
  const providers = facts.threadProviders ?? [];
  return [
    text.SPLIT_HEADING,
    delegationPolicy(facts.delegationModels, facts.chatDelegation),
    ...(facts.chatDelegation !== false && facts.threadsTool ? [text.SPLIT_THREADS_TOOL] : []),
    ...(facts.chatDelegation !== false && facts.threadsTool && providers.length > 1
      ? [
          `- Connected thread providers: ${providers.join(', ')}. Honor the user's provider choices. For independent Spark threads supply tier and purpose (check, implementation, review or design). Unless the user specifies a provider or model or a unique capability is required, omit agent and model so Spark can route by available tiers, reported limits and past results. For explicit choices set agent and model as requested. Use the returned assignments in your summary. Connected providers follow the same thread-start rules as the lead. Report the actual tool outcome. Only say approval is pending for waiting_for_user.`,
        ]
      : []),
    ...(facts.chatDelegation !== false && facts.movesToCamp ? [text.SPLIT_NO_CAMP] : []),
    facts.asksWithTool ? text.SPLIT_ASK_WITH_TOOL : text.SPLIT_UNCLEAR,
  ].join('\n');
}

function ownBranchOf(project: ChatPromptProject): boolean {
  return project.place === 'worktree' && project.branch !== null;
}

function canPushTo(project: ChatPromptProject): boolean {
  return ownBranchOf(project) && project.hasRemote && project.gitRepo !== false;
}

function publishingLine(facts: ChatPromptFacts): string | null {
  const { project } = facts;
  if (!project) return null;
  const ownBranch = ownBranchOf(project);
  if (facts.level === 'hands-off') return text.PUBLISH_NOT_ASKED;
  if (project.gitRepo === false) return text.PUBLISH_NOT_GIT;
  if (project.place === 'checkout') return text.PUBLISH_CHECKOUT;
  if (!ownBranch) return null;
  return project.hasRemote ? text.PUBLISH_FULL_AUTO : text.PUBLISH_NO_REMOTE;
}

export function chatPrompt(facts: ChatPromptFacts): string {
  return chatPromptParts(facts).text;
}

export function chatPromptParts(facts: ChatPromptFacts) {
  const where = facts.project ? whereLines(facts.project) : [];
  const sections = [
    [text.INTRO, ...where].join('\n'),
    ...(facts.builderChat ? [text.builderNote(facts.builderChat.spark)] : []),
    splitSection(facts),
    text.ENGINEERING,
    text.REPORTING,
  ];
  const publishing = publishingLine(facts);
  if (publishing) sections.push(`${text.PUBLISHING_HEADING}\n- ${publishing}`);
  const custom = facts.customInstructions?.trim() ? facts.customInstructions : '';
  if (custom !== '') sections.push(`${text.SETTINGS_HEADING}\n${custom}`);
  const aboutMe = aboutMeForSettings(custom, facts.aboutMe).text;
  if (aboutMe !== '') sections.push(aboutMe);
  return { text: sections.join('\n\n'), aboutMe };
}

export interface ChatTurnFacts {
  project: ChatPromptProject | null;
  followUpRound: boolean;
  taskTurn: boolean;
  roundRunning?: text.RunningRound | null;
  workflowRunning?: text.RunningWorkflow | null;
  openThreads?: readonly string[];
  signIns?: readonly text.SavedSignIn[];
  checkRecipes?: readonly text.CampRecipe[];
}

export function chatTurnNote(facts: ChatTurnFacts): string | null {
  const lines: string[] = [];
  if (facts.taskTurn) {
    lines.push(text.TURN_NOTE_ASSIGNED, ASSIGNED_WORK_LINE, text.TURN_NOTE_NO_THREADS);
  }
  if (facts.followUpRound && facts.project && canPushTo(facts.project)) {
    lines.push(text.TURN_NOTE_PUBLISHING, `- ${text.PUBLISH_FOLLOW_UP}`);
  }
  if (facts.roundRunning) lines.push(text.roundRunningNote(facts.roundRunning));
  if (facts.workflowRunning) lines.push(text.workflowRunningNote(facts.workflowRunning));
  if (facts.openThreads && facts.openThreads.length > 0) {
    lines.push(
      text.TURN_NOTE_OPEN_THREADS,
      ...facts.openThreads.map((line) => `- ${text.oneLine(line)}`),
    );
  }
  if (facts.signIns && facts.signIns.length > 0) lines.push(text.signInNote(facts.signIns));
  if (facts.checkRecipes && facts.checkRecipes.length > 0) {
    lines.push(...text.checkRecipeLines(facts.checkRecipes));
  }
  return lines.length === 0 ? null : [text.TURN_NOTE_INTRO, ...lines].join('\n');
}
