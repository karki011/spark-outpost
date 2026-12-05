import { memo } from 'react';
import ReactMarkdown, { type Components, type Options } from 'react-markdown';
import { components, remarkPlugins } from './Markdown.tsx';
import './markdown.css';

const INLINE_ELEMENTS = ['code', 'strong', 'em', 'a'];

const inlineComponents: Components = components.a ? { a: components.a } : {};

interface HastNode {
  tagName?: string;
  children?: HastNode[];
}

function dropBlockCode(node: HastNode, insidePre = false): void {
  if (insidePre && node.tagName === 'code') node.tagName = 'pre';
  for (const child of node.children ?? []) dropBlockCode(child, node.tagName === 'pre');
}

const rehypePlugins: NonNullable<Options['rehypePlugins']> = [
  () => (tree) => dropBlockCode(tree as HastNode),
];

export const InlineMarkdown = memo(function InlineMarkdown({ text }: { text: string }) {
  return (
    <span className="md-inline">
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        allowedElements={INLINE_ELEMENTS}
        unwrapDisallowed
        components={inlineComponents}
      >
        {text}
      </ReactMarkdown>
    </span>
  );
});
