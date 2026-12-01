import { DatePipe } from '@angular/common';
import { Component, booleanAttribute, computed, inject, input } from '@angular/core';
import { SyncEngine } from '../../../core/sync-engine';
import { TripStore } from '../../../core/trip-store';

@Component({
  imports: [DatePipe],
  selector: 'app-sync-button',
  styleUrl: './sync-button.scss',
  host: { '[class.compact]': 'compact()' },
  templateUrl: './sync-button.html',
})
export class SyncButton {
  /** One row with an icon button, for the page header. */
  readonly compact = input(false, { transform: booleanAttribute });

  protected readonly engine = inject(SyncEngine);
  protected readonly store = inject(TripStore);

  protected readonly open = computed(() => this.store.pendingCount() + this.store.rejectedCount());
  protected readonly highlighted = computed(() => this.open() > 0 || this.#failed());
  readonly #failed = computed(
    () => this.engine.status() === 'unreachable' || this.engine.status() === 'failed',
  );

  protected readonly label = computed(() => {
    if (this.engine.syncing()) return 'Synchronisiere …';
    return this.open() > 0 ? `Synchronisieren (${this.open()} offen)` : 'Synchronisieren';
  });

  protected readonly message = computed(() => {
    switch (this.engine.status()) {
      case 'syncing':
        return 'Synchronisation läuft';
      case 'unreachable':
        return 'Server nicht erreichbar. Deine Fahrten sind auf diesem Gerät gespeichert.';
      case 'failed':
        return 'Die Synchronisation ist fehlgeschlagen. Versuch es bitte erneut.';
      case 'idle': {
        if (this.store.rejectedCount() > 0) {
          return `${this.store.rejectedCount()} Änderungen hat der Server abgelehnt. Sie bleiben auf diesem Gerät.`;
        }
        return this.open() === 0 && this.engine.lastSuccess() !== null
          ? 'Alles synchronisiert'
          : '';
      }
    }
  });
}
