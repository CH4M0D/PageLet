/**
 * Commands on whole top-level blocks, used by the block bar and keyboard:
 *  - move the block around the cursor up or down (Alt+Shift+↑/↓); the
 *    keyboard way to reorder blocks, next to ProseMirror's own dragging
 *  - delete it
 *  - start the "/" menu in a fresh line (the "+ Add block" button)
 */
import { Extension, type CommandProps } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    moveBlock: {
      moveBlock: (direction: 'up' | 'down') => ReturnType;
      /** Deletes the top-level block around the cursor. */
      deleteBlock: () => ReturnType;
      /** Starts a "/" menu: in the current empty paragraph, or in a new one below the current block. */
      startBlockMenu: () => ReturnType;
    };
  }
}

function moveBlock(direction: 'up' | 'down') {
  return ({ state, dispatch }: CommandProps): boolean => {
    const { doc, selection } = state;
    // Index of the top-level block that holds the cursor.
    const index = doc.resolve(selection.from).index(0);
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= doc.childCount) return false;
    if (!dispatch) return true;

    let start = 0;
    for (let i = 0; i < Math.min(index, target); i++) start += doc.child(i).nodeSize;
    const first = doc.child(Math.min(index, target));
    const second = doc.child(Math.max(index, target));
    const other = doc.child(target);

    const tr = state.tr.replaceWith(start, start + first.nodeSize + second.nodeSize, [
      second,
      first,
    ]);
    // Keep the cursor where it was inside the moved block.
    const shift = direction === 'up' ? -other.nodeSize : other.nodeSize;
    const from = Math.min(selection.from + shift, tr.doc.content.size);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.max(0, from))));
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** Start and end positions of the top-level block around the cursor. */
function currentBlock(props: CommandProps): { from: number; to: number; empty: boolean } {
  const { doc, selection } = props.state;
  const index = doc.resolve(selection.from).index(0);
  let from = 0;
  for (let i = 0; i < index; i++) from += doc.child(i).nodeSize;
  const node = doc.child(index);
  return {
    from,
    to: from + node.nodeSize,
    empty: node.type.name === 'paragraph' && node.content.size === 0,
  };
}

export const blockCommands = Extension.create({
  name: 'moveBlock',
  addCommands() {
    return {
      moveBlock: (direction) => moveBlock(direction),
      deleteBlock: () => (props) => {
        const { from, to } = currentBlock(props);
        return props.commands.deleteRange({ from, to });
      },
      startBlockMenu: () => (props) => {
        const block = currentBlock(props);
        if (block.empty)
          return props
            .chain()
            .setTextSelection(block.from + 1)
            .insertContent('/')
            .run();
        return props
          .chain()
          .insertContentAt(block.to, { type: 'paragraph' })
          .setTextSelection(block.to + 1)
          .insertContent('/')
          .run();
      },
    };
  },
  addKeyboardShortcuts() {
    return {
      'Alt-Shift-ArrowUp': () => this.editor.commands.moveBlock('up'),
      'Alt-Shift-ArrowDown': () => this.editor.commands.moveBlock('down'),
    };
  },
});
