import { createRevision, type TripContent, type TripRevision } from '@mmobiltracker/shared';
import type { StoredRevision } from './trip-db';
import {
  DumpError,
  assertAcyclic,
  describeDumpError,
  parseDump,
  selectNewRevisions,
  serializeDump,
} from './trip-dump';

const content: TripContent = {
  from: { name: 'HTWK', city: 'Leipzig' },
  to: { name: 'Südplatz', city: 'Leipzig' },
  date: '2026-11-30',
  priceCents: 380,
  comment: null,
};

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const revision = (n: number, parents: number[] = [], tripId = uuid(1000 + n)): TripRevision => ({
  ...createRevision(tripId, content, { id: uuid(n), createdAt: '2026-11-30T10:00:00.000Z' }),
  parents: parents.map(uuid),
});
const stored = (data: TripRevision, extra: Partial<StoredRevision> = {}): StoredRevision => ({
  id: data.id,
  tripId: data.tripId,
  synced: 1,
  data,
  ...extra,
});
const bytes = (value: unknown): ArrayBuffer => {
  const array = new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
  return array.buffer.slice(array.byteOffset, array.byteOffset + array.byteLength) as ArrayBuffer;
};
const dump = (...items: StoredRevision[]) => bytes(serializeDump(items));
const failure = (action: () => unknown): DumpError => {
  try {
    action();
  } catch (error) {
    if (error instanceof DumpError) return error;
    throw error;
  }
  throw new Error('did not throw');
};

describe('parseDump', () => {
  it('reads what serializeDump wrote and ignores the sync state', () => {
    const a = revision(1);
    const b = revision(2, [1]);
    const result = parseDump(dump(stored(a, { rejected: 'x' }), stored(b, { synced: 0 })));
    expect(result).toEqual([a, b]);
  });

  it('keeps unknown fields and newer schema versions', () => {
    const newer = { ...revision(1), schemaVersion: 99, extra: { nested: [1] }, from: 'new shape' };
    const [result] = parseDump(dump(stored(newer as unknown as TripRevision)));
    expect(result).toEqual(newer);
  });

  it('round-trips stops without a city', () => {
    const cityless: TripRevision = {
      ...revision(1),
      from: { name: 'HTWK', city: null },
      to: { name: 'Markt', city: null },
    };
    const result = parseDump(dump(stored(cityless)));
    expect(result).toEqual([cityless]);
    expect(result[0]?.from.city).toBeNull();
  });

  it('accepts a leading byte order mark', () => {
    const text = `﻿${serializeDump([stored(revision(1))])}`;
    expect(parseDump(bytes(text))).toHaveLength(1);
  });

  it('rejects invalid UTF-8 instead of replacing characters', () => {
    const valid = new TextEncoder().encode(serializeDump([stored(revision(1))]));
    const broken = new Uint8Array([...valid, 0xff]);
    expect(failure(() => parseDump(broken.buffer)).reason).toBe('encoding');
    const latin1 = new TextEncoder().encode(
      serializeDump([stored(revision(1))]).replace('Süd', 'S\0d'),
    );
    latin1[latin1.indexOf(0)] = 0xfc;
    expect(failure(() => parseDump(latin1.buffer)).reason).toBe('encoding');
  });

  it('rejects text that is not JSON, has the wrong shape or is empty', () => {
    expect(failure(() => parseDump(bytes('nope'))).reason).toBe('json');
    expect(failure(() => parseDump(bytes('[]'))).reason).toBe('shape');
    expect(failure(() => parseDump(bytes({ revisions: {} }))).reason).toBe('shape');
    expect(failure(() => parseDump(bytes({ revisions: [] }))).reason).toBe('empty');
  });

  it('names the position of an invalid entry', () => {
    const bad = { ...revision(2), priceCents: -1 };
    const error = failure(() => parseDump(dump(stored(revision(1)), stored(bad))));
    expect(error).toMatchObject({ reason: 'invalid', entry: 2, detail: 'invalid-content' });
    expect(describeDumpError(error)).toBe(
      'Eintrag 2 ist ungültig (Inhalt). Es wurde nichts importiert.',
    );
    expect(failure(() => parseDump(bytes({ revisions: [1] }))).entry).toBe(1);
    expect(failure(() => parseDump(bytes({ revisions: [{ id: uuid(1) }] }))).reason).toBe(
      'invalid',
    );
  });

  it('rejects outer ids that differ from the data', () => {
    const entry = { ...stored(revision(1)), id: uuid(2) };
    expect(failure(() => parseDump(dump(entry))).reason).toBe('id-mismatch');
    const trip = { ...stored(revision(1)), tripId: uuid(3) };
    expect(failure(() => parseDump(dump(trip))).reason).toBe('id-mismatch');
  });

  it('counts identical duplicates once and rejects different ones', () => {
    const a = revision(1);
    expect(parseDump(dump(stored(a), stored(a, { synced: 0 })))).toHaveLength(1);
    const error = failure(() => parseDump(dump(stored(a), stored({ ...a, priceCents: 1 }))));
    expect(error).toMatchObject({ reason: 'duplicate', entry: 2 });
  });

  it('rejects cycles within the file, but allows missing parents', () => {
    const cycle = [stored(revision(1, [2])), stored(revision(2, [1]))];
    expect(failure(() => parseDump(dump(...cycle))).reason).toBe('cycle');
    expect(parseDump(dump(stored(revision(1, [99]))))).toHaveLength(1);
  });

  it('handles a chain of 50,000 revisions', () => {
    const chain = Array.from({ length: 50_000 }, (_, i) => revision(i + 1, i === 0 ? [] : [i]));
    expect(parseDump(dump(...chain.map((item) => stored(item))))).toHaveLength(50_000);
    chain[0] = revision(1, [50_000]);
    expect(failure(() => parseDump(dump(...chain.map((item) => stored(item))))).reason).toBe(
      'cycle',
    );
  });
});

describe('assertAcyclic', () => {
  it('accepts diamonds and shared parents', () => {
    const items = [revision(1), revision(2, [1]), revision(3, [1]), revision(4, [2, 3])];
    expect(() => assertAcyclic(items)).not.toThrow();
  });

  it('only counts cycles that contain a checked revision', () => {
    const old = [revision(1, [2]), revision(2, [1])];
    const isNew = (id: string) => id === uuid(3);
    expect(() => assertAcyclic([...old, revision(3, [1])], isNew)).not.toThrow();
    expect(() => assertAcyclic(old)).toThrow(DumpError);
    expect(() =>
      assertAcyclic([revision(1, [2]), revision(2, [3]), revision(3, [1])], isNew),
    ).toThrow(DumpError);
  });
});

describe('selectNewRevisions', () => {
  it('skips known revisions and rejects a different one with the same id', () => {
    const a = revision(1);
    const b = revision(2, [1]);
    expect(selectNewRevisions([a], [a, b])).toEqual([b]);
    expect(failure(() => selectNewRevisions([a], [{ ...a, priceCents: 1 }])).reason).toBe(
      'collision',
    );
  });
});
