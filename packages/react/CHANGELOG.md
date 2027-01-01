# @simten/ui

## 0.21.0

### Minor Changes

- d77f6e0: `@simten/react/code-editor` has `AddNodeButton`, a "+ Add node" menu of circuits that adds a node to the circuit in a `CodeEditor` and destructures it in `connect`, ready to wire. ⌘Z undoes it. Under it is `insertNode(source, circuit)`, which does the same to a string and says why when it can't. `CircuitCanvas` takes a `toolbar` for its top-left corner, where the button sits beside the canvas's own controls.
- 8094b2d: `AddNodeButton` draws each circuit in its menu as the node it becomes. In the `toolbar` of a `CircuitCanvas` with `onDropPart`, those drawings can be dragged out onto the canvas, with a mouse or a finger, and `onDropPart` gets the circuit and the point it was let go at, in the coordinates `placements` uses; the menu fades while a part is carried and closes after. `DraggablePart` and `usePartDrag` make any element a draggable part, and `NodePicture` draws a circuit as its node off any canvas. `@simten/react/code-editor` has `useAddNode`, the hook behind `AddNodeButton`, to add a node to the editor's code from anywhere.
- a58ad2c: `AddNodeButton` takes `sections`, groups of circuits listed with a line between them, in place of `circuits`, and shows each circuit's ports beside its name (`a b → out`): standard parts from the library, and a page's own circuits from `definitions`. A canvas now frames its circuit clear of the controls in its top and bottom corners, which on a short canvas covered nodes.
- 4702fa2: `CircuitCanvas` takes `onWire` and `onUnwire`. With them, wires can be drawn by dragging from an output pin to an input pin or by tapping one then the other, and deleted by tapping a wire then its ×, or with the Delete key. Return false from either when the change wasn't made. When it was, every node is pinned, so the layout doesn't move under the pointer. Only for a circuit drawn whole, one without ports of its own. The canvas's layout reset is now a "Tidy" button rather than an arrow icon that read as Undo. `@simten/react/code-editor` adds `useSourceEdits(editor)`, which applies an `insertNode`, `insertWire` or `removeWire` to a `CodeEditor` and keeps the reason when one can't be made, and `EditProblem` to show it. `insertWire` now names the wire already driving an input it refuses. `WireEnd` is exported from both entries.
- 9255bde: `CircuitCanvas` takes `onDeleteNode` and `canDeleteNode`: a node tapped, then the Delete button above it, or selected and Delete or Backspace pressed, is reported by name, and the other nodes are pinned where they are. `@simten/react/code-editor` has `removeNode`, which takes a node out of a circuit's source with its wires: its entry in `nodes`, its name in `connect`'s destructuring, every wire from it, and it as a target of wires into it. A node's trace clears when the node goes.
- b1e4159: `CircuitCanvas` says node, not part, to match `nodes: {}` in a circuit. Its props `onPartClick`, `onPartOpen`, `openPart` and `onOpenPartChange` are now `onNodeClick`, `onNodeOpen`, `openNode` and `onOpenNodeChange`. The `OpenedPart` type is now `OpenedNode`, and its `component` field is `circuit`. The compiled engine's error for a node it can't compile now starts "Can't compile a node:" (or "nodes"), where it said "part".
- e5398d4: Type acquisition loads the TypeScript compiler only when the code imports a package. `useSourceEdits`, `useAddNode` and `AddNodeButton` take an optional `{ source, setSource }` to change when there's no editor, so canvas edits and Add node still work if Monaco fails to load.
- 59bde37: `@simten/react/code-editor` has `insertWire(source, from, to)` and `removeWire(source, from, to)`, which add or take out a `.to(…)` wire in a circuit's `connect` as text edits, keeping the code's own layout and comments. A wire joins its source's existing `.to(…)` when there is one. An input that already has a wire is refused with a message, not replaced. `applySourceChange(editor, change)` applies any of these, or an `insertNode`, to a Monaco editor as one undo step. `NodeEdit` is now `TextEdit`, and the results share a `SourceChange` type.
- 3da76ed: Inside an opened circuit, its inputs are switches showing what comes in from outside. Flipping one runs that circuit on its own, in a second session started from the values its inputs had, and later flips go to it; the page's simulation doesn't change. Leaving the circuit puts it back on the live values. Registers in a circuit running on its own start from reset. A primitive's gate-level reference build runs the same way, following the primitive's inputs until one is flipped. `SimulationState` has `compiled`, the compile the session runs.

  The sandbox opens a circuit by name that the code only uses, such as one from the standard library, as well as the ones it defines.

- ee92c77: A circuit with ports is drawn from the inside, with a switch or number input on each input port and a lamp or display on each output, instead of as one box between them. A primitive is still drawn as one box. Every port is drawn, used or not, and a circuit with ports and nothing inside yet can be opened.

  The canvas edits the same way wherever a circuit is shown: at the top level, and inside any circuit the page's code defines when it's opened in the drill-down. A wire on a port's pin is reported as the circuit's own port (`node: ''`), and a port's switch or lamp can't be deleted. `onWire`, `onUnwire`, `onDeleteNode`, `canDeleteNode`, `onNodeClick` and `onPlacementsChange` get the circuit the change was made in as a last argument (`EditAt`), and `toolbar` can be a function of it. A library circuit opens read-only, and so does one `canEdit` returns false for; the drill-down's trail says which. `placementsInside` keeps node positions inside opened circuits, by circuit. `onDropPart` gets the circuit dropped into and returns the new node's name, and the canvas places it there with the other nodes pinned. `onCircuitShown` reports the circuit on show.

  `insertWire` and `removeWire` read and write ports destructured in `connect`, as in `({ inputs: { a }, outputs: { result } }) => [a.to(x.a), x.out.to(result)]`, adding a port the pattern lacks. `placeableCircuits` lists a source's circuits that can be added inside another, for `AddNodeButton`'s menu, whose `useAddNode().add` now takes an `into`.

- 8d9b2c3: `stream(port, sink)` ticks a session as fast as a consumer on the other end of a `MessagePort` asks, and sends the port's value after each tick, for audio worklets and other consumers that set their own pace.
- dfc79f3: `@simten/react/code-editor` has `isApplyingSourceChange(editor)`: true inside the editor's change listeners while `applySourceChange` lands an edit, so a page can tell a change made from the canvas or a menu from one typed.
- 5deeb53: A wire from a wider output into a narrower input now says what's wrong and what to do, the same way wherever it's caught: "b.out is 4 bits wide, but ha.b takes 1. Wire it a single bit." (`tooWide` in `@simten/core/internal`). `insertWire` takes an optional `widthOf` and refuses such a wire before it reaches the code, and `portWidths(circuit)` from `@simten/react` makes one from a compiled circuit.

### Patch Changes

- 0a03a63: The canvas no longer jumps when an edit leaves the circuit's nodes, pins and wires as they were, such as typing a comment: it keeps every position instead of laying the circuit out again. When it does lay out again, nodes wait where they are for the new layout rather than flashing to a quick one first. `autoLayout` is deprecated and has no effect, since a change to nodes, pins or wires is always laid out again.
- 3a44ec5: Closing a drill-down no longer flashes the open view's inputs and outputs at full size for a frame when the node it came from is kept ready to open again.
- 5039889: Wiring on the canvas is easier to aim: each pin can be grabbed from 10px around its dot and rings on hover, and the pin a wire will snap to rings brighter while it's dragged.
- 31580de: `PaletteDisplayNode` paints the frame the session sends, and only when its pixels change.
- 8b37828: The speed slider in `ClockControls` goes up to 10 million ticks a second, for the compiled engine, and shows speeds as 950, 12k or 2.5M.
- Updated dependencies [31580de]
- Updated dependencies [b1e4159]
- Updated dependencies [3da76ed]
- Updated dependencies [1ba2f43]
- Updated dependencies [21e0f35]
- Updated dependencies [67a0509]
- Updated dependencies [3e288e5]
- Updated dependencies [31580de]
- Updated dependencies [8d9b2c3]
- Updated dependencies [393208c]
- Updated dependencies [e322b21]
- Updated dependencies [5deeb53]
  - @simten/core@0.27.0
  - @simten/sandbox@0.3.0

## 0.20.0

### Minor Changes

- eeedc31: `CircuitCanvas` takes `onPartOpen`, called whenever a part's insides open in the drill-down, with its component, how deep it is, whether the standard library has a component of that name, and whether it's the gate-level build of a primitive. The canvas sends nothing anywhere itself; it's there for a page that wants to know which parts people look inside.

## 0.19.1

### Patch Changes

- 9ef9a15: Lay the canvas out again whenever a part, pin or wire changes, not only when parts are added or removed. A wire typed in after its parts used to take a stepped detour across the layout the parts had before they were wired. Dragged parts stay where they were put through every edit, on any canvas: one whose page keeps no placements keeps them itself while it is open.

## 0.19.0

### Minor Changes

- 8046abb: Lay circuits out with ELK. Inputs run down the left and outputs down the right, each in the order they were declared, and every wire is routed at right angles in a track of its own. The layout runs on the parts as drawn, so wires end exactly on their pins. ELK loads on first use, while the sandbox compiles, and a canvas appears once it is laid out rather than moving after. A part someone drags takes its wires back to stepped paths, and Fit view now frames the wires as well as the parts.

  `elkjs` is a new dependency. A canvas given a fixed `layout` never loads it.

- f84131f: `CircuitCanvas` takes `placements` and `onPlacementsChange`, so parts people drag stay where they were put. Placements are positions by node label (or id), like `layout`, and win over the layout engine even under `autoLayout`, so an edit still lays out every part nobody moved. The canvas reports them when a drag ends and shows a "Reset layout" button while any part is placed. Storing them is up to the page.

  `useSimulation` keeps input values across a recompile: switches and inputs that the new circuit still has, at the same width, stay where they were instead of going back to `initialInputs`.

- aa2b917: React Flow's stylesheet now comes from `@simten/react/styles.css` in its own cascade layer under the utilities, instead of being imported from JavaScript. Apps that build the canvas with their own Tailwind should add it themselves:

  ```css
  @layer theme, base, xyflow, components, utilities;
  @import "tailwindcss";
  @import "@xyflow/react/dist/style.css" layer(xyflow);
  ```

  The stylesheet's scoped resets moved into the base layer, so they no longer override border and padding utilities in an embed. Pins keep their small dot and are coloured by their value.

  Switches and lamps drop their ON/OFF caption, since the toggle and lamp already show it. A part that opens is titled by its component with its name under it, and has an open button that shows on hover, on selection and always on touch screens. Double-clicking still opens it. Circuits are framed a little tighter.

- fda33a8: Trace signals on the canvas. Hovering a wire lights every wire driven from the same pin and shows its value, a bus in hex and decimal. Clicking a part lights everything that feeds it, back to the inputs, and fades the rest; clicking the empty canvas or pressing Escape clears it.

  `CircuitCanvas` takes an `onPartClick` callback, called with the clicked part's label, so a page can point at where the part is declared. The game uses it to select the part's line in the editor.

- ff3d48f: Draw the eight simple gates (And, Or, Not, Nand, Nor, Xor, Xnor, Buffer) as their schematic shapes, with the gate's name inside, so NAND or NOT is told apart by name rather than by a bubble. Gate pins sit just outside the shape like a boxed part's, and their names use the same size and colour.

  After layout, a part fed by a single wire is nudged up or down so that wire runs level, so chains like NAND to NOT to a lamp line up end to end. Every wire into a part turns at its own point, so two of them never share a vertical run and look joined, and wires within a few pixels of level draw level instead of with a small jog.

## 0.18.0

### Minor Changes

- adbbd37: Draw PaletteDisplay on the canvas as one canvas element, repainted when its frame changes.

### Patch Changes

- ce8c6c4: The layout leaves room for the "double-click to inspect" caption of a box that opens, so wires out of it aren't squeezed against the next part.
- 6b50161: A `PaletteDisplay` nested inside a composite is drawn at the side as a display, not taken for a console. Side parts are now identified by the part they are, and placed right of the layout.
- Updated dependencies [a0d58a1]
- Updated dependencies [4f876e6]
- Updated dependencies [2eace91]
- Updated dependencies [e1a0c03]
- Updated dependencies [e7084ef]
- Updated dependencies [54fceee]
- Updated dependencies [f00b18a]
- Updated dependencies [ca093a5]
- Updated dependencies [6b50161]
- Updated dependencies [ce8c6c4]
- Updated dependencies [adbbd37]
- Updated dependencies [5aa7a6a]
  - @simten/core@0.26.0
  - @simten/sandbox@0.2.2

## 0.17.1

### Patch Changes

- Updated dependencies [73b9714]
- Updated dependencies [007c2b8]
- Updated dependencies [e9c287c]
- Updated dependencies [46f1ce4]
- Updated dependencies [328116a]
- Updated dependencies [1806ea0]
- Updated dependencies [ebf4fba]
- Updated dependencies [8e23718]
- Updated dependencies [e8beb26]
- Updated dependencies [44df86c]
  - @simten/core@0.25.0
  - @simten/sandbox@0.2.1

## 0.17.0

### Minor Changes

- ca8cb5a: A circuit's own ports are keyed by their name in every port-value map: `portValues.get('sum')`, where it was `portValues.get('__top__.sum')`. A node's port is still keyed by path (`ha1.x.out`). `sample` and `scan` take the same keys, so `sim.scan('scan_addr', 'pixel_out', 64)` and `actions.sample('audio', n)`. The `__top__.` form is no longer accepted anywhere. A port name may not contain a dot, since dots separate node paths.

  The hosted sandbox sends the new keys, so a page on `@simten/react` 0.16 or earlier no longer shows a circuit's own outputs on the canvas. Update `@simten/react` and `@simten/sandbox` together.

### Patch Changes

- Updated dependencies [41bebbb]
- Updated dependencies [ca8cb5a]
  - @simten/core@0.24.0
  - @simten/sandbox@0.2.0

## 0.16.0

### Minor Changes

- 7cb96ba: New package `@simten/react`: Simten's React components and hooks in one place (#418). It replaces `@simten/ui` and `@simten/embed`, which are deprecated, and continues `@simten/ui`'s version line. Embedding on a page that isn't React is the iframe from Share > Embed on simten.dev, with no package.

  Where things moved. The surface itself is decision 0010's, described in the `useSimulation` entry:

  | Old                                                                                                                                                                                                | New                                                                                              |
  | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
  | `CircuitEmbed`, `CircuitViewer` from `@simten/embed`                                                                                                                                               | `useSimulation` with `CircuitCanvas` and `ClockControls` from `@simten/react`                    |
  | `CircuitCanvas`, `CircuitCanvasProps` from `@simten/embed`                                                                                                                                         | `@simten/react`, taking `simulation`                                                             |
  | `@simten/embed/styles.css`                                                                                                                                                                         | `@simten/react/styles.css`                                                                       |
  | `ClockControls` from `@simten/ui/editor/components`                                                                                                                                                | `@simten/react`, taking `simulation`                                                             |
  | `@simten/ui/sandbox`                                                                                                                                                                               | `@simten/react`                                                                                  |
  | `@simten/ui/monaco`                                                                                                                                                                                | `@simten/react/code-editor`                                                                      |
  | `@simten/ui/waveform`                                                                                                                                                                              | not public for now: the waveform viewer comes back once it can pick which signals to show (#539) |
  | `@simten/ui/canvas`, `/nodes`, `/share`, `/primitives/*`, `/styles/theme.css`; `ErrorDisplay`, `ErrorBoundary`, `ShareCircuitProvider`, `useShareCircuit`, `FlatPortValueMap` from `@simten/embed` | no longer public: canvas internals, or Simten's own app code                                     |

  New in this package:

  - `@simten/react/styles.css` is the one stylesheet, with the theme as CSS variables.
  - `"sideEffects": ["*.css"]`, so bundlers keep the stylesheets the components import.
  - `preloadMonaco()` in `@simten/react/code-editor` starts downloading Monaco before an editor mounts.

  Changes since `@simten/ui` 0.15 and `@simten/embed` 0.5:

  - Circuits simulate only through `useSimulation` (#417), which runs them in the sandbox's worker. The page-side hooks are gone: `useCircuitSimulator`, `useCircuitCompiler`, `useCompiledCircuit` and `builtFromIR` from `@simten/embed`, and `useSandbox`, `useSandboxContext` and `SANDBOX_UNAVAILABLE_ERROR` from `@simten/ui/sandbox`, with their types. `CompileDiagnostic` is exported from `@simten/react`.
  - The canvas pans when you left-drag the background, not only with the middle or right button. Dragging a node still moves the node. Bus wires are drawn thicker than single-bit wires.
  - Pin labels are on by default on every canvas. Blocks grow to fit their pins and label names, the layout spaces them by the same sizes, and labels hide when the canvas is zoomed out too far to read them.
  - The code editor defaults to `wordWrap: 'on'`, `tabSize: 2` and `fixedOverflowWidgets: true`, and no longer pops up parameter hints on its own, so the signature box stops covering completions. Cmd/Ctrl+Shift+Space still shows them.

- 9b438e8: The public surface of decision 0010: the library gives you data, input and output, and your app arranges them.

  ```tsx
  import "@simten/react/styles.css";
  import { CircuitCanvas, ClockControls, useSimulation } from "@simten/react";

  const sim = useSimulation(HalfAdder);
  sim.actions.set({ a: 1, b: 1 });
  // <CircuitCanvas simulation={sim} />  <ClockControls simulation={sim} />
  ```

  - **`useSimulation(circuitOrSource, { initialInputs, memory, history })` returns `{ state, actions }`.** `state` has `outputs` by name, `portValues`, `cycle`, `isRunning`, `speed`, `ready`, `error`, `compileError` and `history`. `actions` is `set`, `toggle`, `tick`, `run`, `pause`, `reset`, `stepBack`, `stepForward`, `seek`, `scan`, `sample`, `exportVerilog` and `recompile`, with one identity for the life of the hook.
  - **One `set` for every input.** It takes input port names and the paths of Switch and Input nodes, writes them all before the circuit settles, and reports an error, writing nothing, for a key that names anything else or both a port and a Switch. `scan` takes the same keys. For a circuit built on the page, the keys of `set` and `toggle` and the names in `state.outputs` are typed from the circuit.
  - **Circuits on a page share one sandbox**, created in the browser by the first `useSimulation` that needs it. `SandboxProvider` is optional: with `client` it uses that client (an `inProcessSandbox()` in tests); without one its subtree gets a sandbox of its own. The nearest provider wins.
  - **`CircuitCanvas` and `ClockControls` take `simulation`.** The canvas shows its own loading and error states and calls the simulation's actions when you click; drill-down is built in. A circuit with ports is drawn with a switch or number input on each input port and a lamp or display on each output, around the circuit as one box (#531). The simulation runs the circuit itself, so `state.portValues` has its own paths: `__top__.sum` for a port, `ha1.x.out` for a node. `ClockControls` renders nothing for a circuit without a clock. `WaveformViewer` isn't exported in this release; it returns once it can pick which signals to show (#539).
  - **Entry points:** `@simten/react`, `@simten/react/code-editor` and `@simten/react/styles.css`.
  - Recompiling source text waits 50 ms after the last change; the first compile is immediate.

  How to migrate:

  | Before                                                                                   | After                                                                                                                                             |
  | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `import … from '@simten/react/sandbox'`, `'@simten/react/canvas'`                        | `import … from '@simten/react'`                                                                                                                   |
  | `@simten/react/monaco`, `SimtenCodeEditor`, `SimtenCodeEditorHandle`, `SimtenDiagnostic` | `@simten/react/code-editor`, `CodeEditor`, `CodeEditorHandle`, `CodeEditorDiagnostic`                                                             |
  | `<CircuitEmbed circuit={C} />` or `<CircuitViewer circuit={C} />`                        | `const sim = useSimulation(C)`, then `<CircuitCanvas simulation={sim} />` and `<ClockControls simulation={sim} />`; put your own card around them |
  | `useSimulation(src)` + `<SimulationView simulation={sim} />`                             | `<CircuitCanvas simulation={sim} />` + `<ClockControls simulation={sim} />`                                                                       |
  | `<CircuitCanvas circuit={…} definitions={…} portValues={…} onToggleNode={…} … />`        | `<CircuitCanvas simulation={sim} />`                                                                                                              |
  | `<ClockControls cycle={…} onStep={…} … />`                                               | `<ClockControls simulation={sim} showSpeed showScrubber />`                                                                                       |
  | `<WaveformViewer vcd={…} />`                                                             | not exported for now (#539). The editor no longer replays the MCP's traces                                                                        |
  | `actions.setInput('d', 1)`, `actions.setInputs({ d: 0, en: 0 })`                         | `actions.set({ d: 1 })`, `actions.set({ d: 0, en: 0 })`                                                                                           |
  | `actions.toggleNode('a')`                                                                | `actions.toggle('a')`                                                                                                                             |
  | `actions.setSpeed(n)`, `{ speed: n }`                                                    | `actions.run(n)`                                                                                                                                  |
  | `{ harness: true }`                                                                      | nothing: the canvas draws a circuit's ports itself                                                                                                |
  | `layout={{ dut: … }}` for a circuit with ports                                           | `layout={{ circuit: … }}`: the box shows the circuit's name, not `dut`                                                                            |
  | `portValues.get('sum.in')`, `'a.out'`, `'dut.ha1.x.out'` for a circuit with ports        | `portValues.get('__top__.sum')`, `'__top__.a'`, `'ha1.x.out'`, or `state.outputs.sum`                                                             |
  | `{ debounceMs }`                                                                         | nothing: 50 ms                                                                                                                                    |
  | `result.compileError`, `result.history`                                                  | `result.state.compileError`, `result.state.history`                                                                                               |
  | `result.client`                                                                          | `useSandboxClient()`                                                                                                                              |
  | `onPortValuesChange`                                                                     | read `sim.state` in the same component                                                                                                            |
  | a `ref` with `setNodeValue`, `startAutoRun`                                              | `sim.actions.set`, `sim.actions.run`                                                                                                              |
  | `memory: { 'dut.imem': … }` for a circuit with ports                                     | `memory: { imem: … }`, the circuit's own path                                                                                                     |
  | `@simten/react/styles/theme.css`                                                         | `@simten/react/styles.css`                                                                                                                        |
  | `@simten/react/embed`, `/nodes`, `/share`, `/primitives/*`                               | removed: no longer part of the library                                                                                                            |

- 7cb96ba: Removed in the move from `@simten/ui` and `@simten/embed` to `@simten/react` (#418), so there is one migration:

  - **The `<circuit-embed>` web component** (`@simten/embed/webcomponent`, `dist/circuit-embed.js`). To show a circuit on a page that isn't React, open it on simten.dev and use Share > Embed: an iframe that works where `<script>` is stripped, is isolated from the page, and ships nothing into it.
  - **`@simten/embed/nodes` and `@simten/embed/canvas`**, which only re-exported `@simten/ui`. The node components are how `CircuitCanvas` draws and aren't exported.
  - **The Zustand editor stores**, `@simten/ui/editor/stores`: `useCircuitStore`, `useCircuitPreviewStore`, `useCircuitDefinitionsStore` and their types. The editor stopped reading them when it moved to `useSimulation` (#520).
  - **`@simten/ui/editor`**, which only re-exported `captureEnvironmentalState` and `restoreEnvironmentalState` from `@simten/core/internal`.
  - **`@simten/ui/editor/components`**: `ClockControls` is in `@simten/react`; `ReactFlowProvider` comes from `@xyflow/react` (`CircuitCanvas` has its own); `CircuitSelector`, `CircuitTabBar` and `SignalOutputPanel` read the removed stores and had no other users.
  - **`@simten/ui/editor/types`**. The IR types (`CircuitIR` and the rest) come from `@simten/core/internal`; the editor-only types there had no users.
  - **`@simten/ui/editor/hooks`**, which exported nothing.

- 047eee1: `useSimulation` has `actions.restart()`, the power cycle: the session goes back to the state it opened in, at cycle 0, with the inputs at `initialInputs`. `reset()` leaves the inputs where they are, so a latch built from gates settles on them rather than as it did when the circuit opened.

### Patch Changes

- 6052ee8: The canvas reads the simulation's values in the simulation's own terms, and redraws only what changed.

  - A value update re-renders only the nodes and wires whose value changed. Before, every node and wire was rebuilt on every update.
  - Double-clicking the box of a circuit with ports opens the circuit itself. Inside it, a Screen shows its pixels, consoles and UARTs show their text, and loading a program onto a memory calls `onLoadMemory` with the memory's path (`imem`), as it does on a circuit without ports.
  - A circuit that compiles but fails to open (an `eval` that throws as it first settles, say) is reported in `state.compileError`, so the editor marks it and the canvas keeps the last good drawing. It used to be `state.error`, which replaced the drawing.
  - `WaveformViewer` drops the cycles stepped back over when the clock ticks again from the past.
  - The boundary ports inside the drill-down have no pin labels, like the switches and lamps the canvas draws for a circuit's ports.

- 1057efc: `CircuitCanvas` fills its container's width and is never narrower than 280px. Before, in a container that sizes to its content, such as `#root` in Vite's starter app, the canvas was 0px wide and drew nothing.
- c7e5768: `useSimulation` returns the same `{ state, actions }` object, and the same `state`, until something in the state changes, so a `useMemo` or `memo` component that depends on the simulation no longer recomputes on every render. `actions.toggle` flips the value the sandbox holds instead of one the page remembered, so a double click lands where it started even when the state shown hasn't caught up.
- Updated dependencies [4f74855]
- Updated dependencies [d730bbf]
- Updated dependencies [c7e5768]
- Updated dependencies [90126f4]
- Updated dependencies [6052ee8]
- Updated dependencies [f5c8869]
- Updated dependencies [8eaedd2]
- Updated dependencies [f4c5153]
- Updated dependencies [38feb78]
- Updated dependencies [f7a6a51]
- Updated dependencies [1377bd3]
- Updated dependencies [d3031cb]
- Updated dependencies [25966b0]
- Updated dependencies [fdf488d]
- Updated dependencies [1377bd3]
- Updated dependencies [047eee1]
- Updated dependencies [c7e5768]
- Updated dependencies [fdf488d]
- Updated dependencies [4f74855]
- Updated dependencies [5dc1429]
- Updated dependencies [2dbad6f]
  - @simten/core@0.23.0
  - @simten/sandbox@0.1.0

## 0.15.6

### Patch Changes

- 5dd1c45: Splitter and Combiner nodes show the name you wrote, `Splitter(4)`, rather than the per-width name they register under.
- Updated dependencies [5dd1c45]
- Updated dependencies [5dd1c45]
  - @simten/core@0.22.0

## 0.15.5

### Patch Changes

- bc4aa82: Stop the drill-down inspector flickering. Its backdrop, panel and each level now fade in with CSS, which runs once, instead of framer-motion animations that jumped back at the end of each fade; drilling into a nested component flashed twice. Escape now closes the inspector (or steps back a level) wherever focus is; it used to do nothing unless the backdrop happened to have focus.

  `@simten/ui` no longer depends on framer-motion; nothing in it uses it any more.

- Updated dependencies [71c8e4b]
  - @simten/core@0.21.0

## 0.15.4

### Patch Changes

- 62e2a07: `@simten/ui/primitives/resizable` re-exports `usePanelRef` (and its handle type), so a panel can be collapsed or expanded from code.

## 0.15.3

### Patch Changes

- 725704c: The canvas colour tokens (`--embed-*`) now ship in `@simten/ui/styles/theme.css`, so any app importing the theme gets readable nodes in both light and dark mode instead of falling back to the page's colours.

## 0.15.2

### Patch Changes

- Updated dependencies [83b6105]
  - @simten/core@0.20.0

## 0.15.1

### Patch Changes

- 9f8b842: Slices show the bits they take.

  A row of `BitSlice` nodes all read `BitSlice(4)`, which said nothing about
  which bits each one carried, and the number was the _input_ width, so a
  one-bit slice of a four-bit bus announced itself as 4. They now read `[0]` and
  `[3:1]`, the notation Verilog uses for the same thing, under the node name
  that already says why the slice is there.

  `Slice`, which the Verilog importer emits with an offset and a width rather
  than a range, is converted to the same notation.

## 0.15.0

### Minor Changes

- 142ad20: Mark the nodes `autoHarness` generates, and stop labelling their ports.

  A harnessed circuit is not the circuit you wrote: the harness wraps it, adds a
  switch per input and a led per output, and names each after the port it drives.
  Drawn with port labels on, that produces a switch labelled `a` with a port
  labelled `out`, sitting next to source where `a` is the port itself and has no
  `out`. The canvas was teaching a spelling the compiler rejects.

  `Node` now carries an optional `harness` flag, set on the switches and leds
  `autoHarness` creates, and `CircuitCanvas` leaves those ports unlabelled when
  `showPortLabels` is on. A switch the author wrote keeps its label, because
  there `a.out.to(...)` is exactly right.

  The flag is additive and optional, so existing IR stays valid. Anything
  rendering circuits can use it to tell scaffolding from the design.

### Patch Changes

- Updated dependencies [142ad20]
  - @simten/core@0.19.0

## 0.14.1

### Patch Changes

- Updated dependencies [8ec39e3]
  - @simten/core@0.18.0

## 0.14.0

### Minor Changes

- 08b8ef6: Reject bus connections that silently drop bits.

  `circuit()` now throws when a wider bus drives a narrower one, naming both
  widths: `truncates alu.result bus(32) into display.in bus(8)`. Elaboration
  propagates the source type, so before this the high bits were simply gone with
  nothing recording that they had been dropped.

  Widening is allowed and warns. A port here is uninterpreted `Bits`: `PortType`
  is `bit | bus(n)`, with signedness carried by the component (`SignedAdder`,
  `SignedComparator`) rather than the type. With no sign in the type a widening
  has one meaning, so requiring it to be spelled out states nothing the type does
  not already fix. It stays a warning because the widths still disagree. Verilog
  and Amaranth widen implicitly off declared signedness; SpinalHDL's `Bits.resize`
  zero-extends for the same reason. If signedness moves into `PortType` this
  should become an error, or disappear because the type resolves it.

  `bit` to `bus` is untouched. That is a kind change rather than a width mismatch
  and stays the documented affordance it was.

  Three primitives were lying about their widths, which is what let the truncations
  hide:

  - `BitSlice`'s `out` was hardcoded `bus(8)` whatever the slice covered, so a
    2-bit slice claimed 8 bits. It is now `high - low + 1`. A bare `BitSlice` is
    unchanged at 8 bits.
  - `HexDisplay` was fixed at `bus(8)`, so a 16-bit accumulator wired into one lost
    its high byte. It takes `width` now, which makes it a factory: write
    `HexDisplay()` where you wrote `HexDisplay`.
  - `Input` was fixed at `bus(8)` while happily carrying `Input({ value: 0x11111111 })`.
    It takes `width`. Already a factory, so no call sites change.

  `ZeroExtend` and `SignExtend` had no entry in the Verilog primitive map, so any
  circuit using either exported `// WARNING: Unsupported primitive` in place of the
  extension: output that parses, synthesizes, and does not do what the circuit
  does. The importer emits both routinely from yosys netlists, so this was
  reachable without writing one by hand. Both map to plain wiring now,
  `{5'b0, x}` and `{{5{x[2]}}, x}`, which yosys folds into the net.

  Fixes the truncations this found across the shipped designs: the systolic array's
  nine result registers and its per-column pipeline registers were 8 bits between a
  16-bit partial sum and a 16-bit output port, the RV32I forwarding slices and
  byte-offset slice read the wrong widths, and several displays showed the low byte
  of a 32-bit value.

- 08b8ef6: Make the value domain numeric. `BitValue` is `0 | 1`, not `boolean`.

  Booleans are gone from `FieldValue`, `PrimitiveState`, primitive options and
  `@simten/embed` props. A bit and a bus are now the same kind of thing at
  runtime, so nothing has to infer a width from a JS type. The one deliberate
  exception is `PortOutputValues`, which still widens bit outputs to
  `number | boolean` so `{ out: !(a | b) }` reads naturally in an `eval`. That is
  pinned by a test; it is not an oversight.

  Test files were never type-checked. Every package excluded them from its build
  tsconfig so `tsc -b` would not emit them into `dist`, and Vitest strips types
  with esbuild without checking them, so no test in the repo had ever been through
  the compiler. Each package now has a `tsconfig.check.json` and a
  `typecheck:tests` script, and the root `typecheck` runs both passes. That
  surfaced 206 errors, and behind them these bugs:

  - `sim.set()` ran `Boolean(value)` on bit ports, so the public testbench API
    converted every bit it was handed.
  - `DFlipFlop` stored boolean state through `onTick: () => ({ value: Boolean(d) })`.
  - `circuit()`'s factory path wrote `initialValue: false` into the serialized IR.
  - `Register` and `DFlipFlop` took their state width from the JS type of the
    initial value, so `Register({ width: 16 })` could still declare 8 bits of state.
  - Declarative `reg()` / `mem()` leaked their declaration types into `eval` and
    `onTick`, so the API could not be used without casts that did not compile.
  - `simulateCircuit` and the `simulate_circuit` MCP schema still accepted booleans.

### Patch Changes

- Updated dependencies [08b8ef6]
- Updated dependencies [08b8ef6]
  - @simten/core@0.17.0

## 0.13.0

### Minor Changes

- 34d7481: Make eval-only stdlib primitives drillable on the canvas.

  All 51 stdlib primitives are eval-only, so `Adder(16)`, `Mux(16)` and
  `Comparator(16)` were dead ends: double-clicking one did nothing. That
  contradicts the README — "any component can be opened up and shown as what it is
  made of" — and a reader following the drill-down hit a wall at the first piece of
  arithmetic.

  The fix is not to make them composites. The synth voice is 18 nodes at ~78k
  ticks/s; all-gates it is ~2,000 nodes at ~700 ticks/s, too slow for the audio
  demo to run at all. Verilog export would degrade from `assign sum = a + b + c` to
  a thousand structural assigns, which is worse for Verilator and denies Yosys the
  chance to infer an adder and map it to the target's carry chain.

  Instead `MADE_OF` holds a gate-level build per primitive, keyed by name, built
  from the node's own arguments so `Adder({width: 16})` opens 16 stages and
  `Adder({width: 8})` opens 8. It is display only — constructed on demand for a
  dialog that runs its own simulator, never elaborated into the running netlist, so
  it costs nothing until someone drills. Covers Adder, Subtractor, Incrementer, Mux
  and Comparator; skips Multiplier/Divider (a 256-adder array teaches nothing) and
  memory (ROM/RAM map to hardened blocks, so a gate build would misrepresent them).

  Each level stays small because it is hierarchical: `Adder(16)` is 16 FullAdders,
  and a FullAdder is five gates. `FullAdder` is new to the stdlib.

  Two descriptions of addition maintained by hand can drift, so they are proven not
  to: `made-of.verify.ts` walks every entry, reads its primitive's port widths, and
  sweeps the whole input space — exhaustive at widths 1, 2 and 8 (2^17 cases for an
  adder), sampled at 16. Every diagram is proven to compute what the primitive it
  explains computes.

  The builds stop at Xor/And/Or/Not. The game already teaches NAND to gates level
  by level; this covers gates to arithmetic.

### Patch Changes

- Updated dependencies [34d7481]
  - @simten/core@0.16.0

## 0.12.0

### Minor Changes

- 83fa04d: Read a port's value on every tick, not just the last one.

  `tickN` reports where the circuit ended up, which is all a canvas needs. Anything
  consuming the output _stream_ needs every intermediate value — a second of audio
  at 22 kHz is 22,050 of them — and one `tick` call per sample would be that many
  sandbox round trips a second.

  `renderSamples(portName, count, inputs?)` advances the simulator `count` times
  and returns the port's value after each tick, in one round trip. Inputs are
  applied once and held for the run, so anything that has to change mid-run is
  sequenced across several calls; that keeps the sandbox side knowing nothing about
  what the samples are for.

  It runs in the sandbox like every other simulation, so a circuit built from
  reader-supplied source is no more trusted than it was before.

### Patch Changes

- Updated dependencies [04cb50e]
  - @simten/core@0.15.4

## 0.11.2

### Patch Changes

- 1402425: Auto-run now batches ticks per frame instead of firing one per timer.

  Each `tick()` is a postMessage round trip to the sandbox plus a React render,
  and browsers clamp nested interval callbacks to ~4ms — so `setInterval(tick,
1000/speed)` delivered a couple of hundred cycles a second no matter what the
  slider asked for, while the engine itself does thousands. `useCircuitSimulator`
  now drives `tickN` (N cycles, one round trip) at the display rate, with an
  in-flight guard so a slow batch skips rather than queues.

  Measured in the editor: 1000 tick/s delivered ~250 before, 990 after; 10000
  delivers 9990.

  With that fixed the ceiling is worth raising, so `MAX_SPEED` goes to 10,000 and
  the slider becomes logarithmic — a linear track with a 10k ceiling put the
  entire sub-100 tick/s range, which is where stepping and the game live, in the
  first half-pixel. Each quarter of the track is now one decade.

  `DEFAULT_SPEED` and `MAX_SPEED` are exported from `@simten/ui`, replacing the
  `maxSpeed={1000}` / `|| 15` pair that was duplicated across the web editor and
  the game.

- Updated dependencies [1402425]
- Updated dependencies [1402425]
- Updated dependencies [1402425]
- Updated dependencies [1402425]
  - @simten/core@0.15.1

## 0.11.1

### Patch Changes

- bf55fff: Make port labels legible. `showPortLabels` rendered them at 9px, which is small enough that the name a beginner is hunting for does not register as text. Now 11px, which stays inside the padding the labels already reserve.
- 221b9a8: Keep the Monaco model that shadows a planted lib in step with it. `addExtraLib` registers a virtual file, but the first hover or quick fix on a lib makes Monaco materialise it as a model at the same URI, which then shadows the lib for every later update. Consumers that vary the globals at runtime — handing out a different set of components per screen — got the set frozen at whichever one was open when the first hover happened, and any component added afterwards reported "Cannot find name". Writing through the model also revalidates open files, so a stale marker clears immediately rather than on the next keystroke.

## 0.11.0

### Minor Changes

- 047b33c: Report a sandbox that never loads instead of hanging forever. Requests made before the iframe's ready handshake used to queue indefinitely if the handshake never arrived, so a blocked or unreachable sandbox left every promise unsettled and the canvas frozen with no error. `useSandbox` now gives up after 10s, fails everything waiting with a real error, and exposes a `status` of `loading | ready | unavailable`. `useCircuitSimulator` surfaces that through `SimulatorState.error`, so `CircuitViewer` shows a message rather than an empty canvas.

### Patch Changes

- 047b33c: Re-apply Monaco IntelliSense when `SimtenCodeEditor`'s `intellisense` prop changes. It was only applied in `beforeMount`, which fires once, so a consumer that varies the available globals at runtime kept the set from first mount until a full page reload.

## 0.10.0

### Minor Changes

- 1b36d7b: Add `buildGlobalsFor(names)` — an ambient-globals shim carrying only the named components

  `SIMTEN_CORE_GLOBALS` declares every stdlib component at once, which is right
  for an open editor and wrong for a teaching context that hands components out
  gradually. `buildGlobalsFor(['Nand', 'Switch', 'Led'])` returns the same shim
  with only those, JSDoc intact, for use via `setupSimtenIntellisense`'s
  `extraLibs`:

  ```ts
  setupSimtenIntellisense(monaco, {
    globals: false,
    extraLibs: { "file:///simten-globals.d.ts": buildGlobalsFor(allowed) },
  });
  ```

  A component left out does not autocomplete and does not typecheck, rather than
  being offered and then rejected downstream.

  It filters the existing generated blob rather than adding a second generated
  artifact, because a second file crossing package boundaries is what previously
  let Monaco report errors on valid code after `@simten/core` was rebuilt alone.
  `knownGlobalNames()` and a drift test pin the parse against the generator's
  format, so a change there fails loudly instead of silently dropping components.

  Also shrinks what Monaco holds: a three-component subset is ~4KB against ~52KB
  for the full shim.

### Patch Changes

- 1db85ac: Fix wire colour across composite boundaries on the canvas

  A wire running between two composite components rendered as undefined — grey
  rather than green — even while the simulation carried a 1 along it. Elaboration
  and simulation were correct throughout; only the styling was wrong.

  Edges are projected from the _unelaborated_ circuit, where a composite is one
  node with ports. `portValues` comes from the _flattened_ netlist, where that
  boundary has been dissolved: a `HalfAdder` named `h1` contributes `h1.x1.out`
  and `h1.a1.out`, and no `h1.carry` at all. The lookup tried the connection's
  source and then its target, so a wire touching a primitive still resolved on
  that side — which is why only _some_ composite wires looked dead, and why the
  bug was easy to miss.

  `resolvePortValue` now walks inward when a port is not in the flat map: for an
  output, it follows the internal connection that drives it; for an input, one it
  feeds; and it repeats until the path reaches something the map knows about. The
  path prefix is rebuilt as it descends (`m1` → `m1.i1` → `m1.i1.g`), which
  reconstructs exactly the naming the simulator produces, so arbitrary nesting
  depth resolves — verified against a real three-level elaboration.

  Strictly additive: the direct key is tried first, so every lookup that already
  worked takes the identical path.

- Updated dependencies [68f48a1]
  - @simten/core@0.15.0

## 0.9.0

### Minor Changes

- 15e044c: Add `@simten/ui/primitives/dialog` — the shadcn Dialog wrapper.

  Built on `@radix-ui/react-dialog`, which `Sheet` already depends on, so this adds no new dependency; a Sheet is a Dialog pinned to an edge. Use `Dialog` when the content is a moment with one obvious next action, and `Sheet` when it is a surface the page keeps working behind.

## 0.8.0

### Minor Changes

- abf0bc1: Export `@simten/ui/primitives/sheet`, and let it render without the dimming backdrop.

  `SheetContent` always rendered `SheetOverlay`, which is `fixed inset-0 bg-black/50` — so it swallowed every click on the page regardless of whether the sheet was modal. That made `<Sheet modal={false}>` useless in practice: Radix stops trapping focus, but the backdrop still blocks the page underneath.

  `showOverlay={false}` turns it off, which is what a non-modal sheet actually needs. Defaults to `true`, so existing usage is unchanged.

  The primitive is also now exported as a subpath, alongside `tooltip` and `resizable`. `apps/web` had been carrying a byte-identical copy of it.

## 0.7.1

### Patch Changes

- Updated dependencies [10994f0]
  - @simten/core@0.14.0

## 0.7.0

### Minor Changes

- bc69e2a: Add `autoLayout` to `CircuitCanvas`, for canvases where nobody drags nodes.

  The layout engine only re-runs when nodes are added or removed. That is right for the editor — people drag nodes there, and a rename should leave them where they were — but the check keys on node ids alone, so adding a _wire_ between two existing nodes counts as no change at all. The nodes stay in a layout computed before that wire existed, and the new edge takes a long detour to reach a node that should have moved.

  A read-only canvas has no hand-placed positions worth keeping. `autoLayout` re-runs the layout on every structural change, so the diagram always reflects the circuit as it is now.

  Defaults to `false`; the editor's behaviour is unchanged.

## 0.6.0

### Minor Changes

- 7146f9b: Ship the design tokens the components already depend on, as `@simten/ui/styles/theme.css`.

  Every component in this package is written with `bg-card`, `border-border`, `text-muted-foreground` and friends, but nothing in the package defined those custom properties — so a consumer had to reverse-engineer and hand-author the whole palette or the components rendered unstyled. The stylesheet now ships alongside them:

  ```css
  @import "tailwindcss";
  @import "@simten/ui/styles/theme.css";
  @source "../node_modules/@simten/ui/dist";
  ```

  The `@source` line matters: Tailwind v4 does not scan dependencies, so without it the utility classes the components reference are never emitted and nodes render with no width or padding.

  This does not remove the Tailwind requirement — an app without Tailwind still cannot consume these components from source. `@simten/embed` solves that by compiling its CSS at build time and shipping the result; this package should grow the same, and that is tracked separately.

  Also adds `@simten/ui/primitives/resizable`, the shadcn wrapper over `react-resizable-panels`, which was previously copy-pasted per app.

### Patch Changes

- 7146f9b: Fix multiple sandboxes on one page answering each other's requests.

  Every `<circuit-embed>` mounts its own `SandboxProvider`, so a page with several embeds has several sandbox iframes — and they all `postMessage` to the same parent window, which every `useSandbox` instance listens on. Request ids came from a per-instance counter, so each sandbox's first request was `sb-1`, and `handleMessage` resolved any pending request whose id matched without checking which iframe the message came from.

  The result: the first circuit to compile resolved the pending request in _every_ sandbox on the page. Three embeds in a blog post all rendered the first circuit, and an embed containing invalid code rendered a circuit instead of an error.

  Two changes, either of which would fix it:

  - `handleMessage` ignores messages whose `event.source` is not its own iframe. This is the real fix, and it also means another frame cannot feed a sandbox forged responses.
  - Request ids come from a module-scoped counter, so they are unique per page rather than per instance.

  Does not affect `simten.dev`: `CircuitEmbed` is given an already-built circuit there and never calls `sandbox.compile`, and `useCircuitSimulator` already derived a unique simulation slot per instance. This only reached consumers of the `<circuit-embed>` web component.

- Updated dependencies [7146f9b]
  - @simten/core@0.13.2

## 0.5.1

### Patch Changes

- 62d6d17: Give port labels room when `showPortLabels` is on. The labels render inside the node, and on a two-input gate — roughly 88px wide — a symbol plus `a`, `b` and `out` did not fit: the side labels sat against the border and `out` overlapped the gate symbol. Node content now takes wider horizontal padding while labels are shown, and the default spacing is unchanged when they are not.

## 0.5.0

### Minor Changes

- 6081386: **Breaking: `Switch` is no longer a factory — write `Switch`, not `Switch()`.**

  Its options parameter was never used. The config ignored `_opts` entirely; the `value` a switch holds arrives at runtime through `node.arguments`, set by the canvas or by `autoHarness`. The factory form existed only to declare an option that nothing read, at the cost of empty parentheses at every use — and next to `And`, `Led` and `Or`, which take none, the rule was "memorise which components happen to be parameterised".

  `Input({ value })` stays a factory, because there the argument does real work — it's how a circuit ships with a starting value. So the rule is now the useful one: parentheses mean you are passing something.

  **Breaking: `Button` is removed.**

  Its documentation promised momentary behaviour — "outputs 1 only while held down, 0 otherwise" — that was never implemented. Its `eval` was character-for-character identical to `Switch`, it had no entry in the canvas node-type map so it rendered _as_ a Switch, no pointer handling existed anywhere in the UI package, and no circuit in the repository used it. A component whose described behaviour cannot be observed is worse than no component: a reset built on it latches instead of pulsing, in a way the docs say is impossible.

  `Switch` covers the same ground. If momentary input is wanted later it should arrive with a renderer that implements it.

  Migration is mechanical: `Switch()` → `Switch`, and `Button` → `Switch`.

### Patch Changes

- Updated dependencies [6081386]
  - @simten/core@0.13.0

## 0.4.0

### Minor Changes

- 5aa06b2: Scaffold snippets for circuit source in the Monaco editor. Typing `circuit` expands the composite skeleton with the circuit name as a linked edit and node names propagating into the `connect` destructure; `circuit-primitive` and `circuit-sequential` cover the `eval` and `state`/`onTick` shapes. Registered automatically by `setupSimtenIntellisense` (disable with `snippets: false`), or directly via the new `registerSimtenSnippets` export. `SIMTEN_SNIPPETS` exposes the definitions.

  Handles and edges stay aligned when a circuit's ports change. Handles sit at a percentage of node height, so adding a port moves every handle on that node — but they animated to their new positions, and React Flow measures handle bounds once, immediately after the DOM updates. It caught them mid-animation and never re-measured, leaving edges routed to coordinates the handles had already left. Handle position is no longer transitioned.

  Nodes no longer overlap when a circuit gains or loses one. Surviving nodes kept positions from the previous layout while new nodes took the current one, so an added node could land exactly on top of an existing one and hide it. Positions now refresh when nodes are purely added or removed; a rename does both, so it still preserves positions. The viewport also refits in that case, since the diagram's extent changes.

### Patch Changes

- Updated dependencies [5aa06b2]
  - @simten/core@0.12.0

## 0.3.5

### Patch Changes

- Updated dependencies [28ae7b0]
  - @simten/core@0.11.0

## 0.3.4

### Patch Changes

- Updated dependencies [cbbd9c3]
  - @simten/core@0.10.0

## 0.3.3

### Patch Changes

- 38dd123: Fix wide (≥31-bit) editor inputs being stuck at 0. The input nodes clamped values to `(1 << Math.min(width, 31)) - 1`, but JavaScript's `<<` is signed 32-bit: `1 << 31` is negative, so `maxValue` went negative and `Math.min(maxValue, value)` forced every entered value to 0. A 32-bit input (e.g. an imported ALU's operands) could never be set to anything but 0, while narrow inputs worked. Now uses `2 ** Math.min(width, 32) - 1`, allowing the full unsigned range up to 2^32-1.
- Updated dependencies [acb4871]
  - @simten/core@0.9.1

## 0.3.2

### Patch Changes

- Updated dependencies [eb6f6cd]
  - @simten/core@0.9.0

## 0.3.1

### Patch Changes

- Updated dependencies [10d77f9]
  - @simten/core@0.8.0

## 0.3.0

### Minor Changes

- 9415cb4: Editor consolidation: the Monaco editor and circuit-compile mechanics that `apps/web` kept in a bespoke component now live in the library.

  **`@simten/ui/monaco`** — `SimtenCodeEditor` gains:

  - an imperative `ref` handle (`getEditor` / `getMonaco` / `getValue` / `setValue`);
  - a monaco-free `diagnostics` prop that renders squiggles (callers never import `monaco-editor` to show errors);
  - `registerSimtenThemes(monaco, { lightBackground? })` plus `SIMTEN_DARK` / `SIMTEN_LIGHT` — the Simten editor themes, previously inlined per-app.

  **`@simten/embed`** — two new hooks:

  - `useCircuitCompiler(source, opts)` — the compile bridge (debounce, `sandbox.compile`, worker-restart retry, error line/col extraction, `library` lookup, keep-last-good, stale-compile cancellation) with no opinion about what to do with the result;
  - `useCompiledCircuit(source, opts)` — source → live simulation, composing `useCircuitCompiler` with `builtFromIR` + `useCircuitSimulator`.

  **Breaking: drops React 18 support.** Both packages now require React 19 (peer narrowed to `^19`). `forwardRef` is gone in favour of React 19's ref-as-prop across all components. Everything on React 19 is unaffected; React 18 consumers should stay on the previous version.

### Patch Changes

- 36ed723: Depend on sibling `@simten/*` packages with a caret range rather than an exact version.

  The workspace deps were declared `workspace:*`, which pnpm rewrites to the **exact** version at publish time — so e.g. published `@simten/embed@0.1.15` pinned `@simten/ui` to exactly `0.1.14`. When a consumer bumped `@simten/ui` ahead (to get a new feature) but kept an older `@simten/embed`, the exact pin forced pnpm to install **two** copies of `@simten/ui`. Two copies don't share module identity, so objects minted by one (a sim from `useCircuitSimulator`) weren't recognized by the other (`CircuitCanvas`), silently breaking rendering.

  Switching to `workspace:^` publishes a caret range, letting a single compatible copy satisfy both packages. No behavior change for anyone already on matching versions.

## 0.2.0

### Minor Changes

- d1888f6: Add `@simten/ui/monaco` — Monaco editor IntelliSense for circuit source.

  Gives typed completions and hovers for the Simten stdlib, plus automatic type acquisition so third-party imports (`react`, `zod`, …) resolve to real types rather than `any`.

  ```bash
  pnpm add @simten/ui @monaco-editor/react
  ```

  ```tsx
  import { SimtenCodeEditor } from "@simten/ui/monaco";

  <SimtenCodeEditor value={source} onChange={setSource} />;
  ```

  Two layers are exported:

  - `SimtenCodeEditor` — Monaco, pre-wired. The default choice.
  - `setupSimtenIntellisense` / `useTypeAcquisition` — headless primitives for consumers that own their own Monaco instance, such as a collaborative editor with a Yjs binding where the source of truth is a `Y.Text` rather than a `value` prop.

  The `@simten/core` type payloads are inlined at build time, so they need no network and work under any bundler. Third-party types are fetched from jsDelivr at runtime by `@typescript/ata`; failures degrade to "no completions", never a broken editor. Pass `typeAcquisition={{ enabled: false }}` to opt out, or `{ typescriptCdn }` to self-host.

  `@monaco-editor/react` and `monaco-editor` are **optional** peer dependencies: only this subpath needs them, so every other `@simten/ui` subpath stays Monaco-free both on disk and in the bundle. Being optional, they are not auto-installed — hence naming `@monaco-editor/react` explicitly in the install command above (`monaco-editor` follows as a peer of it). Existing consumers are unaffected.

  Also corrects the README, which documented `@simten/ui/editor` as exporting an `EditorWorkspace` (it exports simulator state capture/restore helpers) and `@simten/ui/editor/hooks` as providing `useCircuitSimulator` (that entry point is empty; the hook lives in `@simten/embed`).

## 0.1.14

### Patch Changes

- Updated dependencies [40194ac]
  - @simten/core@0.7.0

## 0.1.13

### Patch Changes

- Updated dependencies [2c3a92c]
  - @simten/core@0.6.1

## 0.1.12

### Patch Changes

- Updated dependencies [b441bf9]
  - @simten/core@0.6.0

## 0.1.11

### Patch Changes

- Updated dependencies [d271692]
  - @simten/core@0.5.2

## 0.1.10

### Patch Changes

- 6cb2f13: Expose the shadcn tooltip via a new `@simten/ui/primitives/tooltip` export, and add `cursor-pointer` to the `Button` base so all buttons show the pointer on hover (disabled ones excluded).

## 0.1.9

### Patch Changes

- 62597a1: ClockControls: add optional `pulseRun` prop that pulses the Run button as a first-run hint (used by the editor's empty-state onboarding; off by default for embeds).
- Updated dependencies [62597a1]
  - @simten/core@0.5.1

## 0.1.8

### Patch Changes

- Updated dependencies [dcddcf0]
  - @simten/core@0.5.0

## 0.1.7

### Patch Changes

- b32514c: IMEM node code templates define `main()` instead of `_start()` (the compiler links a crt0 that provides `_start`; the old templates failed with a duplicate-symbol link error). Default simulation speed raised from 5 to 15 ticks/s in the embed viewer.
- Updated dependencies [b32514c]
- Updated dependencies [b32514c]
- Updated dependencies [b32514c]
  - @simten/core@0.4.0

## 0.1.6

### Patch Changes

- Updated dependencies [d51b424]
  - @simten/core@0.3.0

## 0.1.5

### Patch Changes

- Updated dependencies [e87c2a5]
  - @simten/core@0.2.4

## 0.1.4

### Patch Changes

- 3e4aaeb: chore(packaging): declare `engines.node: ">=20"` on all four packages and expose `./package.json` via `exports`

  Two small packaging-hygiene fixes:

  - **Consistent `engines.node`**: `core` and `mcp` already declared `node >=20`; `ui` and `embed` omitted the field. Added it for parity — package managers now warn consistently across all four packages when a consumer is on an older Node.
  - **`./package.json` is now an explicit subpath export**: previously `require('@simten/<pkg>/package.json')` threw `ERR_PACKAGE_PATH_NOT_EXPORTED`, which trips up bundler plugins, version probes, and a few SDK auto-detection tools. Adding `"./package.json": "./package.json"` to each `publishConfig.exports` is the conventional fix.

- 3e4aaeb: build: inline `.ts` source content into sourcemaps (`tsconfig.compilerOptions.inlineSources: true`)

  Previously each `.js.map` referenced `../src/**/*.ts` files that aren't in the published tarball, and `sourcesContent` was empty — so consumers' debuggers could never resolve to actual source. The maps were dead weight. Adding `inlineSources` embeds the source text directly in each map. Tarballs grow ~50% but debuggers now work end-to-end: consumers can step into `@simten/*` code with real line numbers and identifiers.

- Updated dependencies [3e4aaeb]
- Updated dependencies [3e4aaeb]
  - @simten/core@0.2.3

## 0.1.3

### Patch Changes

- Updated dependencies [c7c5e67]
  - @simten/core@0.2.2

## 0.1.2

### Patch Changes

- Updated dependencies [2649b7c]
  - @simten/core@0.2.1

## 0.1.1

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @simten/core@0.2.0
