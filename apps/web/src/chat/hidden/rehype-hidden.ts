import type { Options } from 'react-markdown';
import { hasMarker, markerParts } from './hidden-marker.ts';

export const HIDDEN_TAG = 'spark-hidden';

interface HastText {
  type: 'text';
  value: string;
}

interface HastParent {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

type HastNode = HastText | HastParent;

function isText(node: HastNode): node is HastText {
  return node.type === 'text';
}

function chipped(node: HastText): HastNode[] {
  if (!hasMarker(node.value)) return [node];
  return markerParts(node.value).map((part) =>
    part.kind === null
      ? { type: 'text', value: part.text }
      : {
          type: 'element',
          tagName: HIDDEN_TAG,
          properties: { kind: part.kind },
          children: [{ type: 'text', value: part.text }],
        },
  );
}

function markHidden(node: HastParent): void {
  if (!node.children || node.tagName === 'pre' || node.tagName === HIDDEN_TAG) return;
  node.children = node.children.flatMap((child) => {
    if (isText(child)) return chipped(child);
    markHidden(child);
    return [child];
  });
}

function rehypeHidden() {
  return markHidden;
}

export const hiddenPlugin: NonNullable<Options['rehypePlugins']>[number] = rehypeHidden;
