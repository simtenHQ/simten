/** What is known without running anything: constant folding and how many bits a value can need. */

import { type JsConst, type Kind, no, type Val } from './types.js';

export const bitLength = (n: number) => (n <= 0 ? 0 : Math.floor(Math.log2(n)) + 1);
export const constW = (v: JsConst): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffffff
    ? bitLength(v)
    : typeof v === 'boolean'
      ? 1
      : undefined;
export const valW = (v: Val): number | undefined =>
  v.c ? constW(v.v) : v.k === 'bool' ? 1 : v.k === 'u32' ? (v.w ?? 32) : v.w;

/** Math functions whose result depends only on their arguments, folded when those are constant. */
export const PURE_MATH = new Set([
  'abs',
  'acos',
  'acosh',
  'asin',
  'asinh',
  'atan',
  'atan2',
  'atanh',
  'cbrt',
  'ceil',
  'clz32',
  'cos',
  'cosh',
  'exp',
  'expm1',
  'floor',
  'fround',
  'hypot',
  'imul',
  'log',
  'log10',
  'log1p',
  'log2',
  'max',
  'min',
  'pow',
  'round',
  'sign',
  'sin',
  'sinh',
  'sqrt',
  'tan',
  'tanh',
  'trunc',
]);

/** Bits known to bound a bitwise result: `x & 0xff` fits 8, `x >>> 0` fits 32. */
export function bitwiseWidth(op: string, a: Val, b: Val): number | undefined {
  const wa = valW(a);
  const wb = valW(b);
  // The operators work on signed 32-bit values, so a 32-bit operand may come
  // out negative: only '>>>' gives an unsigned 32-bit result.
  const below31 = (x: number | undefined) => (x !== undefined && x < 32 ? x : undefined);
  const na = below31(wa);
  const nb = below31(wb);
  let w: number | undefined;
  if (op === '&') w = na !== undefined && nb !== undefined ? Math.min(na, nb) : (na ?? nb);
  else if ((op === '|' || op === '^') && na !== undefined && nb !== undefined) w = Math.max(na, nb);
  else if (op === '>>>') w = b.c && typeof b.v === 'number' ? 32 - (b.v & 31) : 32;
  else if (op === '>>') w = na;
  return w;
}

export function constKind(v: JsConst): Kind | 'other' {
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'number') return 'f64';
  return 'other';
}

export function foldBinary(op: string, a: JsConst, b: JsConst): JsConst {
  const x = a as number;
  const y = b as number;
  switch (op) {
    case '+':
      return (a as string) + (b as string);
    case '-':
      return x - y;
    case '*':
      return x * y;
    case '/':
      return x / y;
    case '%':
      return x % y;
    case '**':
      return x ** y;
    case '&':
      return x & y;
    case '|':
      return x | y;
    case '^':
      return x ^ y;
    case '<<':
      return x << y;
    case '>>':
      return x >> y;
    case '>>>':
      return x >>> y;
    case '<':
      return x < y;
    case '>':
      return x > y;
    case '<=':
      return x <= y;
    case '>=':
      return x >= y;
    case '===':
      return a === b;
    case '!==':
      return a !== b;
    case '==':
      return a === b || (typeof a !== typeof b && Number(a) === Number(b));
    case '!=':
      return !(a === b || (typeof a !== typeof b && Number(a) === Number(b)));
    default:
      return no(`fold ${op}`);
  }
}
