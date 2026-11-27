/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// @vitest-environment node
import {
  buildEditorFromExtensions,
  type LexicalEditorWithDispose,
} from '@lexical/extension';
import {
  $createTableNodeWithDimensions,
  $createTableSelectionFrom,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  $isTableSelection,
  TableCellNode,
  TableNode,
  TableRowNode,
} from '@lexical/table';
import {
  type BindingV2,
  createBindingV2__EXPERIMENTAL,
  createUndoManager,
  type Provider,
  type ProviderAwareness,
  syncLexicalUpdateToYjsV2__EXPERIMENTAL,
  syncYjsChangesToLexicalV2__EXPERIMENTAL,
} from '@lexical/yjs';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $setSelection,
  defineExtension,
} from 'lexical';
import {$assertNodeType} from 'lexical/src/__tests__/utils';
import {afterEach, describe, expect, test} from 'vitest';
import {applyUpdate, Doc, UndoManager} from 'yjs';

describe('collab-v2 table selection over removed cells', () => {
  const editors: LexicalEditorWithDispose[] = [];
  afterEach(() => {
    for (const editor of editors) {
      editor.dispose();
    }
    editors.length = 0;
  });

  const provider = {
    awareness: {
      getLocalState: () => null,
      getStates: () => new Map(),
      off: () => {},
      on: () => {},
      setLocalState: () => {},
      setLocalStateField: () => {},
    } as ProviderAwareness,
  } as unknown as Provider;

  function createPeer(name: string): {
    binding: BindingV2;
    editor: LexicalEditorWithDispose;
  } {
    const editor = buildEditorFromExtensions(
      defineExtension({
        $initialEditorState: null,
        name,
        nodes: [TableNode, TableRowNode, TableCellNode],
      }),
    );
    editors.push(editor);
    const doc = new Doc();
    const binding = createBindingV2__EXPERIMENTAL(
      editor,
      name,
      doc,
      new Map([[name, doc]]),
    );
    binding.root.observeDeep((events, transaction) => {
      if (transaction.origin !== binding) {
        syncYjsChangesToLexicalV2__EXPERIMENTAL(
          binding,
          provider,
          events as Parameters<
            typeof syncYjsChangesToLexicalV2__EXPERIMENTAL
          >[2],
          transaction,
          transaction.origin instanceof UndoManager,
        );
      }
    });
    editor.registerUpdateListener(
      ({
        dirtyElements,
        dirtyLeaves,
        editorState,
        normalizedNodes,
        prevEditorState,
        tags,
      }) => {
        syncLexicalUpdateToYjsV2__EXPERIMENTAL(
          binding,
          provider,
          prevEditorState,
          editorState,
          dirtyElements,
          dirtyLeaves,
          normalizedNodes,
          tags,
        );
      },
    );
    return {binding, editor};
  }

  function $selectTable(): void {
    const table = $assertNodeType($getRoot().getLastChild(), $isTableNode);
    const cells = table
      .getChildren()
      .filter($isTableRowNode)
      .flatMap(row => row.getChildren().filter($isTableCellNode));
    $setSelection(
      $createTableSelectionFrom(table, cells[0], cells[cells.length - 1]),
    );
  }

  test('an undo that removes the selected table clears the selection', () => {
    const {binding, editor} = createPeer('a');
    const undoManager = createUndoManager(binding, binding.root);
    editor.update(
      () => {
        $getRoot()
          .clear()
          .append($createParagraphNode().append($createTextNode('before')));
      },
      {discrete: true},
    );
    undoManager.stopCapturing();
    editor.update(
      () => {
        $getRoot().append($createTableNodeWithDimensions(2, 2, false));
        $selectTable();
      },
      {discrete: true},
    );

    undoManager.undo();

    expect(editor.read(() => $getRoot().getTextContent())).toBe('before');
    expect(editor.read(() => $isTableSelection($getSelection()))).toBe(false);
  });

  test("a peer's removal of the selected table clears the selection", () => {
    const a = createPeer('a');
    const b = createPeer('b');
    a.binding.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'b') {
        applyUpdate(b.binding.doc, update, 'a');
      }
    });
    b.binding.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'a') {
        applyUpdate(a.binding.doc, update, 'b');
      }
    });
    a.editor.update(
      () => {
        $getRoot()
          .clear()
          .append(
            $createParagraphNode().append($createTextNode('before')),
            $createTableNodeWithDimensions(2, 2, false),
          );
      },
      {discrete: true},
    );
    b.editor.update($selectTable, {discrete: true});

    a.editor.update(() => $getRoot().getLastChildOrThrow().remove(), {
      discrete: true,
    });

    expect(b.editor.read(() => $getRoot().getTextContent())).toBe('before');
    expect(b.editor.read(() => $isTableSelection($getSelection()))).toBe(false);
  });
});
