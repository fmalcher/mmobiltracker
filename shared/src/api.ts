import type { TripRevision } from './model.ts';

export const API = {
  health: '/api/health',
  push: '/api/push',
  digest: '/api/digest',
  reconcile: '/api/reconcile',
} as const;

export const LIMITS = {
  pushBatch: 200,
  bodyBytes: 32 * 1024 * 1024,
  revisionBytes: 32 * 1024,
  parents: 100,
  text: 200,
  comment: 1000,
} as const;

export interface PushRequest {
  revisions: TripRevision[];
}
export interface Rejection {
  id: string;
  reason: string;
}
export interface PushResponse {
  accepted: string[];
  rejected: Rejection[];
}
export interface DigestResponse {
  digest: string;
}
export interface ReconcileRequest {
  ids: string[];
}
export interface ReconcileResponse {
  /** Revisions the client does not have. */
  revisions: TripRevision[];
  /** Ids the server does not have. */
  missing: string[];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

// A proxy may answer with anything, so responses are checked before they are trusted.
export const isPushResponse = (value: unknown): value is PushResponse =>
  isObject(value) &&
  isStrings(value['accepted']) &&
  Array.isArray(value['rejected']) &&
  value['rejected'].every(
    (r) => isObject(r) && typeof r['id'] === 'string' && typeof r['reason'] === 'string',
  );
export const isDigestResponse = (value: unknown): value is DigestResponse =>
  isObject(value) && typeof value['digest'] === 'string';
export const isReconcileRequest = (value: unknown): value is ReconcileRequest =>
  isObject(value) && isStrings(value['ids']);
export const isReconcileResponse = (value: unknown): value is ReconcileResponse =>
  isObject(value) && Array.isArray(value['revisions']) && isStrings(value['missing']);
