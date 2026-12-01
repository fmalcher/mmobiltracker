import { buildTrips, createRevision, reviseTrip } from '@mmobiltracker/shared';
import { isLocked } from './trip-lock';

const stop = { name: 'A', city: 'Leipzig' };
const recorded = '2026-10-01T10:00:00.000Z';
const limit = Date.parse('2026-10-01T22:00:00.000Z');
const revision = (createdAt: string, date = '2026-10-01') =>
  createRevision(
    't',
    { from: stop, to: stop, date, priceCents: null, comment: null },
    { id: 'r1', createdAt },
  );

describe('isLocked', () => {
  it('locks only after 12 full hours', () => {
    const [trip] = buildTrips([revision(recorded)]);
    expect(isLocked(trip!, limit)).toBe(false);
    expect(isLocked(trip!, limit + 1)).toBe(true);
  });
  it('does not lock shortly before the limit', () => {
    const [trip] = buildTrips([revision(recorded)]);
    expect(isLocked(trip!, limit - 1)).toBe(false);
    expect(isLocked(trip!, Date.parse(recorded) + 60 * 1000)).toBe(false);
  });
  it('ignores the date of the trip', () => {
    const [trip] = buildTrips([revision(recorded, '2020-01-01')]);
    expect(isLocked(trip!, limit)).toBe(false);
  });
  it('is not extended by an edit', () => {
    const first = revision(recorded);
    const context = { id: 'r2', createdAt: '2026-10-01T20:00:00.000Z' };
    const [trip] = buildTrips([first, reviseTrip(first, [first], { priceCents: 1 }, context)]);
    expect(isLocked(trip!, limit + 1)).toBe(true);
  });
  it('does not lock if the timestamp is unreadable', () => {
    const [trip] = buildTrips([revision('?')]);
    expect(isLocked(trip!, limit + 1)).toBe(false);
  });
});
