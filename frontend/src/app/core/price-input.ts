/** Parses "3,80", "3.8", "3" or "3,80 €" without floating point. Empty is null, invalid is undefined. */
export function parsePrice(input: string): number | null | undefined {
  const text = input.replace('€', '').trim();
  if (text === '') return null;
  const match = /^(\d{1,5})(?:[.,](\d{1,2}))?$/.exec(text);
  if (!match) return undefined;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/** Editable form of a price: 380 becomes "3,80". */
export function formatPriceInput(cents: number): string {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`;
}
