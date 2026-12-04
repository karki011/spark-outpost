import { readlinkSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

export interface CheckoutLayout {
  trees: string;
  gitDirs: string;
  stages: string;
  empty: string;
}

export interface HostedCheckout {
  id: string;
  tree: string;
  gitDir: string;
}

export const TREE_FOLDER = 'w';
const ID = /^[A-Za-z0-9_-]{1,64}$/;

let current: CheckoutLayout | null = null;

export class HostedCheckoutError extends Error {}

export function checkoutLayoutUnder(workRoot: string): CheckoutLayout {
  return {
    trees: join(workRoot, 'trees'),
    gitDirs: join(workRoot, 'git'),
    stages: join(workRoot, 'stage'),
    empty: join(workRoot, 'git', 'empty'),
  };
}

export function useHostedCheckouts(layout: CheckoutLayout | null): void {
  current = layout;
}

export function hostedCheckouts(): CheckoutLayout | null {
  return current;
}

export function treeOf(layout: CheckoutLayout, id: string): string {
  if (!ID.test(id)) throw new HostedCheckoutError('That checkout id is malformed.');
  return join(layout.trees, id, TREE_FOLDER);
}

export function gitDirLinkOf(layout: CheckoutLayout, id: string): string {
  if (!ID.test(id)) throw new HostedCheckoutError('That checkout id is malformed.');
  return join(layout.gitDirs, id);
}

export function checkoutIdAt(root: string, layout: CheckoutLayout | null = current): string | null {
  if (!layout) return null;
  const parts = relative(layout.trees, resolve(root)).split(sep);
  const [id, folder] = parts;
  if (parts.length !== 2 || folder !== TREE_FOLDER || !id || !ID.test(id)) return null;
  return id;
}

function idUnder(layout: CheckoutLayout, root: string): string | null {
  const inside = relative(layout.trees, resolve(root));
  if (inside === '') throw new HostedCheckoutError('Spark runs no git in the checkouts folder.');
  if (inside.startsWith('..') || isAbsolute(inside)) return null;
  const parts = inside.split(sep);
  const id = parts[0]!;
  if (!ID.test(id) || parts.length !== 2 || parts[1] !== TREE_FOLDER) {
    throw new HostedCheckoutError('Spark runs git only for a run’s own checkout.');
  }
  return id;
}

export function hostedCheckoutAt(
  root: string,
  layout: CheckoutLayout | null = current,
): HostedCheckout | null {
  if (!layout) return null;
  const id = idUnder(layout, root);
  if (!id) return null;
  let gitDir: string;
  try {
    gitDir = readlinkSync(gitDirLinkOf(layout, id));
  } catch {
    throw new HostedCheckoutError('This checkout has no git folder Spark can trust.');
  }
  if (!isAbsolute(gitDir)) {
    throw new HostedCheckoutError('This checkout’s git folder is malformed.');
  }
  return { id, tree: treeOf(layout, id), gitDir };
}
