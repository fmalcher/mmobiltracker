import { Service, inject, signal } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';

export interface Notice {
  text: string;
  action?: { label: string; run: () => void };
}

/** One message at a time. Stays until closed or the next navigation, so nobody has to hurry. */
@Service()
export class Notifier {
  readonly #noticeSignal = signal<Notice | null>(null);
  readonly notice = this.#noticeSignal.asReadonly();

  constructor() {
    inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationStart) this.close();
    });
  }

  show(notice: Notice): void {
    this.#noticeSignal.set(notice);
  }

  close(): void {
    this.#noticeSignal.set(null);
  }
}
