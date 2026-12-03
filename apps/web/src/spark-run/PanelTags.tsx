import type { SparkRunTag, Tag } from '@spark-outpost/contracts';
import { TagChip, TagInput } from './TagParts.tsx';
import { addUserTag, removeUserTag, userTagsOf } from './spark-run-model.ts';
import { useChatTags, useSparkRunMutations } from './use-spark-run.ts';

interface PanelTagsProps {
  conversationId: string;
  snapshot: readonly SparkRunTag[];
  readOnly?: boolean;
}

export function PanelTags({ conversationId, snapshot, readOnly = false }: PanelTagsProps) {
  const saved = useChatTags(conversationId);
  const { tags: save } = useSparkRunMutations(conversationId);
  const userTags: Tag[] = saved.data?.tags ?? userTagsOf(snapshot);
  const derived = snapshot.filter((tag) => tag.derived);
  const add = (text: string): string | null => {
    const result = addUserTag(userTags, text);
    if (!result.ok) return result.message;
    save.mutate(result.tags);
    return null;
  };
  return (
    <section aria-labelledby="sr-tags-title">
      <h4 id="sr-tags-title" className="sr-sub">
        Tags
      </h4>
      <div className="sr-tags wrap">
        {userTags.map((tag) => (
          <TagChip
            key={`${tag.key}:${tag.value}`}
            tag={tag}
            disabled={save.isPending}
            {...(readOnly ? {} : { onRemove: () => save.mutate(removeUserTag(userTags, tag)) })}
          />
        ))}
        {derived.map((tag) => (
          <TagChip key={`${tag.key}:${tag.value}`} tag={tag} />
        ))}
        {userTags.length === 0 && derived.length === 0 && (
          <span className="sr-quiet">No tags.</span>
        )}
      </div>
      {!readOnly && (
        <TagInput label="Add a tag" action="Add tag" disabled={save.isPending} onSubmit={add} />
      )}
      {save.isError && (
        <p className="sr-error" role="alert">
          {save.error.message}
        </p>
      )}
      {!readOnly && <p className="sr-quiet">Spark's own tags can't be removed.</p>}
    </section>
  );
}
