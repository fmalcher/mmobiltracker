import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DEFAULT_CITY, groupByMonth } from '../../../core/trip-queries';
import { TripStore } from '../../../core/trip-store';
import { SyncButton } from '../../sync/sync-button/sync-button';

const PAGE = 100;

@Component({
  imports: [CurrencyPipe, DatePipe, RouterLink, SyncButton],
  selector: 'app-trip-list-page',
  styleUrl: './trip-list-page.scss',
  templateUrl: './trip-list-page.html',
})
export class TripListPage {
  protected readonly store = inject(TripStore);
  readonly #limit = signal(PAGE);

  readonly #readable = computed(() => this.store.trips().filter((trip) => trip.readable));
  protected readonly unreadableCount = computed(
    () => this.store.trips().length - this.#readable().length,
  );
  protected readonly groups = computed(() =>
    groupByMonth(this.#readable().slice(0, this.#limit())),
  );
  protected readonly hasMore = computed(() => this.#readable().length > this.#limit());

  protected readonly defaultCity = DEFAULT_CITY;

  protected showMore(): void {
    this.#limit.update((limit) => limit + PAGE);
  }
}
