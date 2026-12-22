import { BaseNode, type PortConfig } from './BaseNode';
import { GateShape } from './GateShape';
import { isShapedGate } from './gate-shapes';
import type { NodeData } from './NodeData';
import { opening } from './OpenButton';

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

/** Circuits with a short face of their own. */
const SYMBOLS: Record<string, string> = { DFlipFlop: 'D', Register: 'REG', RAM: 'RAM' };

/**
 * What a component says on its face.
 *
 * Slices print the bits they take rather than their name and width. A row of
 * boxes reading `BitSlice(4)` says nothing about which bits each one carries,
 * and the number is the *input* width, so a one-bit slice of a four-bit bus
 * announced itself as 4. `[3:1]` is what Verilog calls the same thing, and it
 * sits under a node name that already says why the slice exists.
 */
function formatComponentLabel(ref: string, args?: Record<string, unknown>): string {
  // A splitter or combiner registers one primitive per width (`Splitter_4w`);
  // its face says what the player wrote, `Splitter(4)`.
  const componentRef = ref.replace(/^(Splitter|Combiner)_\d+w$/, '$1');
  if (!args || Object.keys(args).length === 0) return componentRef;

  if (componentRef === 'BitSlice') {
    const low = num(args.low) ?? 0;
    const high = num(args.high) ?? low;
    return high === low ? `[${low}]` : `[${high}:${low}]`;
  }

  // `Slice` is the importer's shape: an offset and a width rather than a range.
  if (componentRef === 'Slice') {
    const offset = num(args.offset) ?? 0;
    const width = num(args.width) ?? 1;
    const high = offset + width - 1;
    return high === offset ? `[${offset}]` : `[${high}:${offset}]`;
  }

  const width = args.width ?? args.input_count;
  if (width !== undefined) return `${componentRef}(${width})`;
  return componentRef;
}

interface LogicGateNodeProps {
  data: NodeData;
  selected?: boolean;
}

export function LogicGateNode({ data, selected }: LogicGateNodeProps) {
  const inputPorts: PortConfig[] = data.inputNames.map((name, index) => ({
    name,
    index,
    type: 'input',
  }));

  const outputPorts: PortConfig[] = data.outputNames.map((name, index) => ({
    name,
    index,
    // No value: a gate's pins don't show it (the wires out of it do), and a
    // pin stuck at 0 would read grey while the gate outputs 1.
    type: 'output',
  }));

  const opens = opening(data);

  if (isShapedGate(data.componentRef)) {
    const size = num(data.arguments?.width) ?? num(data.arguments?.input_count);
    return (
      <GateShape
        componentRef={data.componentRef}
        label={data.label}
        size={size}
        inputPorts={inputPorts}
        outputPorts={outputPorts}
        selected={selected}
        showPortLabels={data.showPortLabels}
        opens={opens}
      />
    );
  }

  const symbol =
    SYMBOLS[data.componentRef] ?? formatComponentLabel(data.componentRef, data.arguments);
  // A node named after its component, like a circuit drawn with its ports, says it once.
  const name = data.label !== data.componentRef ? data.label : undefined;

  return (
    <BaseNode
      inputPorts={inputPorts}
      outputPorts={outputPorts}
      selected={selected}
      className="min-w-[60px]"
      showPortLabels={data.showPortLabels}
      opens={opens}
    >
      {opens ? (
        // A node that opens is titled by what it is, with its name in the circuit under it.
        <div className="flex flex-col items-center">
          <div className="text-xs font-semibold text-[var(--embed-text-primary)]">{symbol}</div>
          {name && <div className="text-[10px] text-[var(--embed-text-secondary)]">{name}</div>}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-1">
          {name && (
            <div className="text-xs font-medium text-[var(--embed-text-secondary)]">{name}</div>
          )}
          <div className="rounded-md bg-[var(--embed-bg-tertiary)] px-3 py-2 text-xs font-semibold text-[var(--embed-text-primary)]">
            {symbol}
          </div>
        </div>
      )}
    </BaseNode>
  );
}
