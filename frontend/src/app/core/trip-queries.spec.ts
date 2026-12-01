import { buildTrips, createRevision, type TripContent } from '@mmobiltracker/shared';
import {
  collectCities,
  groupStopsByCity,
  collectStops,
  groupByMonth,
  sortTrips,
  suggestStops,
} from './trip-queries';

let n = 0;
const trip = (from: string, to: string, date = '2026-11-01', city = 'Leipzig') => {
  const content: TripContent = {
    from: { name: from, city },
    to: { name: to, city },
    date,
    priceCents: null,
    comment: null,
  };
  const id = `r${++n}`;
  return createRevision(`t${n}`, content, { id, createdAt: `2026-11-30T10:00:${10 + n}Z` });
};

describe('trip queries', () => {
  it('ranks stops by frequency, then last use', () => {
    const trips = buildTrips([
      trip('HTWK', 'Südplatz', '2026-11-01'),
      trip('Markt', 'HTWK', '2026-11-03'),
      trip('htwk', 'Südplatz', '2026-11-02'),
    ]);
    expect(collectStops(trips).map((s) => [s.name.toLowerCase(), s.count])).toEqual([
      ['htwk', 3],
      ['südplatz', 2],
      ['markt', 1],
    ]);
  });
  it('keeps equal names in different cities apart', () => {
    const trips = buildTrips([trip('Hbf', 'Markt'), trip('Hbf', 'Markt', '2026-11-02', 'Halle')]);
    expect(collectStops(trips)).toHaveLength(4);
    expect(collectCities(trips)).toEqual(expect.arrayContaining(['Leipzig', 'Halle']));
  });
  it('lists all stops as recorded, sorted by city and name', () => {
    const trips = buildTrips([
      trip('Südplatz', 'HTWK'),
      trip('htwk', 'Südplatz'),
      trip('Südplatz ', 'Ostplatz'),
      trip('Markt', 'Zoo', '2026-11-01', 'Halle'),
    ]);
    const groups = groupStopsByCity(trips).map(({ city, stops }) => ({
      city,
      stops: stops.map(({ name, count }) => [name, count]),
    }));
    expect(groups).toEqual([
      {
        city: 'Halle',
        stops: [
          ['Markt', 1],
          ['Zoo', 1],
        ],
      },
      {
        city: 'Leipzig',
        stops: [
          ['htwk', 1],
          ['HTWK', 1],
          ['Ostplatz', 1],
          ['Südplatz', 2],
          ['Südplatz ', 1],
        ],
      },
    ]);
  });
  it('offers Leipzig without any trips', () => expect(collectCities([])).toEqual(['Leipzig']));
  it('finds stops regardless of case and umlauts, start of name first', () => {
    const stops = collectStops(buildTrips([trip('Am Südplatz', 'Südplatz'), trip('Straße', 'X')]));
    expect(suggestStops(stops, 'SUD').map((s) => s.label)).toEqual(['Südplatz', 'Am Südplatz']);
    expect(suggestStops(stops, 'strasse').map((s) => s.label)).toEqual(['Straße']);
  });
  it('sorts newest first and groups by month with counts', () => {
    const trips = buildTrips([
      trip('A', 'B', '2026-10-31'),
      trip('C', 'D', '2026-11-02'),
      trip('E', 'F', '2026-11-15'),
    ]);
    expect(groupByMonth(sortTrips(trips)).map((g) => [g.month, g.trips.length, g.total])).toEqual([
      ['2026-11-01', 2, 2],
      ['2026-10-01', 1, 1],
    ]);
  });
  it('keeps the full monthly total when a page limit cuts through a month', () => {
    const trips = sortTrips(
      buildTrips([
        trip('A', 'B', '2026-11-10'),
        trip('C', 'D', '2026-11-05'),
        trip('E', 'F', '2026-10-20'),
        trip('G', 'H', '2026-10-15'),
        trip('I', 'J', '2026-10-01'),
        trip('K', 'L', '2026-09-25'),
      ]),
    );
    expect(groupByMonth(trips, 3).map((g) => [g.month, g.trips.length, g.total])).toEqual([
      ['2026-11-01', 2, 2],
      ['2026-10-01', 1, 3],
    ]);
  });
});
