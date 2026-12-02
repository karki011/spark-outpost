import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

export interface LineRange {
  from: number;
  to: number;
}

const pickLines = StateEffect.define<LineRange | null>();
const pickedLine = Decoration.line({ class: 'dd-picked' });

const pickedField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    let next = marks.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(pickLines)) continue;
      const range = effect.value;
      const { doc } = transaction.state;
      if (!range || range.from > doc.lines) {
        next = Decoration.none;
        continue;
      }
      const last = Math.min(range.to, doc.lines);
      const lines = [];
      for (let number = range.from; number <= last; number += 1) {
        lines.push(pickedLine.range(doc.line(number).from));
      }
      next = Decoration.set(lines);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function pickedLines(): Extension {
  return pickedField;
}

export function showPickedLines(view: EditorView, range: LineRange | null): void {
  view.dispatch({ effects: pickLines.of(range) });
}
