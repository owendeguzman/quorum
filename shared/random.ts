/**
 * A small seeded random number generator (mulberry32). The same seed always gives the same numbers,
 * so the server, every browser and the tests all generate exactly the same office week without
 * having to send it over the network.
 */
export function seeded(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    // mulberry32: step the state by a fixed odd constant, then scramble its bits. `>>> 0` keeps it a
    // 32-bit unsigned integer, and dividing by 2^32 turns the result into a number in [0, 1).
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  return {
    /** A number from 0 (inclusive) to 1 (exclusive). */
    next,
    /** True with the given probability, e.g. chance(0.2) is true about one time in five. */
    chance: (probability: number) => next() < probability,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
    /** A whole number from min to max, both included. */
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
  };
}

export type Random = ReturnType<typeof seeded>;
