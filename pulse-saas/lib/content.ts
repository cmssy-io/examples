export function signupUrl(value?: string) {
  const url = value?.trim();
  if (!url || !/^https:\/\/[^/\s?#]/i.test(url) || /[\s\\]/.test(url))
    return null;
  try {
    const parsed = new URL(url);
    return parsed.hostname && !parsed.username && !parsed.password
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}
export function planPrice(value: number | undefined, fallback: number) {
  if (value === undefined) return fallback;
  return Number.isFinite(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER / 1200 &&
    Number(value.toFixed(2)) === value
    ? value
    : null;
}
export function completeRows<
  K extends string,
  T extends Partial<Record<K, string>>,
>(items: T[], ...keys: K[]) {
  return items.filter((row) => keys.every((key) => row?.[key]?.trim()));
}
