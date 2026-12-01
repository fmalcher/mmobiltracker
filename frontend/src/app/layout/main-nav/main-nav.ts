import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { TripStore } from '../../core/trip-store';

@Component({
  imports: [RouterLink, RouterLinkActive],
  selector: 'app-main-nav',
  styleUrl: './main-nav.scss',
  templateUrl: './main-nav.html',
})
export class MainNav {
  readonly #store = inject(TripStore);
  protected readonly open = computed(
    () => this.#store.pendingCount() + this.#store.rejectedCount(),
  );

  /** The icons are stroked paths in a 24 x 24 box. */
  protected readonly items = [
    {
      path: '/trips',
      label: 'Fahrten',
      icon: 'M8 4h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3ZM5 12h14M8.5 15h.01M15.5 15h.01M8 18l-2 3M16 18l2 3',
    },
    {
      path: '/stops',
      label: 'Haltestellen',
      icon: 'M12 21s-7-6-7-11.5a7 7 0 0 1 14 0C19 15 12 21 12 21ZM9.5 9.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
    },
    {
      path: '/settings',
      label: 'Einstellungen',
      icon: 'M3 7h8M15 7h6M3 17h4M11 17h10M11 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
    },
    {
      path: '/trips/new',
      label: 'Neue Fahrt',
      icon: 'M12 5v14M5 12h14',
    },
  ];
}
