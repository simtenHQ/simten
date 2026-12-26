/**
 * Circuit definitions for the "Snake in Hardware" blog post.
 *
 * Each circuit builds toward the final Snake game, from framebuffers
 * and address computation to direction decoding, movement, phased
 * operations, collision detection, and the full Snake circuit.
 */

import { circuit } from '@simten/core';
import {
  Adder,
  And,
  BitSlice,
  Comparator,
  Concat,
  Constant,
  DualPortRAM,
  HexDisplay,
  Input,
  Led,
  LeftShifter,
  Mux,
  Register,
  Screen,
  Slice,
  Switch,
} from '@simten/core/std';
import type { BlogCircuit } from '../types';

// ── Module-level circuit definitions ──

const SimpleFramebuffer = circuit('SimpleFramebuffer', {
  nodes: {
    ram: DualPortRAM(),
    screen: Screen(),
    addr: Input(),
    data_in: Input(),
    we: Switch,
    readback: HexDisplay(),
    // Screen scans a 16-bit address space; this RAM holds 256 bytes.
    screenAddr: BitSlice({ low: 0, high: 7, width: 16 }),
  },
  connect: ({ nodes: { ram, screen, addr, data_in, we, readback, screenAddr } }) => [
    screen.addrB.to(screenAddr.in),
    screenAddr.out.to(ram.addrB),
    ram.outB.to(screen.dataIn),
    addr.out.to(ram.addrA),
    data_in.out.to(ram.dataA),
    we.out.to(ram.weA),
    ram.outA.to(readback.in),
  ],
});

// Y << 3 as the wiring it is in hardware: Y's low five bits moved up three
// places, three zeros below. No gates, so opening y8 shows only wires.
const CoordToPixel = circuit('CoordToPixel', {
  nodes: {
    x: Input({ value: 3 }),
    y: Input({ value: 2 }),
    yLow: Slice({ inWidth: 8, offset: 0, width: 5 }),
    zeros: Constant({ width: 3, value: 0 }),
    y8: Concat({ hiWidth: 5, loWidth: 3 }),
    addr: Adder(),
    result: HexDisplay(),
  },
  connect: ({ nodes: { x, y, yLow, zeros, y8, addr, result } }) => [
    y.out.to(yLow.in),
    yLow.out.to(y8.high),
    zeros.out.to(y8.low),
    y8.out.to(addr.a),
    x.out.to(addr.b),
    addr.sum.to(result.in),
  ],
});

const DirectionDecoder = circuit('DirectionDecoder', {
  nodes: {
    keyCode: Input({ value: 77 }),
    upCode: Constant({ value: 72, width: 8 }),
    downCode: Constant({ value: 80, width: 8 }),
    leftCode: Constant({ value: 75, width: 8 }),
    rightCode: Constant({ value: 77, width: 8 }),
    zero: Constant({ value: 0 }),
    one: Constant({ value: 1 }),
    minus1: Constant({ value: 255, width: 8 }),
    isUp: Comparator(),
    isDown: Comparator(),
    isLeft: Comparator(),
    isRight: Comparator(),
    deltaXTemp: Mux({ width: 8 }),
    deltaX: Mux({ width: 8 }),
    deltaYTemp: Mux({ width: 8 }),
    deltaY: Mux({ width: 8 }),
    displayDX: HexDisplay(),
    displayDY: HexDisplay(),
  },
  connect: ({
    nodes: {
      keyCode,
      upCode,
      downCode,
      leftCode,
      rightCode,
      zero,
      one,
      minus1,
      isUp,
      isDown,
      isLeft,
      isRight,
      deltaXTemp,
      deltaX,
      deltaYTemp,
      deltaY,
      displayDX,
      displayDY,
    },
  }) => [
    keyCode.out.to(isUp.a, isDown.a, isLeft.a, isRight.a),
    upCode.out.to(isUp.b),
    downCode.out.to(isDown.b),
    leftCode.out.to(isLeft.b),
    rightCode.out.to(isRight.b),
    zero.out.to(deltaXTemp.in0, deltaYTemp.in0),
    minus1.out.to(deltaXTemp.in1, deltaYTemp.in1),
    isLeft.eq.to(deltaXTemp.sel),
    deltaXTemp.out.to(deltaX.in0),
    one.out.to(deltaX.in1, deltaY.in1),
    isRight.eq.to(deltaX.sel),
    isUp.eq.to(deltaYTemp.sel),
    deltaYTemp.out.to(deltaY.in0),
    isDown.eq.to(deltaY.sel),
    deltaX.out.to(displayDX.in),
    deltaY.out.to(displayDY.in),
  ],
});

const PixelMover = circuit('PixelMover', {
  nodes: {
    ram: DualPortRAM(),
    screen: Screen(),
    keyboard: Input({ value: 77 }),
    headX: Register({ value: 4 }),
    headY: Register({ value: 4 }),
    upCode: Constant({ value: 72, width: 8 }),
    downCode: Constant({ value: 80, width: 8 }),
    leftCode: Constant({ value: 75, width: 8 }),
    rightCode: Constant({ value: 77, width: 8 }),
    zero: Constant({ value: 0 }),
    one: Constant({ value: 1 }),
    minus1: Constant({ value: 255, width: 8 }),
    isUp: Comparator(),
    isDown: Comparator(),
    isLeft: Comparator(),
    isRight: Comparator(),
    deltaXTemp: Mux({ width: 8 }),
    deltaX: Mux({ width: 8 }),
    deltaYTemp: Mux({ width: 8 }),
    deltaY: Mux({ width: 8 }),
    nextX: Adder(),
    nextY: Adder(),
    wrapX: BitSlice({ low: 0, high: 2 }),
    wrapY: BitSlice({ low: 0, high: 2 }),
    // Screen scans a 16-bit address space; this RAM holds 256 bytes.
    screenAddr: BitSlice({ low: 0, high: 7, width: 16 }),
    enable: Switch,
    shiftAmt: Constant({ value: 3, width: 8 }),
    y8: LeftShifter(),
    pixelAddr: Adder(),
    displayX: HexDisplay(),
    displayY: HexDisplay(),
  },
  connect: ({
    nodes: {
      ram,
      screen,
      keyboard,
      headX,
      headY,
      upCode,
      downCode,
      leftCode,
      rightCode,
      zero,
      one,
      minus1,
      isUp,
      isDown,
      isLeft,
      isRight,
      deltaXTemp,
      deltaX,
      deltaYTemp,
      deltaY,
      nextX,
      nextY,
      wrapX,
      wrapY,
      screenAddr,
      enable,
      shiftAmt,
      y8,
      pixelAddr,
      displayX,
      displayY,
    },
  }) => [
    screen.addrB.to(screenAddr.in),
    screenAddr.out.to(ram.addrB),
    ram.outB.to(screen.dataIn),
    keyboard.out.to(isUp.a, isDown.a, isLeft.a, isRight.a),
    upCode.out.to(isUp.b),
    downCode.out.to(isDown.b),
    leftCode.out.to(isLeft.b),
    rightCode.out.to(isRight.b),
    zero.out.to(deltaXTemp.in0, deltaYTemp.in0),
    minus1.out.to(deltaXTemp.in1, deltaYTemp.in1),
    isLeft.eq.to(deltaXTemp.sel),
    deltaXTemp.out.to(deltaX.in0),
    one.out.to(deltaX.in1, deltaY.in1, ram.dataA),
    isRight.eq.to(deltaX.sel),
    isUp.eq.to(deltaYTemp.sel),
    deltaYTemp.out.to(deltaY.in0),
    isDown.eq.to(deltaY.sel),
    headX.q.to(nextX.a),
    deltaX.out.to(nextX.b),
    headY.q.to(nextY.a),
    deltaY.out.to(nextY.b),
    nextX.sum.to(wrapX.in),
    nextY.sum.to(wrapY.in),
    wrapX.out.to(headX.data, pixelAddr.b, displayX.in),
    wrapY.out.to(headY.data, y8.value, displayY.in),
    enable.out.to(headX.we, headY.we, ram.weA),
    shiftAmt.out.to(y8.shift),
    y8.result.to(pixelAddr.a),
    pixelAddr.sum.to(ram.addrA),
  ],
});

const PhaseDemo = circuit('PhaseDemo', {
  nodes: {
    phase: Register({ value: 0 }),
    one: Constant({ value: 1 }),
    zero: Constant({ value: 0 }),
    two: Constant({ value: 2, width: 8 }),
    three: Constant({ value: 3, width: 8 }),
    phaseInc: Adder(),
    phaseWrap: BitSlice({ low: 0, high: 1 }),
    enable: Switch,
    isPhase0: Comparator(),
    isPhase1: Comparator(),
    isPhase2: Comparator(),
    isPhase3: Comparator(),
    led0: Led,
    led1: Led,
    led2: Led,
    led3: Led,
    display: HexDisplay(),
  },
  connect: ({
    nodes: {
      phase,
      one,
      zero,
      two,
      three,
      phaseInc,
      phaseWrap,
      enable,
      isPhase0,
      isPhase1,
      isPhase2,
      isPhase3,
      led0,
      led1,
      led2,
      led3,
      display,
    },
  }) => [
    phase.q.to(phaseInc.a, isPhase0.a, isPhase1.a, isPhase2.a, isPhase3.a, display.in),
    one.out.to(phaseInc.b, isPhase1.b),
    phaseInc.sum.to(phaseWrap.in),
    phaseWrap.out.to(phase.data),
    enable.out.to(phase.we),
    zero.out.to(isPhase0.b),
    two.out.to(isPhase2.b),
    three.out.to(isPhase3.b),
    isPhase0.eq.to(led0.in),
    isPhase1.eq.to(led1.in),
    isPhase2.eq.to(led2.in),
    isPhase3.eq.to(led3.in),
  ],
});

const CollisionDetector = circuit('CollisionDetector', {
  nodes: {
    headX: Input({ value: 3 }),
    headY: Input({ value: 5 }),
    foodX: Input({ value: 3 }),
    foodY: Input({ value: 5 }),
    matchX: Comparator(),
    matchY: Comparator(),
    collision: And,
    collisionLed: Led,
    zero: Constant({ value: 0 }),
    one: Constant({ value: 1 }),
    growMux: Mux(),
    growDisplay: HexDisplay(),
  },
  connect: ({
    nodes: {
      headX,
      headY,
      foodX,
      foodY,
      matchX,
      matchY,
      collision,
      collisionLed,
      zero,
      one,
      growMux,
      growDisplay,
    },
  }) => [
    headX.out.to(matchX.a),
    foodX.out.to(matchX.b),
    headY.out.to(matchY.a),
    foodY.out.to(matchY.b),
    matchX.eq.to(collision.a),
    matchY.eq.to(collision.b),
    collision.out.to(collisionLed.in, growMux.sel),
    zero.out.to(growMux.in0),
    one.out.to(growMux.in1),
    growMux.out.to(growDisplay.in),
  ],
});

// The full Snake game circuit is the canonical, hardware-verified copy from
// @simten/core/examples, the same circuit the ULX3S FPGA project synthesizes.
// Drift between the copies in this repo is pinned by
// hardware/ulx3s/projects/snake/parity-check.ts.
export { Snake } from '@simten/core/examples';

export const SNAKE_CIRCUITS: Record<string, BlogCircuit> = {
  simpleFramebuffer: {
    name: 'Simple Framebuffer',
    description:
      'DualPortRAM as a screen framebuffer. Port A reads/writes data, port B is used by the Screen to display pixels.',
    circuit: SimpleFramebuffer,
  },

  coordToPixel: {
    name: 'Coordinate to Pixel Address',
    description:
      'Converts (X, Y) coordinates to a linear pixel address using (Y << 3) + X. A left shift by 3 is just wiring in real hardware, costing zero gates.',
    circuit: CoordToPixel,
  },

  directionDecoder: {
    name: 'Direction Decoder',
    description:
      'Decodes keyboard scan codes into deltaX/deltaY movement values using Comparators and a Mux tree.',
    circuit: DirectionDecoder,
  },

  pixelMover: {
    name: 'Pixel Mover',
    description:
      'Position registers with delta addition and BitSlice wraparound, drawing the result to a Screen via DualPortRAM.',
    circuit: PixelMover,
  },

  phaseDemo: {
    name: '4-Phase Counter',
    description:
      'A 2-bit counter cycling through phases 0-3, with LED indicators showing the active phase.',
    circuit: PhaseDemo,
  },

  collisionDetector: {
    name: 'Collision Detector',
    description:
      'Compares head and food X/Y coordinates to detect collision, outputting a grow signal when they match.',
    circuit: CollisionDetector,
  },
};
