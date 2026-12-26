import type { EdgeTypes, NodeTypes } from '@xyflow/react';
import type { ReactNode } from 'react';
import type { NodeData } from '../nodes';
import {
  ConsoleNode,
  InputNode,
  LogicGateNode,
  NicFifoNode,
  NumericInputNode,
  OutputNode,
  PaletteDisplayNode,
  RAMNode,
  RasterDisplayNode,
  RegisterNode,
  ROMNode,
  RV32IInstrMemNode,
  ScreenNode,
  UartTxNode,
} from '../nodes';
import { withTrace } from './trace';
import { WireEdge } from './WireEdge';

/** A node component: it draws from its data, on a canvas or as a picture. */
type Part = (props: { data: NodeData; selected?: boolean }) => ReactNode;

/**
 * Default node type map — all rich components, no fallbacks.
 */
const PART_COMPONENTS: Record<string, Part> = {
  inputNode: InputNode,
  numericInputNode: NumericInputNode,
  outputNode: OutputNode,
  logicGateNode: LogicGateNode,
  registerNode: RegisterNode,
  ramNode: RAMNode,
  romNode: ROMNode,
  rv32iInstrMemNode: RV32IInstrMemNode,
  consoleNode: ConsoleNode,
  uartTxNode: UartTxNode,
  nicFifoNode: NicFifoNode,
  screenNode: ScreenNode,
  rasterDisplayNode: RasterDisplayNode,
  paletteDisplayNode: PaletteDisplayNode,
};

export const PARTS: NodeTypes = PART_COMPONENTS;

/** The component that draws nodes of `type`, for a picture of one (`NodePicture`). */
export function partComponent(type: string): Part | undefined {
  return PART_COMPONENTS[type];
}

/** The nodes as the canvas draws them: each fades when a trace leaves it out (`trace.tsx`). */
export const NODE_TYPES: NodeTypes = withTrace(PARTS);

/** Wires, coloured by their value. */
export const EDGE_TYPES: EdgeTypes = {
  wire: WireEdge,
};
