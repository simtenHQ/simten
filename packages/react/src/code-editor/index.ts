/**
 * @simten/react/code-editor: Monaco with Simten's autocomplete and error
 * markers. It knows nothing about simulations; wire it to one with
 * `useSimulation({ source })` and `diagnostics` from `state.compileError`.
 *
 *   - `CodeEditor`: an editor, pre-wired. Reach for this first.
 *   - `AddNodeButton`: "+ Add node", a menu of circuits that adds a node to the
 *     circuit in a `CodeEditor`, via `insertNode`.
 *   - `removeNode`: take a node out, with its wires.
 *   - `insertWire` / `removeWire`: add or take out a `.to(…)` wire in a
 *     circuit's `connect`, as text edits.
 *   - `registerSimtenThemes`, `SIMTEN_DARK` and `SIMTEN_LIGHT`: Simten's Monaco themes.
 *   - `setupSimtenIntellisense` + `useTypeAcquisition`: the same setup without
 *     the editor, for when you already own a Monaco instance (a collaborative
 *     editor with a Yjs binding, a custom editor shell).
 *
 * `@monaco-editor/react` and `monaco-editor` are *optional* peers, so importing
 * this entry is the only thing that requires them; `@simten/react` itself
 * stays Monaco-free on disk and in the bundle. Install with:
 *
 *   pnpm add @simten/react @monaco-editor/react
 *
 * (`monaco-editor` follows automatically as a peer of `@monaco-editor/react`.)
 */

export {
  AddNodeButton,
  type AddNodeButtonProps,
  type NodeAdded,
  useAddNode,
} from './AddNodeButton';
export { applySourceChange, isApplyingSourceChange } from './apply-change';
export {
  CodeEditor,
  type CodeEditorDiagnostic,
  type CodeEditorHandle,
  type CodeEditorProps,
  preloadMonaco,
} from './CodeEditor';
export { circuitSpan, type SourceChange, type TextEdit } from './circuit-source';
export { buildGlobalsFor } from './globals-subset';
export {
  type InsertNodeFailure,
  type InsertNodeOptions,
  type InsertNodeResult,
  insertNode,
} from './insert-node';
export {
  type InsertWireFailure,
  insertWire,
  type RemoveNodeFailure,
  type RemoveWireFailure,
  removeNode,
  removeWire,
  type WireEnd,
  type WireOptions,
  type WireResult,
} from './insert-wire';
export { placeableCircuits } from './placeable';
export { type IntellisenseOptions, setupSimtenIntellisense } from './setup';
export {
  type RegisterThemesOptions,
  registerSimtenThemes,
  SIMTEN_DARK,
  SIMTEN_LIGHT,
} from './themes';
export { EditProblem, type RunOptions, type SourceState, useSourceEdits } from './useSourceEdits';
export { type TypeAcquisitionOptions, useTypeAcquisition } from './useTypeAcquisition';
