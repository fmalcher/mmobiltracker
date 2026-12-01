import type { Stop, TripState } from '@mmobiltracker/shared';

export const DEFAULT_CITY = 'Leipzig';
export const FAVORITE_COUNT = 6;
const SUGGESTION_COUNT = 6;

export interface RankedStop extends Stop {
  count: number;
  lastUsed: string;
}

export interface CountedStop extends Stop {
  count: number;
}

export interface CityGroup {
  city: string | null;
  stops: CountedStop[];
}

export interface Suggestion {
  label: string;
  detail?: string;
  stop?: Stop;
}

export interface TripGroup {
  /** First day of the month, 'YYYY-MM-01'. */
  month: string;
  trips: TripState[];
  /** Total trips in this month, even when truncated by a page limit. */
  total: number;
}

/** Newest first. Unreadable trips of a newer app version go to the top. */
export function sortTrips(trips: readonly TripState[]): TripState[] {
  const key = (trip: TripState) =>
    (trip.readable ? trip.current.date : '9999-99-99') + trip.recordedAt;
  return [...trips].sort((a, b) => compare(key(b), key(a)));
}

export function groupByMonth(trips: readonly TripState[], limit = Infinity): TripGroup[] {
  const groups: TripGroup[] = [];
  let shown = 0;
  for (const trip of trips) {
    const month = `${trip.current.date.slice(0, 7)}-01`;
    const last = groups.at(-1);
    if (last?.month === month) {
      last.total++;
      if (shown < limit) {
        last.trips.push(trip);
        shown++;
      }
    } else if (shown < limit) {
      groups.push({ month, trips: [trip], total: 1 });
      shown++;
    } else {
      break;
    }
  }
  return groups;
}

/** All used stops, most frequently used first, ties by last use. */
export function collectStops(trips: readonly TripState[]): RankedStop[] {
  const stops = new Map<string, RankedStop>();
  for (const { current, readable } of trips) {
    if (!readable) continue;
    for (const { name, city } of [current.from, current.to]) {
      const key = JSON.stringify([name.trim().toLowerCase(), city?.trim().toLowerCase() ?? null]);
      const known = stops.get(key);
      if (!known) {
        stops.set(key, {
          name: name.trim(),
          city: city === null ? null : city.trim(),
          count: 1,
          lastUsed: current.date,
        });
      } else {
        known.count++;
        if (current.date > known.lastUsed) known.lastUsed = current.date;
      }
    }
  }
  return [...stops.values()].sort(
    (a, b) =>
      b.count - a.count ||
      compare(b.lastUsed, a.lastUsed) ||
      a.name.localeCompare(b.name, 'de') ||
      (a.city ?? '').localeCompare(b.city ?? '', 'de'),
  );
}

/**
 * All stops exactly as recorded, by city and name. Unlike `collectStops` this keeps
 * differences in case or whitespace apart, because it exists to find them.
 */
export function groupStopsByCity(trips: readonly TripState[]): CityGroup[] {
  const cities = new Map<string | null, Map<string, CountedStop>>();
  for (const { current, readable } of trips) {
    if (!readable) continue;
    for (const { name, city } of [current.from, current.to]) {
      const stops = cities.get(city) ?? new Map<string, CountedStop>();
      cities.set(city, stops);
      const known = stops.get(name);
      if (known) known.count++;
      else stops.set(name, { name, city, count: 1 });
    }
  }
  return [...cities]
    .map(([city, stops]) => ({
      city,
      stops: [...stops.values()].sort((a, b) => a.name.localeCompare(b.name, 'de')),
    }))
    .sort((a, b) =>
      a.city === null || b.city === null
        ? Number(a.city === null) - Number(b.city === null)
        : a.city.localeCompare(b.city, 'de'),
    );
}

export function collectCities(trips: readonly TripState[]): string[] {
  const counts = new Map<string, { city: string; count: number }>();
  for (const { city, count } of collectStops(trips)) {
    if (city === null) continue;
    const known = counts.get(city.toLowerCase());
    if (known) known.count += count;
    else counts.set(city.toLowerCase(), { city, count });
  }
  if (!counts.has(DEFAULT_CITY.toLowerCase())) {
    counts.set(DEFAULT_CITY.toLowerCase(), { city: DEFAULT_CITY, count: 0 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).map(({ city }) => city);
}

export function suggestStops(stops: readonly RankedStop[], query: string): Suggestion[] {
  return rank(stops, query, (stop) => stop.name).map(({ name, city }) => ({
    label: name,
    ...(city !== null && { detail: city }),
    stop: { name, city },
  }));
}

export function suggestCities(cities: readonly string[], query: string): Suggestion[] {
  return rank(cities, query, (city) => city).map((label) => ({ label }));
}

/** Matches at the start come first, then at word starts, then anywhere. Keeps the given order. */
function rank<T>(items: readonly T[], query: string, text: (item: T) => string): T[] {
  const needle = fold(query);
  return items
    .map((item) => {
      const hay = fold(text(item));
      const at = hay.indexOf(needle);
      const wordStart = at > 0 && new RegExp('[\\s\\-/.,(]').test(hay[at - 1]!);
      return { item, score: at === 0 ? 0 : wordStart ? 1 : at > 0 ? 2 : -1 };
    })
    .filter(({ score }) => score >= 0)
    .sort((a, b) => a.score - b.score)
    .slice(0, SUGGESTION_COUNT)
    .map(({ item }) => item);
}

const fold = (text: string) =>
  text.trim().toLowerCase().replaceAll('ß', 'ss').normalize('NFD').replace(/\p{M}/gu, '');

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
