import { registerLocaleData } from '@angular/common';
import localeDe from '@angular/common/locales/de';
import { DEFAULT_CURRENCY_CODE, LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { createRevision, type TripContent } from '@mmobiltracker/shared';
import { TRIP_DB, TripDb } from '../../../core/trip-db';
import { TripStore } from '../../../core/trip-store';
import { TripListPage } from './trip-list-page';

registerLocaleData(localeDe);

let dbCounter = 0;
let revisionCounter = 0;

const trip = (date: string, deleted = false) => {
  const content: TripContent = {
    from: { name: 'HTWK', city: 'Leipzig' },
    to: { name: 'Augustusplatz', city: 'Leipzig' },
    date,
    priceCents: null,
    comment: null,
  };
  const n = ++revisionCounter;
  return {
    ...createRevision(`trip-${n}`, content, {
      id: `rev-${n}`,
      createdAt: `2026-11-30T10:00:${String(n % 60).padStart(2, '0')}.000Z`,
    }),
    deleted,
  };
};

describe('TripListPage', () => {
  let db: TripDb;
  let store: TripStore;

  beforeEach(async () => {
    db = new TripDb(`trip-list-page-test-${++dbCounter}`);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: TRIP_DB, useValue: db },
        { provide: LOCALE_ID, useValue: 'de-DE' },
        { provide: DEFAULT_CURRENCY_CODE, useValue: 'EUR' },
      ],
    });
    store = TestBed.inject(TripStore);
    await store.ready;
  });

  it('shows the trip count per month with singular and plural labels', async () => {
    await db.addFromServer([
      trip('2026-11-28'),
      trip('2026-11-20'),
      trip('2026-11-15'),
      trip('2026-11-10'),
      trip('2026-11-01'),
      trip('2026-11-02', true),
      trip('2026-10-12'),
    ]);
    await store.refresh();

    const fixture = TestBed.createComponent(TripListPage);
    await fixture.whenStable();

    const headings = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('h2'),
      (heading) => heading.textContent?.trim(),
    );
    expect(headings).toEqual(['November 2026 (5 Fahrten)', 'Oktober 2026 (1 Fahrt)']);
  });

  it('shows the full monthly count even when the month is split by pagination', async () => {
    const revisions = Array.from({ length: 105 }, () => trip('2026-11-15'));
    await db.addFromServer(revisions);
    await store.refresh();

    const fixture = TestBed.createComponent(TripListPage);
    await fixture.whenStable();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('h2')?.textContent?.trim()).toBe('November 2026 (105 Fahrten)');
    expect(host.querySelectorAll('article')).toHaveLength(100);

    const moreButton = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Ältere Fahrten anzeigen'),
    );
    moreButton?.click();
    await fixture.whenStable();

    expect(host.querySelector('h2')?.textContent?.trim()).toBe('November 2026 (105 Fahrten)');
    expect(host.querySelectorAll('article')).toHaveLength(105);
  });
});
