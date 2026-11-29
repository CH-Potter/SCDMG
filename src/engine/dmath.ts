// Deterministic maths for the engine. ECMAScript lets Math.sin, cos, atan2, acos, pow, hypot and
// friends be "implementation-approximated", and engines really do differ in the last bit: Chrome 156
// and Node 22 (both V8!) disagree on sin, cos, atan2, acos and pow, and Firefox differs again. Online
// play runs the same game in both players' browsers in lockstep, so one differing bit in a model's
// position desyncs the game a few moves later (sim/browser.mjs checks this in real browsers).
//
// These versions use only + - * / and Math.sqrt / floor / abs, which IEEE 754 and ECMAScript define
// exactly (JavaScript never fuses a multiply-add or keeps extra precision), so every engine gets the
// very same bits. The algorithms and coefficients are fdlibm's (as in musl libc); they are accurate
// to about one unit in the last place, which is plenty for a tabletop game. tests/dmath.test.ts pins
// their outputs bit for bit, and a test keeps the engine from calling Math's versions.

/** sin(x) for |x| ≤ π/4. */
function kSin(x: number): number {
  const z = x * x;
  const w = z * z;
  const r = 8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4 + z * 2.75573137070700676789e-6) + z * w * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10);
  return x + z * x * (-1.66666666666666324348e-1 + z * r);
}

/** cos(x) for |x| ≤ π/4. */
function kCos(x: number): number {
  const z = x * x;
  const w = z * z;
  const r =
    z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * 2.48015872894767294178e-5)) +
    w * w * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 + z * -1.13596475577881948265e-11));
  const hz = 0.5 * z;
  const one = 1 - hz;
  return one + (1 - one - hz + z * r);
}

const INV_PIO2 = 6.36619772367581382433e-1;
// π/2 in three parts of 33 bits: n * part is exact for the angles a game sees (|n| < 2^20).
const PIO2_1 = 1.57079632673412561417;
const PIO2_2 = 6.0771005063039659766e-11;
const PIO2_3 = 2.0222662487111664558e-21;

/** x - n·π/2, with n the nearest quadrant. */
function reduce(x: number): [number, number] {
  const n = Math.floor(x * INV_PIO2 + 0.5);
  return [x - n * PIO2_1 - n * PIO2_2 - n * PIO2_3, n];
}

export function sin(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  if (Math.abs(x) <= 0.7853981633974483) return kSin(x);
  const [r, n] = reduce(x);
  switch (n & 3) {
    case 0:
      return kSin(r);
    case 1:
      return kCos(r);
    case 2:
      return -kSin(r);
    default:
      return -kCos(r);
  }
}

export function cos(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  if (Math.abs(x) <= 0.7853981633974483) return kCos(x);
  const [r, n] = reduce(x);
  switch (n & 3) {
    case 0:
      return kCos(r);
    case 1:
      return -kSin(r);
    case 2:
      return -kCos(r);
    default:
      return kSin(r);
  }
}

const ATAN_HI = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.570796326794896558];
const ATAN_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [
  3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.1111110405462355788e-1, 9.09088713343650656196e-2,
  -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2, 4.97687799461593236017e-2, -3.6531572744216915527e-2,
  1.62858201153657823623e-2,
] as const;

export function atan(x: number): number {
  if (Number.isNaN(x)) return NaN;
  const neg = x < 0;
  let a = Math.abs(x);
  if (a >= 7.37869762948382064640e19) return neg ? -1.5707963267948966 : 1.5707963267948966; // 2^66
  let id = -1;
  if (a < 0.4375) {
    if (a < 7.450580596923828e-9) return x; // 2^-27: atan(x) = x to double precision
  } else if (a < 1.1875) {
    if (a < 0.6875) {
      id = 0;
      a = (2 * a - 1) / (2 + a);
    } else {
      id = 1;
      a = (a - 1) / (a + 1);
    }
  } else if (a < 2.4375) {
    id = 2;
    a = (a - 1.5) / (1 + 1.5 * a);
  } else {
    id = 3;
    a = -1 / a;
  }
  const z = a * a;
  const w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  if (id < 0) return neg ? -(a - a * (s1 + s2)) : a - a * (s1 + s2);
  const r = ATAN_HI[id]! - (a * (s1 + s2) - ATAN_LO[id]! - a);
  return neg ? -r : r;
}

const PI = 3.141592653589793116;
const PI_LO = 1.2246467991473531772e-16;

/** The angle of the point (x, y) from the x axis, in (-π, π], like Math.atan2. */
export function atan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  const yNeg = y < 0 || Object.is(y, -0);
  if (y === 0) {
    if (x > 0 || Object.is(x, 0)) return y; // ±0
    return yNeg ? -PI : PI;
  }
  if (x === 0) return yNeg ? -PI / 2 : PI / 2;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Math.atan2(y, x); // exact special values (±0, ±π/4, ±π/2...)
  const z = atan(Math.abs(y / x));
  if (x > 0) return yNeg ? -z : z;
  return yNeg ? z - PI_LO - PI : PI - (z - PI_LO);
}

/** acos(x) for x in [-1, 1] (NaN outside). */
export function acos(x: number): number {
  if (!(x >= -1 && x <= 1)) return NaN;
  return atan2(Math.sqrt((1 - x) * (1 + x)), x);
}

/** The length of (x, y). */
export function hypot(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

// ---------------------------------------------------------------- exp, log and pow

const bits = new DataView(new ArrayBuffer(8));

/** 2^k as a double, built from its bits (k in the normal range). */
function pow2(k: number): number {
  if (k > 1023) return Infinity;
  if (k < -1022) return pow2(k + 1000) * pow2(-1000);
  bits.setUint32(0, (k + 1023) << 20);
  bits.setUint32(4, 0);
  return bits.getFloat64(0);
}

const LN2_HI = 6.9314718036912381649e-1;
const LN2_LO = 1.90821492927058770002e-10;

export function exp(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x > 709.782712893384) return Infinity;
  if (x < -745.1332191019411) return 0;
  const k = Math.floor(x * 1.442695040888963387 + 0.5);
  const hi = x - k * LN2_HI;
  const lo = k * LN2_LO;
  const r = hi - lo;
  const rr = r * r;
  const c = r - rr * (1.66666666666666019037e-1 + rr * (-2.77777777770155933842e-3 + rr * (6.61375632143793436117e-5 + rr * (-1.6533902205465251539e-6 + rr * 4.13813679705723846039e-8))));
  const y = 1 + ((r * c) / (2 - c) - lo + hi);
  return k === 0 ? y : y * pow2(k);
}

/** Natural log of x > 0 (NaN below zero, -Infinity at zero). */
export function log(x: number): number {
  if (Number.isNaN(x) || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let k = 0;
  if (x < 2.2250738585072014e-308) {
    x *= 18014398509481984; // 2^54: lift subnormals into the normal range
    k = -54;
  }
  bits.setFloat64(0, x);
  let hx = bits.getUint32(0);
  // Scale the mantissa into [√2/2, √2): f = m - 1 is then small, where the series converges fast.
  hx += 0x3ff00000 - 0x3fe6a09e;
  k += (hx >>> 20) - 0x3ff;
  hx = (hx & 0x000fffff) + 0x3fe6a09e;
  bits.setUint32(0, hx);
  const f = bits.getFloat64(0) - 1;
  const hfsq = 0.5 * f * f;
  const s = f / (2 + f);
  const z = s * s;
  const w = z * z;
  const t1 = w * (3.999999999940941908e-1 + w * (2.222219843214978396e-1 + w * 1.531383769920937332e-1));
  const t2 = z * (6.666666666666735130e-1 + w * (2.857142874366239149e-1 + w * (1.818357216161805012e-1 + w * 1.479819860511658591e-1)));
  const R = t2 + t1;
  return s * (hfsq + R) + k * LN2_LO - hfsq + f + k * LN2_HI;
}

/** x^y. Whole powers (up to 1024) by repeated squaring; otherwise exp(y·log x), and NaN for a negative x. */
export function pow(x: number, y: number): number {
  if (y === 0 || x === 1) return 1;
  if (y === 1) return x;
  if (y === 2) return x * x;
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (x === 0) return y > 0 ? 0 : Infinity;
  if (Number.isInteger(y) && Math.abs(y) <= 1024) {
    // Whole powers by repeated squaring: exact steps, the same everywhere.
    let r = 1;
    let b = x;
    for (let e = Math.abs(y); e > 0; e = Math.floor(e / 2)) {
      if (e % 2 === 1) r *= b;
      b *= b;
    }
    return y < 0 ? 1 / r : r;
  }
  if (x < 0) {
    if (!Number.isInteger(y)) return NaN;
    const p = exp(y * log(-x));
    return y % 2 === 0 ? p : -p;
  }
  return exp(y * log(x));
}
