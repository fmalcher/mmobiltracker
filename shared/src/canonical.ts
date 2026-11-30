import type { TripRevision } from './model.ts';

/** JSON with sorted keys, so that equal values always produce equal strings. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, current: unknown) =>
    typeof current === 'object' && current !== null && !Array.isArray(current)
      ? Object.fromEntries(
          Object.entries(current).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : current,
  );
}

export function sameRevision(a: TripRevision, b: TripRevision): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/** Compares what a revision says about the trip, ignoring its place in the history. */
export function sameContent(a: TripRevision, b: TripRevision): boolean {
  const content = (revision: TripRevision) => {
    const { id: _id, parents: _parents, createdAt: _createdAt, ...rest } = revision;
    return canonicalJson(rest);
  };
  return content(a) === content(b);
}
