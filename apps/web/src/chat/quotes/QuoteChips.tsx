import './quotes.css';
import { useState } from 'react';
import { CommentIcon, QuoteIcon, XIcon } from '../../ui/icons.tsx';
import { quotePreview } from './quote-text.ts';
import type { Quote } from './use-quotes.ts';

interface QuoteChipsProps {
  items: readonly Quote[];
  onRemove: (id: string) => void;
}

const REMOVE_LABEL_LENGTH = 40;

export function QuoteChips({ items, onRemove }: QuoteChipsProps) {
  const [expanded, setExpanded] = useState<string | null>(null);
  if (items.length === 0) return null;
  return (
    <div className="quote-chips" role="group" aria-label="Quotes">
      {items.map((quote) => {
        const open = expanded === quote.id;
        const closedText = quote.where ?? quotePreview(quote.text);
        return (
          <div key={quote.id} className={open ? 'chip quote-chip open' : 'chip quote-chip'}>
            <button
              type="button"
              className="qc-body"
              aria-expanded={open}
              onClick={() => setExpanded(open ? null : quote.id)}
            >
              {quote.where ? <CommentIcon /> : <QuoteIcon />}
              <span className="qc-main">
                {open && quote.where && <small className="qc-where">{quote.where}</small>}
                <span className={quote.where ? 'qc-text code' : 'qc-text'}>
                  {open ? quote.text : closedText}
                </span>
                {quote.note && <small className="qc-note">{quote.note}</small>}
              </span>
            </button>
            <button
              type="button"
              className="chip-x"
              aria-label={
                quote.where
                  ? `Remove comment on ${quote.where}`
                  : `Remove quote: ${quotePreview(quote.text, REMOVE_LABEL_LENGTH)}`
              }
              onClick={() => onRemove(quote.id)}
            >
              <XIcon />
            </button>
          </div>
        );
      })}
    </div>
  );
}
