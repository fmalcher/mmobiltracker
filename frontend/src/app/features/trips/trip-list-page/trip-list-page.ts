import { CurrencyPipe, DatePipe, I18nPluralPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { TripState } from '@mmobiltracker/shared';
import { EditLock } from '../../../core/edit-lock';
import { DEFAULT_CITY, groupByMonth } from '../../../core/trip-queries';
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

  protected readonly defaultCity = DEFAULT_CITY;
  protected readonly tripCountMapping: Record<string, string> = {
    '=1': '# Fahrt',
    other: '# Fahrten',
  };

  protected openLabel(trip: TripState): string {
    if (trip.conflict) return 'Version auswählen';
    return this.#editLock.applies(trip) ? 'Ansehen' : 'Bearbeiten';
  }

  protected showMore(): void {
    this.#limit.update((limit) => limit + PAGE);
  }
}
