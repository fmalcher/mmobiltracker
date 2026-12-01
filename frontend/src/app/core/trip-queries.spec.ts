import { buildTrips, createRevision, type Stop, type TripContent } from '@mmobiltracker/shared';
import {
  collectCities,
  groupStopsByCity,
  collectStops,
  groupByMonth,
  sortTrips,
  suggestStops,
} from './trip-queries';

let n = 0;
const trip = (from: string, to: string, date = '2026-11-01', city: string | null = 'Leipzig') => {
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

const stopTrip = (from: Stop, to: Stop, date = '2026-11-01') => {
  const id = `r${++n}`;
  return createRevision(`t${n}`, { from, to, date, priceCents: null, comment: null }, { id, createdAt: `2026-11-30T10:00:${10 + n}Z` });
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
  describe('stops without a city', () => {
    const cityless = () =>
      buildTrips([
        trip('Hbf', 'Markt', '2026-11-01', null),
        trip('Hbf', 'Markt', '2026-11-02', null),
        trip('Hbf', 'Markt', '2026-11-03', 'Leipzig'),
      ]);

    it('keeps the same name with and without a city apart', () => {
      const stops = collectStops(cityless());
      expect(stops).toHaveLength(4);
      expect(stops.filter((s) => s.name === 'Hbf').map((s) => [s.city, s.count]).sort()).toEqual([
        [null, 2],
        ['Leipzig', 1],
      ]);
    });
    it('keeps a city named "Ohne Stadt" or "null" apart from no city', () => {
      const trips = buildTrips([
        stopTrip({ name: 'Hbf', city: null }, { name: 'Hbf', city: 'Ohne Stadt' }),
        stopTrip({ name: 'Hbf', city: 'null' }, { name: 'Hbf', city: 'NULL ' }),
      ]);
      const stops = collectStops(trips);
      expect(stops.map((s) => JSON.stringify(s.city)).sort()).toEqual(['"Ohne Stadt"', '"null"', 'null']);
      expect(stops.find((s) => s.city === 'null')?.count).toBe(2);
      expect(groupStopsByCity(trips).map((g) => g.city)).toEqual(['null', 'NULL ', 'Ohne Stadt', null]);
    });
    it('lists the group without a city last', () => {
      const groups = groupStopsByCity(
        buildTrips([trip('Zoo', 'Hbf', '2026-11-01', null), trip('Markt', 'Hbf', '2026-11-01', 'Halle'), trip('A', 'B', '2026-11-01', 'Zwickau')]),
      );
      expect(groups.map((g) => g.city)).toEqual(['Halle', 'Zwickau', null]);
      expect(groups.at(-1)?.stops.map((s) => s.name)).toEqual(['Hbf', 'Zoo']);
    });
    it('offers no empty city but still Leipzig', () => {
      expect(collectCities(buildTrips([trip('A', 'B', '2026-11-01', null)]))).toEqual(['Leipzig']);
      const mixed = buildTrips([trip('A', 'B', '2026-11-01', null), trip('A', 'B', '2026-11-02', 'Halle')]);
      expect(collectCities(mixed)).toEqual(expect.arrayContaining(['Halle', 'Leipzig']));
      expect(collectCities(mixed)).not.toContain(null);
      expect(collectCities(mixed)).toHaveLength(2);
    });
    it('suggests such stops without detail and with city null', () => {
      const suggestions = suggestStops(collectStops(buildTrips([trip('Marktplatz', 'Hof', '2026-11-01', null), trip('Marktstraße', 'Hof', '2026-11-01', 'Halle')])), 'markt');
      const cityless = suggestions.find((s) => s.label === 'Marktplatz')!;
      expect(cityless).toEqual({ label: 'Marktplatz', stop: { name: 'Marktplatz', city: null } });
      expect('detail' in cityless).toBe(false);
      expect(suggestions.find((s) => s.label === 'Marktstraße')).toMatchObject({ detail: 'Halle', stop: { city: 'Halle' } });
    });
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
