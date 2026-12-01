import { TestBed } from '@angular/core/testing';
import {
  LIMITS,
  createRevision,
  digestIds,
  sameRevision,
  type TripContent,
  type TripRevision,
} from '@mmobiltracker/shared';
import { ServerUnreachable, SyncApi } from './sync-api';
import { SyncEngine } from './sync-engine';
import { TRIP_DB, TripDb } from './trip-db';
import { TripStore } from './trip-store';

const content: TripContent = {
  from: { name: 'HTWK', city: 'Leipzig' },
  to: { name: 'Südplatz', city: 'Leipzig' },
  date: '2026-11-30',
  priceCents: 380,
  comment: null,
};

class FakeServer {
  data = new Map<string, TripRevision>();
  loseNextResponse = false;
  down = false;
  reject = false;
  onPush: () => Promise<void> = async () => undefined;
  calls: string[] = [];

  async push({ revisions }: { revisions: TripRevision[] }) {
    this.#check('push');
    await this.onPush();
    if (this.reject) {
      return { accepted: [], rejected: revisions.map(({ id }) => ({ id, reason: 'test' })) };
    }
    for (const r of revisions) this.data.set(r.id, r);
    if (this.loseNextResponse) {
      this.loseNextResponse = false;
      throw new ServerUnreachable();
    }
    return { accepted: revisions.map((r) => r.id), rejected: [] };
  }
  async digest() {
    this.#check('digest');
    return { digest: await digestIds(this.data.keys()) };
  }
  async reconcile({ ids }: { ids: string[] }) {
    this.#check('reconcile');
    return {
      revisions: [...this.data.values()].filter((r) => !ids.includes(r.id)),
      missing: ids.filter((id) => !this.data.has(id)),
    };
  }
  #check(name: string) {
    this.calls.push(name);
    if (this.down) throw new ServerUnreachable();
  }
}

let counter = 0;
let server: FakeServer;
let db: TripDb;
let store: TripStore;
let engine: SyncEngine;

beforeEach(async () => {
  localStorage.clear();
  server = new FakeServer();
  db = new TripDb(`test-${++counter}`);
  TestBed.configureTestingModule({
    providers: [
      { provide: TRIP_DB, useValue: db },
      { provide: SyncApi, useValue: server },
    ],
  });
  store = TestBed.inject(TripStore);
  engine = TestBed.inject(SyncEngine);
  await store.ready;
});

describe('SyncEngine', () => {
  it('marks revisions as synced only after confirmation', async () => {
    await store.create(content);
    expect(store.pendingCount()).toBe(1);
    await engine.syncNow();
    expect(store.pendingCount()).toBe(0);
    expect(server.calls).toEqual(['push', 'digest']);
  });

  it('keeps everything when the server is down', async () => {
    server.down = true;
    await store.create(content);
    await engine.syncNow();
    expect(engine.status()).toBe('unreachable');
    expect(store.pendingCount()).toBe(1);
    expect(store.trips()).toHaveLength(1);
  });

  it('neither loses nor duplicates when the response gets lost', async () => {
    await store.create(content);
    server.loseNextResponse = true;
    await engine.syncNow();
    expect(store.pendingCount()).toBe(1);
    await engine.syncNow();
    expect(store.pendingCount()).toBe(0);
    expect(server.data.size).toBe(1);
  });

  it('restores an emptied server from the device', async () => {
    const a = await store.create(content);
    await engine.syncNow();
    server.data.clear();
    await engine.syncNow();
    expect(sameRevision(server.data.get(a.id)!, a)).toBe(true);
    expect(store.pendingCount()).toBe(0);
  });

  it('counts revisions the server lost as pending if restoring fails', async () => {
    await store.create(content);
    await engine.syncNow();
    server.data.clear();
    server.onPush = () => Promise.reject(new ServerUnreachable());
    await engine.syncNow();
    expect(store.pendingCount()).toBe(1);
  });

  it('receives revisions from the server', async () => {
    const other = await store.create(content);
    await engine.syncNow();
    server.data.set('0b0c0d0e-0000-4000-8000-000000000001', {
      ...other,
      id: '0b0c0d0e-0000-4000-8000-000000000001',
      parents: [other.id],
      priceCents: 250,
    });
    await engine.syncNow();
    expect(store.trips()[0]?.current.priceCents).toBe(250);
  });

  it('stores a revision without a city from the server unchanged', async () => {
    const id = '0b0c0d0e-0000-4000-8000-000000000003';
    const cityless: TripRevision = {
      ...createRevision('0b0c0d0e-0000-4000-9000-000000000003', {
        ...content,
        from: { name: 'HTWK', city: null },
        to: { name: 'Südplatz', city: null },
      }, { id, createdAt: '2026-11-30T10:00:00.000Z' }),
    };
    server.data.set(id, cityless);
    await engine.syncNow();
    expect(store.pendingCount()).toBe(0);
    expect(store.rejectedCount()).toBe(0);
    expect(store.trips()).toHaveLength(1);
    expect(store.trips()[0]?.current).toEqual(cityless);
    expect(store.trips()[0]?.current.from.city).toBeNull();
  });

  it('keeps rejected revisions and retries them only on request', async () => {
    server.reject = true;
    await store.create(content);
    await engine.syncNow();
    expect(store.rejectedCount()).toBe(1);
    expect(store.trips()).toHaveLength(1);
    server.reject = false;
    await engine.syncNow();
    expect(store.rejectedCount()).toBe(0);
    expect(server.data.size).toBe(1);
  });

  it('hands over a trip saved during a running sync', async () => {
    engine.start();
    await engine.auto('resume');
    await vi.waitFor(() => expect(engine.syncing()).toBe(false));
    let saved = false;
    server.onPush = async () => {
      if (saved) return;
      saved = true;
      await store.create(content);
    };
    await store.create(content);
    await vi.waitFor(() => {
      expect(server.data.size).toBe(2);
      expect(store.pendingCount()).toBe(0);
    });
  });

  it('creates a conflict instead of overwriting a version received while editing', async () => {
    const base = await store.create(content);
    const opened = store.trip(base.tripId)!;
    await engine.syncNow();
    const id = '0b0c0d0e-0000-4000-8000-000000000002';
    server.data.set(id, { ...base, id, parents: [base.id], priceCents: 1 });
    await engine.syncNow();
    await store.revise(opened.current, opened.heads, { priceCents: 2 });
    expect(
      store
        .trip(base.tripId)
        ?.versions.map((v) => v.priceCents)
        .sort(),
    ).toEqual([1, 2]);
  });

  it('never overwrites a local revision with one from the server', async () => {
    const own = await store.create(content);
    await db.addFromServer([{ ...own, priceCents: 1 }]);
    await store.refresh();
    expect(store.trips()[0]?.current.priceCents).toBe(380);
  });

  it('sends an import larger than one batch completely', async () => {
    const revisions = Array.from({ length: LIMITS.pushBatch * 2 + 1 }, (_, i) => ({
      ...(content as TripContent),
      id: `00000000-0000-4000-8000-${i.toString(16).padStart(12, '0')}`,
      tripId: `00000000-0000-4000-9000-${i.toString(16).padStart(12, '0')}`,
      parents: [],
      createdAt: '2026-11-30T10:00:00.000Z',
      schemaVersion: 1,
      deleted: false,
    }));
    await store.importAll(revisions);
    expect(store.pendingCount()).toBe(revisions.length);
    await engine.syncNow();
    expect(server.data.size).toBe(revisions.length);
    expect(store.pendingCount()).toBe(0);
  });

  it('does not emit "saved" if storing fails', async () => {
    const saved = vi.fn();
    store.saved.subscribe(saved);
    vi.spyOn(db, 'addLocal').mockRejectedValue(new Error('quota'));
    await expect(store.create(content)).rejects.toThrow('quota');
    expect(saved).not.toHaveBeenCalled();
  });
});
