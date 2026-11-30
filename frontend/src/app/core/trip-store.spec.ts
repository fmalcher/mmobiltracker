import { TestBed } from '@angular/core/testing';
import { createRevision, type TripContent, type TripRevision } from '@mmobiltracker/shared';
import { DumpError, parseDump } from './trip-dump';
import { TRIP_DB, TripDb, type StoredRevision } from './trip-db';
import { TripStore } from './trip-store';

const content: TripContent = {
  from: { name: 'HTWK', city: 'Leipzig' },
  to: { name: 'Südplatz', city: 'Leipzig' },
  date: '2026-11-30',
  priceCents: 380,
  comment: null,
};
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const revision = (n: number, parents: number[] = [], tripId = uuid(1000)): TripRevision => ({
  ...createRevision(tripId, content, { id: uuid(n), createdAt: '2026-11-30T10:00:00.000Z' }),
  parents: parents.map(uuid),
});

let counter = 0;
let db: TripDb;
let store: TripStore;
const all = (): Promise<StoredRevision[]> => db.revisions.orderBy('id').toArray();

beforeEach(async () => {
  db = new TripDb(`store-test-${++counter}`);
  TestBed.configureTestingModule({ providers: [{ provide: TRIP_DB, useValue: db }] });
  store = TestBed.inject(TripStore);
  await store.ready;
});

describe('TripStore import', () => {
  it('stores new revisions exactly as unsynced records', async () => {
    const data = { ...revision(1), extra: 'kept' } as TripRevision;
    await store.importAll([data]);
    expect(await all()).toEqual([{ id: data.id, tripId: data.tripId, synced: 0, data }]);
    expect(store.pendingCount()).toBe(1);
    expect(store.trips()).toHaveLength(1);
  });

  it('ignores flags that came with the file', async () => {
    const data = revision(1);
    const file = JSON.stringify({
      revisions: [{ id: data.id, tripId: data.tripId, synced: 1, rejected: 'x', data }],
    });
    const bytes = new TextEncoder().encode(file);
    await store.importAll(parseDump(bytes.buffer as ArrayBuffer));
    expect(await all()).toEqual([{ id: data.id, tripId: data.tripId, synced: 0, data }]);
  });

  it('adds nothing the second time and keeps local flags', async () => {
    const synced = revision(1);
    const rejected = revision(2, [1]);
    const fresh = revision(3, [2]);
    await db.addFromServer([synced]);
    await db.addLocal(rejected);
    await db.markRejected(rejected.id, 'unknown');
    const before = await all();
    expect(before.map((item) => [item.synced, item.rejected])).toEqual([
      [1, undefined],
      [0, 'unknown'],
    ]);
    expect(await store.importAll([synced, rejected, fresh])).toEqual({ added: 1, skipped: 2 });
    const after = await all();
    expect(after.slice(0, 2)).toEqual(before);
    expect(after[2]).toEqual({ id: fresh.id, tripId: fresh.tripId, synced: 0, data: fresh });
    expect(await store.importAll([synced, rejected, fresh])).toEqual({ added: 0, skipped: 3 });
    expect(await all()).toEqual(after);
  });

  it('writes nothing if one revision collides', async () => {
    await db.addFromServer([revision(1)]);
    const before = await all();
    const error = await store
      .importAll([revision(2), { ...revision(1), priceCents: 1 }])
      .catch((e) => e);
    expect(error).toBeInstanceOf(DumpError);
    expect(await all()).toEqual(before);
  });

  it('writes nothing if a cycle appears across local and imported data', async () => {
    await db.addFromServer([revision(1, [2])]);
    const before = await all();
    const error = await store.importAll([revision(3), revision(2, [1])]).catch((e) => e);
    expect(error).toMatchObject({ reason: 'cycle' });
    expect(await all()).toEqual(before);
  });

  it('is not blocked by an old local cycle', async () => {
    await db.addFromServer([revision(1, [2]), revision(2, [1])]);
    await store.importAll([revision(3, [1], uuid(2000))]);
    expect(await all()).toHaveLength(3);
  });

  it('shows a fork as a conflict', async () => {
    await db.addFromServer([revision(1)]);
    await store.importAll([
      { ...revision(2, [1]), priceCents: 1 },
      { ...revision(3, [1]), priceCents: 2 },
    ]);
    expect(store.conflictCount()).toBe(1);
  });

  it('previews without writing', async () => {
    await db.addFromServer([revision(1)]);
    await store.refresh();
    const preview = store.previewImport([
      revision(1),
      revision(2, [1]),
      revision(3, [], uuid(2000)),
    ]);
    expect(preview).toEqual({ added: 2, skipped: 1, trips: 2 });
    expect(await all()).toHaveLength(1);
  });

  it('emits "saved" once for a whole import, and not if nothing is new', async () => {
    const saved = vi.fn();
    store.saved.subscribe(saved);
    await store.importAll([revision(1), revision(2, [1]), revision(3, [2])]);
    expect(saved).toHaveBeenCalledTimes(1);
    await store.importAll([revision(1)]);
    expect(saved).toHaveBeenCalledTimes(1);
    await store.importAll([revision(1), { ...revision(1), priceCents: 1 }]).catch(() => undefined);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('still reports success if the refresh fails afterwards', async () => {
    const saved = vi.fn();
    store.saved.subscribe(saved);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(store, 'refresh').mockRejectedValue(new Error('read'));
    await expect(store.importAll([revision(1)])).resolves.toEqual({ added: 1, skipped: 0 });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(await all()).toHaveLength(1);
  });
});
