import { DatePipe, formatDate } from '@angular/common';
import { Component, DOCUMENT, inject, LOCALE_ID, signal } from '@angular/core';
import { toLocalIsoDate, type TripState } from '@mmobiltracker/shared';
import { EditLock } from '../../../core/edit-lock';
import { Notifier } from '../../../core/notifier';
import { serializeDump } from '../../../core/trip-dump';
import { EDIT_HOURS } from '../../../core/trip-lock';
import { TripStore } from '../../../core/trip-store';
import { SyncButton } from '../../sync/sync-button/sync-button';
import { TripImport } from '../trip-import/trip-import';

@Component({
  imports: [DatePipe, SyncButton, TripImport],
  selector: 'app-settings-page',
  styleUrl: './settings-page.scss',
  templateUrl: './settings-page.html',
})
export class SettingsPage {
  protected readonly store = inject(TripStore);
  protected readonly editLock = inject(EditLock);
  protected readonly editHours = EDIT_HOURS;
  readonly #notifier = inject(Notifier);
  readonly #document = inject(DOCUMENT);
  readonly #locale = inject(LOCALE_ID);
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

  protected toggleEditLock(input: HTMLInputElement): void {
    if (this.editLock.setEnabled(input.checked)) return;
    input.checked = this.editLock.enabled();
    this.#notifier.show({
      text: 'Die Einstellung konnte nicht gespeichert werden. Versuch es bitte erneut.',
    });
  }

  protected async restore(trip: TripState): Promise<void> {
    const { from, to, date } = trip.current;
    const day = formatDate(date, 'dd.MM.yyyy', this.#locale);
    if (
      !confirm(`Möchtest du die Fahrt von ${from.name} nach ${to.name} am ${day} wiederherstellen?`)
    ) {
      return;
    }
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
