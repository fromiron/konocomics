export function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

const SCORE_SCALE = 1e12;
// Below this, `value * 1e12` is within 0.00025 of the true product.
const EXACT_ROUNDING_LIMIT = 2 ** 42;

/**
 * `Number(value.toFixed(12))`, bit for bit. A plan rounds ~100k values, so the string round trip
 * is kept only for values too large or too close to a half step to round arithmetically.
 */
export function roundScore(value: number) {
  if (value === 0) return 0;
  const scaled = value * SCORE_SCALE;
  const nearest = Math.round(scaled);
  return Math.abs(scaled) < EXACT_ROUNDING_LIMIT && Math.abs(scaled - nearest) < 0.499
    ? nearest / SCORE_SCALE
    : Number(value.toFixed(12));
}

const FLOATING_POINT_TOLERANCE = Number.EPSILON * 4;

export function compareFloatingPoint(left: number, right: number) {
  const tolerance = FLOATING_POINT_TOLERANCE * Math.max(1, Math.abs(left), Math.abs(right));
  if (Math.abs(left - right) <= tolerance) {
    return 0;
  }
  return left < right ? -1 : 1;
}

export function meetsFloatingPointThreshold(value: number, threshold: number) {
  return compareFloatingPoint(value, threshold) >= 0;
}

export function ownRecordValue<Value>(
  record: Readonly<Record<string, Value>>,
  key: string,
): Value | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

export function compareText(left: string, right: string) {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}
