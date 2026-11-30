import { sameRevision, validateRevision, type TripRevision } from '@mmobiltracker/shared';
import type { StoredRevision } from './trip-db';

export type DumpErrorReason =
  | 'encoding'
  | 'json'
  | 'shape'
  | 'empty'
  | 'invalid'
  | 'id-mismatch'
  | 'duplicate'
  | 'collision'
  | 'cycle';

/** The file cannot be imported. Nothing has been written. `entry` is 1-based. */
export class DumpError extends Error {
  constructor(
    readonly reason: DumpErrorReason,
    readonly entry?: number,
    readonly detail?: string,
  ) {
    super(`Invalid dump: ${reason}${entry === undefined ? '' : ` at entry ${entry}`}`);
  }
}

export interface ImportResult {
  added: number;
  skipped: number;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const serializeDump = (items: readonly StoredRevision[]): string =>
  JSON.stringify({ revisions: items }, null, 2);

/**
 * Reads a file written by `serializeDump`. Only `data` is used: the sync state in the file
 * says nothing about this device's server.
 */
export function parseDump(bytes: ArrayBuffer): TripRevision[] {
  let text: string;
  try {
    // A lenient decode would silently turn broken characters into U+FFFD, and that is stored for good.
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new DumpError('encoding');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new DumpError('json');
  }
  if (!isObject(parsed) || !Array.isArray(parsed['revisions'])) throw new DumpError('shape');
  const entries: unknown[] = parsed['revisions'];
  if (entries.length === 0) throw new DumpError('empty');

  const byId = new Map<string, TripRevision>();
  entries.forEach((entry, index) => {
    const position = index + 1;
    if (!isObject(entry)) throw new DumpError('invalid', position, 'not-an-object');
    const reason = validateRevision(entry['data']);
    if (reason) throw new DumpError('invalid', position, reason);
    const data = entry['data'] as TripRevision;
    if (entry['id'] !== data.id || entry['tripId'] !== data.tripId) {
      throw new DumpError('id-mismatch', position);
    }
    const earlier = byId.get(data.id);
    if (earlier === undefined) byId.set(data.id, data);
    else if (!sameRevision(earlier, data)) throw new DumpError('duplicate', position);
  });
  const revisions = [...byId.values()];
  assertAcyclic(revisions);
  return revisions;
}

/**
 * Rejects cycles in the parent chains: their revisions have no head, so the trip would vanish.
 * Only cycles containing a revision for which `isChecked` is true count, so that old damage
 * does not block an unrelated import. Iterative, because histories can be very long.
 */
export function assertAcyclic(
  revisions: readonly Pick<TripRevision, 'id' | 'parents'>[],
  isChecked: (id: string) => boolean = () => true,
): void {
  const parentsOf = new Map(revisions.map((revision) => [revision.id, revision.parents]));
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const open: string[] = [];
  const onOpen = new Set<string>();
  const visit = (id: string): { id: string; next: number } => {
    order.set(id, order.size);
    low.set(id, order.get(id)!);
    open.push(id);
    onOpen.add(id);
    return { id, next: 0 };
  };

  // Tarjan's strongly connected components. A component with more than one revision is a cycle.
  for (const start of parentsOf.keys()) {
    if (order.has(start)) continue;
    const frames = [visit(start)];
    while (frames.length > 0) {
      const frame = frames[frames.length - 1]!;
      const parents = parentsOf.get(frame.id)!;
      if (frame.next < parents.length) {
        const parent = parents[frame.next++]!;
        if (!parentsOf.has(parent)) continue;
        if (!order.has(parent)) frames.push(visit(parent));
        else if (onOpen.has(parent)) {
          low.set(frame.id, Math.min(low.get(frame.id)!, order.get(parent)!));
        }
        continue;
      }
      frames.pop();
      const caller = frames[frames.length - 1];
      if (caller) low.set(caller.id, Math.min(low.get(caller.id)!, low.get(frame.id)!));
      if (low.get(frame.id) !== order.get(frame.id)) continue;
      const component: string[] = [];
      let member: string;
      do {
        member = open.pop()!;
        onOpen.delete(member);
        component.push(member);
      } while (member !== frame.id);
      const cyclic = component.length > 1 || parents.includes(frame.id);
      if (cyclic && component.some(isChecked)) throw new DumpError('cycle');
    }
  }
}

/**
 * Returns the revisions of `incoming` that are not yet in `existing`. Known ones are skipped,
 * a known id with different content or a cycle rejects everything.
 */
export function selectNewRevisions(
  existing: readonly TripRevision[],
  incoming: readonly TripRevision[],
): TripRevision[] {
  const known = new Map(existing.map((revision) => [revision.id, revision]));
  const fresh = new Map<string, TripRevision>();
  for (const revision of incoming) {
    const other = known.get(revision.id) ?? fresh.get(revision.id);
    if (other === undefined) fresh.set(revision.id, revision);
    else if (!sameRevision(other, revision)) throw new DumpError('collision');
  }
  assertAcyclic([...existing, ...fresh.values()], (id) => !known.has(id));
  return [...fresh.values()];
}

const INVALID_DETAIL: Record<string, string> = {
  'not-an-object': 'kein Objekt',
  'invalid-id': 'id',
  'invalid-trip-id': 'tripId',
  'invalid-parents': 'Vorgänger',
  'invalid-schema-version': 'Schema-Version',
  'too-large': 'zu groß',
  'invalid-created-at': 'Zeitpunkt',
  'invalid-deleted': 'Löschmarkierung',
  'invalid-content': 'Inhalt',
};

export function describeDumpError(error: DumpError): string {
  const entry = error.entry;
  const text = {
    encoding: 'Die Datei ist nicht UTF-8-kodiert.',
    json: 'Die Datei enthält kein gültiges JSON.',
    shape: 'Die Datei hat nicht das erwartete Format.',
    empty: 'Die Datei enthält keine Revisionen.',
    invalid: `Eintrag ${entry} ist ungültig (${INVALID_DETAIL[error.detail ?? ''] ?? 'unbekannt'}).`,
    'id-mismatch': `Bei Eintrag ${entry} passen id oder tripId nicht zu den Daten.`,
    duplicate: `Eintrag ${entry} hat dieselbe id wie ein früherer, aber anderen Inhalt.`,
    collision:
      'Eine Revision in der Datei hat dieselbe id wie eine vorhandene, aber anderen Inhalt.',
    cycle: 'Die Vorgänger der Revisionen bilden einen Kreis.',
  }[error.reason];
  return `${text} Es wurde nichts importiert.`;
}
