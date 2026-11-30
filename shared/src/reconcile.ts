/** Ids contained in `source` but not in `other`. */
export function difference(source: Iterable<string>, other: Iterable<string>): string[] {
  const known = new Set(other);
  return [...new Set(source)].filter((id) => !known.has(id));
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}
