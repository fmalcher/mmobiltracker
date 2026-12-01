export const SCHEMA_VERSION = 2;

export interface Stop {
  name: string;
  /** Null when the stop belongs to no city (since schema version 2). */
  city: string | null;
}

/** The user-editable content of a trip. */
export interface TripContent {
  from: Stop;
  to: Stop;
  /** Local calendar date, 'YYYY-MM-DD'. */
  date: string;
  priceCents: number | null;
  /** Free text, for example what the trip was for. */
  comment: string | null;
}

/**
 * Immutable version of a trip. Every create, edit, delete and restore adds a revision;
 * none is ever changed or removed. Fields unknown to this app version must be carried along.
 */
export interface TripRevision extends TripContent {
  id: string;
  tripId: string;
  parents: string[];
  /** UTC timestamp. Informational only, never used to decide which data survives. */
  createdAt: string;
  schemaVersion: number;
  deleted: boolean;
}
