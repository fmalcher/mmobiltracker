import { LIMITS } from './api.ts';
import { isIsoDate } from './date.ts';
import { SCHEMA_VERSION, type Stop, type TripContent, type TripRevision } from './model.ts';
import { isPriceCents } from './money.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isComment = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= LIMITS.comment;

export const isFilledText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= LIMITS.text;

const isStop = (value: unknown): value is Stop =>
  isObject(value) && isFilledText(value['name']) && (value['city'] === null || isFilledText(value['city']));

/** Whether this app version can read the content, independent of the schema version. */
export function hasReadableContent(value: unknown): value is TripContent {
  return (
    isObject(value) &&
    isStop(value['from']) &&
    isStop(value['to']) &&
    isIsoDate(value['date']) &&
    (value['priceCents'] === null || isPriceCents(value['priceCents'])) &&
    (value['comment'] === null || isComment(value['comment']))
  );
}

/**
 * Returns the reason a revision is invalid, or null.
 * Revisions written by a newer app version are only checked structurally, so that an
 * older server never turns them away.
 */
export function validateRevision(value: unknown): string | null {
  if (!isObject(value)) return 'not-an-object';
  if (!isUuid(value['id'])) return 'invalid-id';
  if (!isUuid(value['tripId'])) return 'invalid-trip-id';
  const { parents, schemaVersion } = value;
  if (!Array.isArray(parents) || parents.length > LIMITS.parents || !parents.every(isUuid)) {
    return 'invalid-parents';
  }
  if (parents.includes(value['id'])) return 'invalid-parents';
  if (!Number.isSafeInteger(schemaVersion) || (schemaVersion as number) < 1) {
    return 'invalid-schema-version';
  }
  if (JSON.stringify(value).length > LIMITS.revisionBytes) return 'too-large';
  if ((schemaVersion as number) > SCHEMA_VERSION) return null;

  if (typeof value['createdAt'] !== 'string' || Number.isNaN(Date.parse(value['createdAt']))) {
    return 'invalid-created-at';
  }
  if (typeof value['deleted'] !== 'boolean') return 'invalid-deleted';
  if (!hasReadableContent(value)) return 'invalid-content';
  return null;
}

export function isRevision(value: unknown): value is TripRevision {
  return validateRevision(value) === null;
}
