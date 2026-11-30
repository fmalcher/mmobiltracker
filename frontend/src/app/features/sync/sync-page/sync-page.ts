import { DatePipe } from '@angular/common';
import { Component, DOCUMENT, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { toLocalIsoDate, type TripState } from '@mmobiltracker/shared';
import { Notifier } from '../../../core/notifier';
import { serializeDump } from '../../../core/trip-dump';
import { TripStore } from '../../../core/trip-store';
import { SyncButton } from '../sync-button/sync-button';
import { TripImport } from '../trip-import/trip-import';

@Component({
  imports: [DatePipe, RouterLink, SyncButton, TripImport],
  selector: 'app-sync-page',
  styleUrl: './sync-page.scss',
  templateUrl: './sync-page.html',
})
export class SyncPage {
  protected readonly store = inject(TripStore);
  readonly #notifier = inject(Notifier);
  readonly #document = inject(DOCUMENT);
  protected readonly persisted = signal<boolean | null>(null);

  constructor() {
    void navigator.storage?.persisted?.().then((value) => this.persisted.set(value));
  }

  protected async requestPersistence(): Promise<void> {
    const granted = (await navigator.storage?.persist?.()) ?? false;
    this.persisted.set(granted);
    this.#notifier.show({
      text: granted
        ? 'Speicher ist geschützt'
        : 'Der Browser hat das abgelehnt. Installiere die App und versuch es erneut.',
    });
  }

  protected async restore(trip: TripState): Promise<void> {
    try {
      await this.store.revise(trip.current, trip.heads, { deleted: false });
      this.#notifier.show({ text: 'Fahrt wiederhergestellt' });
    } catch (error) {
      console.error(error);
      this.#notifier.show({
        text: 'Das konnte nicht gespeichert werden. Versuch es bitte erneut.',
      });
    }
  }

  protected async exportJson(): Promise<void> {
    const name = `mmobiltracker-${toLocalIsoDate(new Date())}.json`;
    const json = serializeDump(await this.store.exportAll());
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = this.#document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    // Revoking right away would cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
