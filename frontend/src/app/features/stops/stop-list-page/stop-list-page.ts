import { I18nPluralPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TripStore } from '../../../core/trip-store';

/** Every stop as it was typed, so that duplicates and typos stand out. */
@Component({
  imports: [I18nPluralPipe, RouterLink],
  selector: 'app-stop-list-page',
  styleUrl: './stop-list-page.scss',
  templateUrl: './stop-list-page.html',
})
export class StopListPage {
  protected readonly store = inject(TripStore);

  protected readonly stopCountMapping: Record<string, string> = {
    '=1': '# Haltestelle',
    other: '# Haltestellen',
  };
}
