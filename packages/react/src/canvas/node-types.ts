import type { EdgeTypes, NodeTypes } from '@xyflow/react';

import {
  ConsoleNode,
  EthFrameInputNode,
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

/**
 * Default node type map — all rich components, no fallbacks.
 */
export const PARTS: NodeTypes = {
  inputNode: InputNode,
  numericInputNode: NumericInputNode,
  outputNode: OutputNode,
  logicGateNode: LogicGateNode,
  registerNode: RegisterNode,
  ramNode: RAMNode,
  romNode: ROMNode,
  rv32iInstrMemNode: RV32IInstrMemNode,
  ethFrameInputNode: EthFrameInputNode,
  consoleNode: ConsoleNode,
  uartTxNode: UartTxNode,
  nicFifoNode: NicFifoNode,
  screenNode: ScreenNode,
  rasterDisplayNode: RasterDisplayNode,
  paletteDisplayNode: PaletteDisplayNode,
};

/** The parts as the canvas draws them: each fades when a trace leaves it out (`trace.tsx`). */
export const NODE_TYPES: NodeTypes = withTrace(PARTS);

/** Wires, coloured by their value. */
export const EDGE_TYPES: EdgeTypes = {
  wire: WireEdge,
};
