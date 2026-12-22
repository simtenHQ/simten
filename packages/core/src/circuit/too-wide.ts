/**
 * What a wire from a wider output into a narrower input says, wherever it's
 * caught: the compiler's check and the canvas's refusal share this wording.
 */
export function tooWide(source: string, target: string, from: number, to: number): string {
  const fix = to === 1 ? 'Wire it a single bit.' : `Wire it the ${to} bits it needs.`;
  return `${source} is ${from} bits wide, but ${target} takes ${to}. ${fix}`;
}
