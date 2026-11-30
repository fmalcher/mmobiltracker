import { DOCUMENT, Service, computed, inject, signal } from '@angular/core';
import { LIMITS, chunk, digestIds, isRevision, type TripRevision } from '@mmobiltracker/shared';
import { shouldAutoSync, type AutoSyncTrigger } from './auto-sync';
import { ServerUnreachable, SyncApi } from './sync-api';
import { TRIP_DB } from './trip-db';
import { TripStore } from './trip-store';

export type SyncStatus = 'idle' | 'syncing' | 'unreachable' | 'failed';

const AUTO_TIMEOUT_MS = 5_000;
const MANUAL_TIMEOUT_MS = 15_000;
const LOCK = 'mmobiltracker-sync';
const LAST_SUCCESS = 'mmobiltracker.lastSyncSuccess';
const LAST_FAILURE = 'mmobiltracker.lastSyncFailure';

@Service()
export class SyncEngine {
  readonly #db = inject(TRIP_DB);
  readonly #store = inject(TripStore);
  readonly #api = inject(SyncApi);
  readonly #document = inject(DOCUMENT);
  #savedMeanwhile = false;
  #leaving = false;

  readonly #statusSignal = signal<SyncStatus>('idle');
  readonly #lastSuccessSignal = signal(readTime(LAST_SUCCESS));
  readonly status = this.#statusSignal.asReadonly();
  readonly lastSuccess = this.#lastSuccessSignal.asReadonly();
  readonly syncing = computed(() => this.status() === 'syncing');

  /** Registers the triggers. Nothing here runs on a timer or in the background. */
  start(): void {
    this.#store.saved.subscribe(() => void this.auto('saved'));
    this.#document.addEventListener('visibilitychange', () => void this.auto('resume'));
    this.#document.defaultView?.addEventListener('online', () => void this.auto('online'));
    this.#document.defaultView?.addEventListener('beforeunload', () => (this.#leaving = true));
    void this.auto('resume');
  }

  async auto(trigger: AutoSyncTrigger): Promise<void> {
    await this.#store.ready;
    if (this.syncing()) {
      if (trigger === 'saved') this.#savedMeanwhile = true;
      return;
    }
    const allowed = shouldAutoSync({
      trigger,
      now: Date.now(),
      online: navigator.onLine,
      visible: this.#document.visibilityState === 'visible',
      pending: this.#store.pendingCount(),
      lastSuccess: this.lastSuccess(),
      lastFailure: readTime(LAST_FAILURE),
    });
    if (allowed) await this.#run(AUTO_TIMEOUT_MS, false);
  }

  /** Requested by the user: always tries at once and also retries rejected revisions. */
  async syncNow(): Promise<void> {
    await this.#store.ready;
    if (!this.syncing()) await this.#run(MANUAL_TIMEOUT_MS, true);
  }

  async #run(timeout: number, manual: boolean): Promise<void> {
    this.#statusSignal.set('syncing');
    this.#savedMeanwhile = false;
    this.#leaving = false; // In case the user stayed after all.
    try {
      await withLock(timeout, async () => {
        await this.#exchange(timeout, manual);
        // Trips saved while the exchange was running are handed over in one more round.
        if (this.#savedMeanwhile) await this.#exchange(timeout, false);
      });
      const now = Date.now();
      this.#lastSuccessSignal.set(now);
      writeTime(LAST_SUCCESS, now);
      writeTime(LAST_FAILURE, null);
      this.#statusSignal.set('idle');
    } catch (error) {
      console.warn('Sync failed', error);
      // Requests cut off by leaving the app say nothing about the server, so they must not
      // cause a pause. Safari rejects them right after `beforeunload`. Other browsers do so
      // just before the page counts as hidden, which a macrotask waits for.
      setTimeout(() => {
        if (this.#leaving || this.#document.visibilityState !== 'visible') return;
        writeTime(LAST_FAILURE, Date.now());
      });
      this.#statusSignal.set(error instanceof ServerUnreachable ? 'unreachable' : 'failed');
    } finally {
      await this.#store.refresh().catch((error: unknown) => console.error(error));
    }
  }

  async #exchange(timeout: number, includeRejected: boolean): Promise<void> {
    const pending = await this.#db.pending(includeRejected);
    await this.#push(
      pending.map((item) => item.data),
      timeout,
    );

    const ids = await this.#db.syncedIds();
    const { digest } = await this.#api.digest(timeout);
    if (digest === (await digestIds(ids))) return;

    const { revisions, missing } = await this.#api.reconcile({ ids }, timeout);
    await this.#db.addFromServer(revisions.filter(isRevision));
    if (missing.length > 0) {
      await this.#db.markPending(missing);
      const restored = await this.#db.revisions.bulkGet(missing);
      await this.#push(
        restored.flatMap((item) => (item ? [item.data] : [])),
        timeout,
      );
    }
  }

  async #push(revisions: readonly TripRevision[], timeout: number): Promise<void> {
    for (const batch of chunk(revisions, LIMITS.pushBatch)) {
      const { accepted, rejected } = await this.#api.push({ revisions: batch }, timeout);
      const sent = new Set(batch.map((revision) => revision.id));
      await this.#db.markSynced(accepted.filter((id) => sent.has(id)));
      for (const { id, reason } of rejected) {
        if (sent.has(id)) await this.#db.markRejected(id, reason);
      }
      const answered = new Set([...accepted, ...rejected.map((item) => item.id)]);
      if (batch.some((revision) => !answered.has(revision.id))) {
        throw new ServerUnreachable('Server did not confirm all revisions');
      }
    }
  }
}

/** Only one tab talks to the server at a time. */
async function withLock(timeout: number, work: () => Promise<void>): Promise<void> {
  if (!('locks' in navigator)) return work();
  await navigator.locks.request(LOCK, { signal: AbortSignal.timeout(timeout) }, work);
}

function readTime(key: string): number | null {
  try {
    return Number(localStorage.getItem(key)) || null;
  } catch {
    return null;
  }
}

function writeTime(key: string, value: number | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(value));
  } catch {
    // Convenience only, the trips themselves are in IndexedDB.
  }
}
