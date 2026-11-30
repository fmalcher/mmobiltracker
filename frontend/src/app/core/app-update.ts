import { Service, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';

/** Offers a new app version. Never reloads on its own, the user may be typing. */
@Service()
export class AppUpdate {
  readonly #updates = inject(SwUpdate);
  readonly available = signal(false);

  constructor() {
    if (!this.#updates.isEnabled) return;
    this.#updates.versionUpdates.subscribe((event) => {
      if (event.type === 'VERSION_READY') this.available.set(true);
    });
    this.#updates.unrecoverable.subscribe(() => this.available.set(true));
  }

  apply(): void {
    location.reload();
  }
}
