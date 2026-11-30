export interface Fare {
  label: string;
  priceCents: number;
}

/** Only prefill the price field. Labels are not stored with a trip. */
export const FARES: readonly Fare[] = [
  { label: 'LVB Einzelfahrt', priceCents: 380 },
  { label: 'LVB Kurzstrecke', priceCents: 250 },
];
