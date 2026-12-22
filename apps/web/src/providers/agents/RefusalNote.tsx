import { agentRefusalWords, type AgentRefusal } from '@spark-outpost/contracts';
import { refusalLinkWords } from './install-words.ts';

interface RefusalNoteProps {
  refusal: AgentRefusal;
  maker: string;
  onLookAgain?: (() => void) | undefined;
}

export function RefusalNote({ refusal, maker, onLookAgain }: RefusalNoteProps) {
  const missingProgram = refusal.code === 'needs_npx' || refusal.code === 'needs_uvx';
  return (
    <p className="agent-refusal">
      {agentRefusalWords(refusal.code).detail}
      {refusal.link && (
        <>
          {' '}
          <a href={refusal.link} target="_blank" rel="noreferrer">
            {refusalLinkWords(refusal, maker)}
          </a>
        </>
      )}
      {missingProgram && onLookAgain && (
        <>
          {' '}
          <button type="button" className="btn line xs" onClick={onLookAgain}>
            Look again
          </button>
        </>
      )}
    </p>
  );
}
