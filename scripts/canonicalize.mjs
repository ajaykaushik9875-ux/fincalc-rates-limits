/**
 * Deterministic recursive JSON canonicalizer.
 * Must stay 100% identical to canonicalizeRatesPayload in the app client (src/utils/ratesLimitsSync.ts).
 */
export function canonicalizeRatesPayload(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeRatesPayload(item)).join(',')}]`;
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeRatesPayload(value[k])}`);
  return `{${entries.join(',')}}`;
}
