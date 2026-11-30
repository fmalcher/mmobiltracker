import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, input, output } from '@angular/core';
import type { TripRevision } from '@mmobiltracker/shared';

@Component({
  imports: [CurrencyPipe, DatePipe],
  selector: 'app-trip-conflict',
  styleUrl: './trip-conflict.scss',
  templateUrl: './trip-conflict.html',
})
export class TripConflict {
  readonly versions = input.required<readonly TripRevision[]>();
  readonly chosen = output<TripRevision>();
}
