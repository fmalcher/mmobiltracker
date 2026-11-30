export const MAX_PRICE_CENTS = 99_999_99;

export function isPriceCents(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MAX_PRICE_CENTS;
}
