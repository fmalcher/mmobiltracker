import { registerLocaleData } from '@angular/common';
import localeDe from '@angular/common/locales/de';
import { DEFAULT_CURRENCY_CODE, LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { createRevision, type TripContent } from '@mmobiltracker/shared';
import { EditLock } from '../../../core/edit-lock';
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

const HOUR = 60 * 60 * 1000;

/** A trip first recorded `hoursAgo` hours ago; `price` tells several trips apart. */
const tripAt = (hoursAgo: number, tripId: string, price: number | null = null) => {
  const n = ++revisionCounter;
  return createRevision(
    tripId,
    {
      from: { name: 'HTWK', city: 'Leipzig' },
      to: { name: 'Augustusplatz', city: 'Leipzig' },
      date: '2026-11-15',
      priceCents: price,
      comment: null,
    },
    { id: `rev-${n}`, createdAt: new Date(Date.now() - hoursAgo * HOUR).toISOString() },
  );
};

describe('TripListPage', () => {
  let db: TripDb;
  let store: TripStore;

  beforeEach(async () => {
    localStorage.clear();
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

  describe('actions', () => {
    const render = async (...revisions: ReturnType<typeof tripAt>[]) => {
      await db.addFromServer(revisions);
      await store.refresh();
      const fixture = TestBed.createComponent(TripListPage);
      await fixture.whenStable();
      const host = fixture.nativeElement as HTMLElement;
      return {
        host,
        links: Array.from(host.querySelectorAll('article a'), (a) => a.textContent?.trim()),
      };
    };

    afterEach(() => localStorage.clear());

    it('offers editing and a return trip for a trip within 12 hours', async () => {
      const { links } = await render(tripAt(11, 'a'));
      expect(links).toEqual(['Bearbeiten', '⇄ Rückfahrt erfassen']);
    });

    it('shows no actions at all for a locked trip', async () => {
      const { host, links } = await render(tripAt(13, 'a'));
      expect(links).toEqual([]);
      expect(host.querySelectorAll('article')).toHaveLength(1);
      expect(host.textContent).not.toContain('Ansehen');
    });

    it('offers only choosing a version for a locked trip in conflict', async () => {
      const { links } = await render(tripAt(13, 'a', 100), tripAt(13, 'a', 200));
      expect(links).toEqual(['Version auswählen']);
    });

    it('offers choosing a version and a return trip for an unlocked trip in conflict', async () => {
      const { links } = await render(tripAt(1, 'a', 100), tripAt(1, 'a', 200));
      expect(links).toEqual(['Version auswählen', '⇄ Rückfahrt erfassen']);
    });

    it('shows no actions but a badge for a trip of a newer app version', async () => {
      const { host, links } = await render({ ...tripAt(1, 'a'), schemaVersion: 999 });
      expect(links).toEqual([]);
      expect(host.textContent).toContain('App-Update nötig');
    });

    it('shows no actions for a newer app version even in conflict', async () => {
      const { host, links } = await render(
        { ...tripAt(1, 'a', 100), schemaVersion: 999 },
        tripAt(1, 'a', 200),
      );
      expect(links).toEqual([]);
      expect(host.textContent).toContain('App-Update nötig');
      expect(host.textContent).toContain('Mehrere Versionen');
    });

    it('offers editing and a return trip for an old trip while the edit lock is off', async () => {
      TestBed.inject(EditLock).setEnabled(false);
      const { links } = await render(tripAt(13, 'a'));
      expect(links).toEqual(['Bearbeiten', '⇄ Rückfahrt erfassen']);
    });
  });

  describe('cities', () => {
    const cityTrip = (fromCity: string | null, toCity: string | null) => {
      const n = ++revisionCounter;
      return createRevision(
        `city-${n}`,
        {
          from: { name: 'Hauptbahnhof', city: fromCity },
          to: { name: 'Markt', city: toCity },
          date: '2026-11-15',
          priceCents: null,
          comment: null,
        },
        { id: `rev-${n}`, createdAt: new Date().toISOString() },
      );
    };

    /** Normalized full text of both route stops, including the screen-reader prefixes. */
    const stops = async (fromCity: string | null, toCity: string | null) => {
      await db.addFromServer([cityTrip(fromCity, toCity)]);
      await store.refresh();
      const fixture = TestBed.createComponent(TripListPage);
      await fixture.whenStable();
      const host = fixture.nativeElement as HTMLElement;
      expect(host.innerHTML).not.toContain('null');
      return Array.from(host.querySelectorAll('.route__stop'), (stop) =>
        stop.textContent?.replace(/\s+/g, ' ').trim(),
      );
    };

    const cases: [string | null, string | null, string, string][] = [
      ['Leipzig', 'Leipzig', 'Von Hauptbahnhof', 'nach Markt'],
      ['Berlin', 'Berlin', 'Von Berlin Hauptbahnhof', 'nach Berlin Markt'],
      ['Leipzig', 'Berlin', 'Von Leipzig Hauptbahnhof', 'nach Berlin Markt'],
      ['Berlin', 'Leipzig', 'Von Berlin Hauptbahnhof', 'nach Leipzig Markt'],
      [null, null, 'Von Hauptbahnhof', 'nach Markt'],
      ['Leipzig', null, 'Von Leipzig Hauptbahnhof', 'nach Markt'],
      [null, 'Leipzig', 'Von Hauptbahnhof', 'nach Leipzig Markt'],
      ['Berlin', null, 'Von Berlin Hauptbahnhof', 'nach Markt'],
      [null, 'Berlin', 'Von Hauptbahnhof', 'nach Berlin Markt'],
    ];

    for (const [from, to, expectedFrom, expectedTo] of cases) {
      it(`shows ${from} -> ${to} as "${expectedFrom}" and "${expectedTo}"`, async () => {
        expect(await stops(from, to)).toEqual([expectedFrom, expectedTo]);
      });
    }

    it('puts each city in its own element without parentheses', async () => {
      await stops('Berlin', 'Hamburg');
      const fixture = TestBed.createComponent(TripListPage);
      await fixture.whenStable();
      const cities = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('.route__city'),
        (city) => city.textContent,
      );
      expect(cities).toEqual(['Berlin', 'Hamburg']);
    });
  });
});
