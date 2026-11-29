import { describe, expect, it } from "vitest";
import * as dm from "../src/engine/dmath";

/** The same pseudo-random inputs on every machine. */
function inputs(n: number, scale: number, offset = 0): number[] {
  let seed = 20261127;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    out.push((seed / 4294967296 - offset) * scale);
  }
  return out;
}

/** FNV-1a over the exact bits of each value. */
function bitsHash(values: number[]): string {
  const v = new DataView(new ArrayBuffer(8));
  let h = 0x811c9dc5;
  for (const x of values) {
    v.setFloat64(0, x);
    h = Math.imul(h ^ v.getUint32(0), 16777619) >>> 0;
    h = Math.imul(h ^ v.getUint32(4), 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Within a few units in the last place of the reference (or a tiny absolute error near zero). */
function close(got: number, want: number, ulps = 4): boolean {
  if (Number.isNaN(want)) return Number.isNaN(got);
  if (!Number.isFinite(want)) return got === want;
  return Math.abs(got - want) <= Math.max(Math.abs(want) * ulps * Number.EPSILON, 1e-300);
}

const angles = inputs(4000, 200, 0.5); // -100..100 rad
const units = inputs(4000, 2, 0.5); // -1..1
const coords = inputs(4000, 120, 0.5); // board-sized differences
const positives = inputs(4000, 60).map((x) => x + 1e-3);
const exps = inputs(4000, 4, 0.5); // -2..2

describe("deterministic maths (src/engine/dmath.ts)", () => {
  it("is as accurate as Math's own versions", () => {
    for (const x of angles) {
      expect(close(dm.sin(x), Math.sin(x)) || Math.abs(dm.sin(x) - Math.sin(x)) < 1e-15).toBe(true);
      expect(close(dm.cos(x), Math.cos(x)) || Math.abs(dm.cos(x) - Math.cos(x)) < 1e-15).toBe(true);
      expect(close(dm.atan(x), Math.atan(x))).toBe(true);
    }
    for (let i = 0; i + 1 < coords.length; i++) {
      const [y, x] = [coords[i]!, coords[i + 1]!];
      expect(close(dm.atan2(y, x), Math.atan2(y, x))).toBe(true);
      expect(close(dm.hypot(x, y), Math.hypot(x, y))).toBe(true);
    }
    for (const x of units) expect(Math.abs(dm.acos(x) - Math.acos(x))).toBeLessThan(1e-14);
    for (let i = 0; i < positives.length; i++) {
      const [x, y] = [positives[i]!, exps[i]!];
      expect(close(dm.log(x), Math.log(x)) || Math.abs(dm.log(x) - Math.log(x)) < 1e-15).toBe(true);
      expect(close(dm.exp(y * 3), Math.exp(y * 3))).toBe(true);
      expect(close(dm.pow(x, y), Math.pow(x, y), 64)).toBe(true);
    }
  });

  it("gets the special values right", () => {
    expect(dm.sin(0)).toBe(0);
    expect(dm.cos(0)).toBe(1);
    expect(dm.atan2(0, 1)).toBe(0);
    expect(dm.atan2(0, -1)).toBe(Math.PI);
    expect(dm.atan2(-0, -1)).toBe(-Math.PI);
    expect(dm.atan2(1, 0)).toBe(Math.PI / 2);
    expect(dm.atan2(-1, 0)).toBe(-Math.PI / 2);
    expect(Object.is(dm.atan2(-0, 1), -0)).toBe(true);
    expect(dm.acos(1)).toBe(0);
    expect(dm.acos(-1)).toBe(Math.PI);
    expect(dm.acos(2)).toBeNaN();
    expect(dm.pow(5, 0)).toBe(1);
    expect(dm.pow(5, 1)).toBe(5);
    expect(dm.pow(5, 2)).toBe(25);
    expect(dm.pow(0, 3)).toBe(0);
    expect(dm.pow(-2, 0.5)).toBeNaN();
    expect(dm.log(1)).toBe(0);
    expect(dm.log(0)).toBe(-Infinity);
    expect(dm.exp(0)).toBe(1);
    expect(dm.hypot(3, 4)).toBe(5);
  });

  it("gives the very same bits as ever (any change here changes online games: bump the protocol)", () => {
    const pins = {
      sin: bitsHash(angles.map(dm.sin)),
      cos: bitsHash(angles.map(dm.cos)),
      atan2: bitsHash(coords.map((y, i) => dm.atan2(y, coords[(i + 1) % coords.length]!))),
      acos: bitsHash(units.map(dm.acos)),
      hypot: bitsHash(coords.map((y, i) => dm.hypot(y, coords[(i + 7) % coords.length]!))),
      pow: bitsHash(positives.map((x, i) => dm.pow(x, exps[i]!))),
    };
    expect(pins).toEqual(PINS);
  });

  it("is what the engine uses: no Math.sin, cos, atan2, pow... in src/engine", () => {
    const banned = /Math\.(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log1p|log2|log10|pow|hypot|cbrt)\(|[\w)\]]\s*\*\*\s*[-\w(.]/;
    // Every engine source file, as text (Vite's glob import).
    const sources = import.meta.glob("../src/engine/**/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    const offenders: string[] = [];
    for (const [path, text] of Object.entries(sources)) {
      if (path.endsWith("/dmath.ts")) continue;
      text.split("\n").forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, "").replace(/^\s*\*.*$/, "").replace(/\/\*.*?\*\//g, "").replace(/\/\*.*$/, "");
        if (banned.test(code)) offenders.push(`${path}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});

const PINS = { sin: "25c46558", cos: "2e36edaf", atan2: "fa0f3e30", acos: "af8f23f2", hypot: "c849ddc5", pow: "0b11158d" };
