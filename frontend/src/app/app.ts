import { Component, DOCUMENT, Injector, afterNextRender, inject } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { AppUpdate } from './core/app-update';
import { Notifier } from './core/notifier';
import { TripStore } from './core/trip-store';

@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  protected readonly update = inject(AppUpdate);
  protected readonly notifier = inject(Notifier);
  protected readonly store = inject(TripStore);

  constructor() {
    const document = inject(DOCUMENT);
    const injector = inject(Injector);
    let first = true;
    inject(Router).events.subscribe((event) => {
      if (!(event instanceof NavigationEnd)) return;
      // Screen reader and keyboard users start at the top of the new page.
      if (!first) {
        afterNextRender(() => document.querySelector('h1')?.focus({ preventScroll: true }), {
          injector,
        });
      }
      first = false;
    });
  }
}
