import { Service, computed, inject, signal } from '@angular/core';
import {
  buildTrips,
  createRevision,
  reviseTrip,
  validateRevision,
  type RevisionContext,
  type TripContent,
  type TripRevision,
  type TripState,
} from '@mmobiltracker/shared';
import { liveQuery } from 'dexie';
import { Subject } from 'rxjs';
import { selectNewRevisions, type ImportResult } from './trip-dump';
import { TRIP_DB, type StoredRevision } from './trip-db';
import { collectCities, groupStopsByCity, collectStops, sortTrips } from './trip-queries';

@Service()
export class TripStore {
  readonly #db = inject(TRIP_DB);
  readonly #stored = signal<readonly StoredRevision[]>([]);
  readonly #savedSubject = new Subject<void>();

  /** Emits after a revision is durably stored on the device. */
  readonly saved = this.#savedSubject.asObservable();
  readonly loadError = signal(false);

  readonly #all = computed(() => buildTrips(this.#stored().map((item) => item.data)));
  readonly trips = computed(() => sortTrips(this.#all().filter((trip) => !trip.deleted)));
  readonly deletedTrips = computed(() => sortTrips(this.#all().filter((trip) => trip.deleted)));
  readonly conflictCount = computed(() => this.#all().filter((trip) => trip.conflict).length);

  readonly stops = computed(() => collectStops(this.trips()));
  readonly stopsByCity = computed(() => groupStopsByCity(this.trips()));
  readonly cities = computed(() => collectCities(this.trips()));

  readonly pendingCount = computed(
    () => this.#stored().filter((item) => item.synced === 0 && item.rejected === undefined).length,
  );
  readonly rejectedCount = computed(
    () => this.#stored().filter((item) => item.synced === 0 && item.rejected !== undefined).length,
  );
  /** Trips with at least one version that only exists on this device. */
  readonly unsyncedTripIds = computed(
    () => new Set(this.#stored().flatMap((item) => (item.synced === 0 ? [item.tripId] : []))),
  );

  /** Resolves when local data is loaded, or loading has failed (see `loadError`). */
  readonly ready: Promise<void> = this.refresh().catch((error: unknown) => {
    console.error(error);
    this.loadError.set(true);
  });

  constructor() {
    // Keeps several tabs in step.
    liveQuery(() => this.#db.revisions.toArray()).subscribe({
      next: (items) => this.#stored.set(items),
      error: (error: unknown) => console.error(error),
    });
  }

  trip(tripId: string): TripState | undefined {
    return this.#all().find((trip) => trip.tripId === tripId);
  }

  async create(content: TripContent): Promise<TripRevision> {
    const revision = createRevision(crypto.randomUUID(), content, newContext());
    await this.#save(revision);
    return revision;
  }

  /** `heads` are the versions the user saw when starting, see `reviseTrip`. */
  async revise(
    base: TripRevision,
    heads: readonly TripRevision[],
    changes: Partial<TripContent & { deleted: boolean }>,
  ): Promise<TripRevision> {
    const revision = reviseTrip(base, heads, changes, newContext());
    await this.#save(revision);
    return revision;
  }

  exportAll(): Promise<StoredRevision[]> {
    return this.#db.revisions.toArray();
  }

  /** What an import would add, judged by the data loaded now. The import itself checks again. */
  previewImport(revisions: readonly TripRevision[]): ImportResult & { trips: number } {
    const fresh = selectNewRevisions(
      this.#stored().map((item) => item.data),
      revisions,
    );
    return {
      added: fresh.length,
      skipped: revisions.length - fresh.length,
      trips: new Set(fresh.map((revision) => revision.tripId)).size,
    };
  }

  async importAll(revisions: readonly TripRevision[]): Promise<ImportResult> {
    const result = await this.#db.addImported(revisions);
    if (result.added > 0) {
      // The data is safe by now. A failing refresh must not look like a failed import.
      await this.refresh().catch((error: unknown) => console.error(error));
      this.#savedSubject.next();
    }
    return result;
  }

  async refresh(): Promise<void> {
    this.#stored.set(await this.#db.revisions.toArray());
  }

  async #save(revision: TripRevision): Promise<void> {
    const reason = validateRevision(revision);
    if (reason) throw new Error(`Invalid revision: ${reason}`);
    await this.#db.addLocal(revision);
    // From here on the data is safe. A failing refresh must not look like a failed save.
    await this.refresh().catch((error: unknown) => console.error(error));
    this.#savedSubject.next();
  }
}

const newContext = (): RevisionContext => ({
  id: crypto.randomUUID(),
  createdAt: new Date().toISOString(),
});
