/**
 * Indian mobile numbers only (demo scope). Accepts an optional +91 / 0091 / 91 / 0 prefix and
 * spaces, dots, dashes or brackets. Returns E.164, or null when the number is not valid.
 */
export function normalizeMobile(input: string): string | null {
  const compact = input.trim().replace(/[\s().-]/g, "");
  const match = /^(?:\+91|0091|91|0)?([6-9]\d{9})$/.exec(compact);
  return match ? `+91${match[1]}` : null;
}

export function maskMobile(mobile: string): string {
  return `******${mobile.slice(-4)}`;
}
