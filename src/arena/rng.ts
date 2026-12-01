/** Deterministische toevalsgenerator (mulberry32), zodat runs herhaalbaar zijn. */
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function deriveSeed(...parts: number[]): number {
  let h = 2166136261;
  for (const p of parts) {
    h ^= p >>> 0;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function jitter(rng: Rng, base: number, spread: number, decimals = 2): number {
  const n = base + (rng() * 2 - 1) * spread;
  const f = 10 ** decimals;
  return Math.round(Math.max(0, n) * f) / f;
}

export function pick<T>(rng: Rng, items: T[]): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))]!;
}
