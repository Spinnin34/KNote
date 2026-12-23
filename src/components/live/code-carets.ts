import { StateEffect, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import type { LiveVisitor } from '@/composables/useLiveCollaboration';

export const setLiveCarets = StateEffect.define<readonly LiveVisitor[]>();

class CaretWidget extends WidgetType {
  constructor(readonly name: string, readonly color: string) { super(); }
  eq(other: CaretWidget): boolean { return other.name === this.name && other.color === this.color; }
  toDOM(): HTMLElement {
    const caret = document.createElement('span');
    caret.className = 'knote-code-caret';
    caret.style.setProperty('--knote-person', this.color);
    caret.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = this.name;
    caret.append(label);
    return caret;
  }
  ignoreEvent(): boolean { return true; }
}

export const liveCarets = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    let next = decorations.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setLiveCarets)) continue;
      const length = transaction.newDoc.length;
      const ranges: Range<Decoration>[] = [];
      for (const { person, color, cursor } of effect.value) {
        if (cursor?.at === undefined) continue;
        const at = Math.min(cursor.at, length);
        const from = Math.min(cursor.from ?? at, length);
        if (from !== at) ranges.push(Decoration.mark({ class: 'knote-code-selection', attributes: { style: `--knote-person: ${color}` } }).range(Math.min(at, from), Math.max(at, from)));
        ranges.push(Decoration.widget({ widget: new CaretWidget(person.username || person.name, color), side: 1 }).range(at));
      }
      next = Decoration.set(ranges, true);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});
