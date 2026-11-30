import { InjectionToken } from '@angular/core';
import type { TripRevision } from '@mmobiltracker/shared';
import { Dexie, type Table } from 'dexie';
import { selectNewRevisions, type ImportResult } from './trip-dump';

export interface StoredRevision {
  id: string;
  tripId: string;
  /** 1 only after the server has explicitly confirmed this id. */
  synced: 0 | 1;
  /** Set when the server turned the revision away. It stays on the device. */
  rejected?: string;
  data: TripRevision;
}

/**
 * Local source of truth. Revisions are only ever added, and only their sync flags change.
 * Schema versions must stay additive: never remove or rewrite stored revisions.
 */
export class TripDb extends Dexie {
  readonly revisions!: Table<StoredRevision, string>;

  constructor(name = 'mmobiltracker') {
    super(name, { chromeTransactionDurability: 'strict' });
    this.version(1).stores({ revisions: 'id, tripId, synced' });
  }

  async addLocal(revision: TripRevision): Promise<void> {
    await this.transaction('rw', this.revisions, async () => {
      await this.revisions.add({
        id: revision.id,
        tripId: revision.tripId,
        synced: 0,
        data: revision,
      });
    });
  }

  /** Adds revisions from the server. Existing ones are never overwritten. */
  async addFromServer(revisions: readonly TripRevision[]): Promise<void> {
    await this.transaction('rw', this.revisions, async () => {
      const existing = await this.revisions.bulkGet(revisions.map((revision) => revision.id));
      const fresh = revisions.filter((_, index) => existing[index] === undefined);
      await this.revisions.bulkAdd(
        fresh.map((data) => ({ id: data.id, tripId: data.tripId, synced: 1 as const, data })),
      );
    });
  }

  /**
   * Adds imported revisions as unsynced, whatever the file says. One transaction: any error
   * writes nothing. Only Dexie calls may be awaited in here, or IndexedDB commits early.
   */
  addImported(revisions: readonly TripRevision[]): Promise<ImportResult> {
    return this.transaction('rw', this.revisions, async () => {
      const existing = await this.revisions.toArray();
      const fresh = selectNewRevisions(
        existing.map((item) => item.data),
        revisions,
      );
      await this.revisions.bulkAdd(
        fresh.map((data) => ({ id: data.id, tripId: data.tripId, synced: 0 as const, data })),
      );
      return { added: fresh.length, skipped: revisions.length - fresh.length };
    });
  }

  async pending(includeRejected: boolean): Promise<StoredRevision[]> {
    const open = await this.revisions.where('synced').equals(0).toArray();
    return includeRejected ? open : open.filter((revision) => revision.rejected === undefined);
  }

  async syncedIds(): Promise<string[]> {
    return (await this.revisions.where('synced').equals(1).primaryKeys()) as string[];
  }

  markSynced(ids: readonly string[]): Promise<unknown> {
    return this.revisions
      .where('id')
      .anyOf([...ids])
      .modify((revision) => {
        revision.synced = 1;
        delete revision.rejected;
      });
  }

  /** The server no longer has these revisions, so they count as unsynced again. */
  markPending(ids: readonly string[]): Promise<unknown> {
    return this.revisions
      .where('id')
      .anyOf([...ids])
      .modify({ synced: 0 });
  }

  markRejected(id: string, reason: string): Promise<unknown> {
    return this.revisions.where('id').equals(id).modify({ synced: 0, rejected: reason });
  }
}

export const TRIP_DB = new InjectionToken<TripDb>('TRIP_DB', { factory: () => new TripDb() });
