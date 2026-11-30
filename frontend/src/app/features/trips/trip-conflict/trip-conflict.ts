import { Component, input, output } from '@angular/core';
import type { TripRevision } from '@mmobiltracker/shared';
import { TripDetails } from '../trip-details/trip-details';

@Component({
  imports: [TripDetails],
  selector: 'app-trip-conflict',
  styleUrl: './trip-conflict.scss',
  templateUrl: './trip-conflict.html',
})
export class TripConflict {
  readonly versions = input.required<readonly TripRevision[]>();
  readonly chosen = output<TripRevision>();
}
