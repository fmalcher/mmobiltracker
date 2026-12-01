import { CurrencyPipe, DatePipe, I18nPluralPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Stop, TripState } from '@mmobiltracker/shared';
import { EditLock } from '../../../core/edit-lock';
import { DEFAULT_CITY, groupByMonth, OTHER_CITY } from '../../../core/trip-queries';
import { TripStore } from '../../../core/trip-store';
import { SyncButton } from '../../sync/sync-button/sync-button';

const PAGE = 100;

@Component({
  imports: [CurrencyPipe, DatePipe, I18nPluralPipe, RouterLink, SyncButton],
  selector: 'app-trip-list-page',
  styleUrl: './trip-list-page.scss',
  templateUrl: './trip-list-page.html',
})
export class TripListPage {
  protected readonly store = inject(TripStore);
  readonly #editLock = inject(EditLock);
  readonly #limit = signal(PAGE);

  readonly #readable = computed(() => this.store.trips().filter((trip) => trip.readable));
  protected readonly unreadableCount = computed(
    () => this.store.trips().length - this.#readable().length,
  );
  protected readonly groups = computed(() => groupByMonth(this.#readable(), this.#limit()));
  protected readonly hasMore = computed(() => this.#readable().length > this.#limit());

  protected readonly tripCountMapping: Record<string, string> = {
    '=1': '# Fahrt',
    other: '# Fahrten',
  };

  /** The default city is only left out if the whole trip stays within it. */
  protected showCity(stop: Stop, otherStop: Stop): boolean {
    if (stop.city === OTHER_CITY) return false;
    return stop.city !== DEFAULT_CITY || otherStop.city !== DEFAULT_CITY;
  }

  protected openLabel(trip: TripState): string {
    return trip.conflict ? 'Version auswählen' : 'Bearbeiten';
  }

  protected canEdit(trip: TripState): boolean {
    return !trip.readOnly && !this.#editLock.applies(trip);
  }

  /** The edit lock does not apply to resolving conflicts. */
  protected canOpen(trip: TripState): boolean {
    return this.canEdit(trip) || (trip.conflict && !trip.readOnly);
  }

  protected showMore(): void {
    this.#limit.update((limit) => limit + PAGE);
  }
}
