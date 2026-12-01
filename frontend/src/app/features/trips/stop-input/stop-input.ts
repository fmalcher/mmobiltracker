import { Component, computed, inject, input } from '@angular/core';
import { FormField, type FieldTree } from '@angular/forms/signals';
import type { Stop } from '@mmobiltracker/shared';
import {
  DEFAULT_CITY,
  FAVORITE_COUNT,
  suggestCities,
  suggestStops,
  type Suggestion,
} from '../../../core/trip-queries';
import { TripStore } from '../../../core/trip-store';
import { Autocomplete } from '../../../shared/autocomplete/autocomplete';

/** The form model of a stop; an empty city stands for no city. */
export interface StopFormValue {
  name: string;
  city: string;
}

@Component({
  imports: [Autocomplete, FormField],
  selector: 'app-stop-input',
  styleUrl: './stop-input.scss',
  templateUrl: './stop-input.html',
})
export class StopInput {
  readonly #store = inject(TripStore);

  readonly field = input.required<FieldTree<StopFormValue>>();
  readonly legend = input.required<string>();
  readonly idPrefix = input.required<string>();

  protected readonly favorites = computed(() => this.#store.stops().slice(0, FAVORITE_COUNT));
  protected readonly searchStops = (query: string) => suggestStops(this.#store.stops(), query);
  protected readonly searchCities = (query: string) => suggestCities(this.#store.cities(), query);
  protected readonly defaultCity = DEFAULT_CITY;

  protected isSelected({ name, city }: Stop): boolean {
    const value = this.field()().value();
    return value.name.trim() === name && value.city.trim() === (city ?? '');
  }

  protected select({ name, city }: Stop): void {
    this.field()().value.set({ name, city: city ?? '' });
  }

  protected onPicked({ stop }: Suggestion): void {
    if (stop) this.select(stop);
  }
}
