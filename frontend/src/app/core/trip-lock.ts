import type { TripState } from '@mmobiltracker/shared';

export const EDIT_DAYS = 30;
const EDIT_MS = EDIT_DAYS * 24 * 60 * 60 * 1000;

/**
 * Trips can be edited and deleted for 30 days after they were first recorded. Only the UI
 * enforces this, and only while `EditLock` is on: conflicts and restoring are exempt, and
 * the server must accept late syncs. An unreadable timestamp does not lock.
 */
export function isLocked(trip: TripState, now = Date.now()): boolean {
  return now - Date.parse(trip.recordedAt) > EDIT_MS;
}
