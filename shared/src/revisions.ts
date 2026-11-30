import { sameContent } from './canonical.ts';
import { SCHEMA_VERSION, type TripContent, type TripRevision } from './model.ts';
import { hasReadableContent } from './validation.ts';

export interface TripState {
  tripId: string;
  /** The version to show. With conflicting heads, a deterministic pick that prefers not deleted. */
  current: TripRevision;
  /** All revisions without a successor. */
  heads: TripRevision[];
  /** Heads that differ in content. More than one means the user has to choose. */
  versions: TripRevision[];
  conflict: boolean;
  deleted: boolean;
  /** Written by a newer app version: show it, but do not write to it. */
  readOnly: boolean;
  readable: boolean;
  /** When the trip was first recorded. Only used for a stable order within a day. */
  recordedAt: string;
}

export function findHeads(revisions: readonly TripRevision[]): TripRevision[] {
  const superseded = new Set(revisions.flatMap((revision) => revision.parents));
  return revisions
    .filter((revision) => !superseded.has(revision.id))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

export function buildTrips(revisions: readonly TripRevision[]): TripState[] {
  const byTrip = new Map<string, TripRevision[]>();
  for (const revision of revisions) {
    const list = byTrip.get(revision.tripId);
    if (list) list.push(revision);
    else byTrip.set(revision.tripId, [revision]);
  }
  return [...byTrip].map(([tripId, history]) => buildTrip(tripId, history));
}

function buildTrip(tripId: string, history: TripRevision[]): TripState {
  let heads = findHeads(history);
  // Only corrupt, cyclic data has no head. Show everything rather than hide the trip.
  if (heads.length === 0) heads = [...history];
  const versions = heads.filter(
    (head, index) => heads.findIndex((other) => sameContent(head, other)) === index,
  );
  const current = versions.find((version) => version.deleted !== true) ?? versions[0]!;
  return {
    tripId,
    current,
    heads,
    versions,
    conflict: versions.length > 1,
    deleted: versions.every((version) => version.deleted === true),
    readOnly: heads.some((head) => head.schemaVersion > SCHEMA_VERSION),
    readable: hasReadableContent(current),
    recordedAt: history.map((revision) => String(revision.createdAt)).sort()[0]!,
  };
}

export interface RevisionContext {
  id: string;
  createdAt: string;
}

export function createRevision(
  tripId: string,
  content: TripContent,
  context: RevisionContext,
): TripRevision {
  return {
    ...content,
    ...context,
    tripId,
    parents: [],
    schemaVersion: SCHEMA_VERSION,
    deleted: false,
  };
}

/**
 * Creates the successor of `heads`, based on `base`. Unknown fields of `base` are kept.
 * `heads` must be what the user saw when they started, so that a version received in the
 * meantime becomes a visible conflict instead of being overwritten.
 */
export function reviseTrip(
  base: TripRevision,
  heads: readonly TripRevision[],
  changes: Partial<TripContent & { deleted: boolean }>,
  context: RevisionContext,
): TripRevision {
  if (heads.some((head) => head.schemaVersion > SCHEMA_VERSION)) {
    throw new Error('Trip was written by a newer app version');
  }
  return {
    ...base,
    ...changes,
    from: { ...base.from, ...changes.from },
    to: { ...base.to, ...changes.to },
    ...context,
    tripId: base.tripId,
    parents: heads.map((head) => head.id),
    schemaVersion: SCHEMA_VERSION,
  };
}
