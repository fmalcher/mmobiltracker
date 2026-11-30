import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import type { TripRevision } from '@mmobiltracker/shared';

@Component({
  imports: [CurrencyPipe, DatePipe],
  selector: 'app-trip-details',
  styleUrl: './trip-details.scss',
  templateUrl: './trip-details.html',
})
export class TripDetails {
  readonly revision = input.required<TripRevision>();
}
