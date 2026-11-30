import { describe, expect, it } from 'vitest';
import * as s from './index.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rev = (n: number, parents: number[] = [], extra: object = {}): s.TripRevision => ({
  id: uuid(n), tripId: uuid(999), parents: parents.map(uuid), createdAt: '2026-11-30T10:00:00.000Z',
  schemaVersion: 1, deleted: false, from: { name: 'HTWK', city: 'Leipzig' },
  to: { name: 'Südplatz', city: 'Leipzig' }, date: '2026-11-30', priceCents: null, comment: null, ...extra,
});
const one = (...revisions: s.TripRevision[]) => s.buildTrips(revisions)[0]!;

describe('revisions', () => {
  it('shows the latest revision regardless of arrival order', () => {
    const state = one(rev(2, [1], { date: '2026-11-29' }), rev(1));
    expect(state.current.id).toBe(uuid(2));
    expect(state.conflict).toBe(false);
  });
  it('detects a fork and resolves it by merging all heads', () => {
    const forks = [rev(1), rev(2, [1], { priceCents: 380 }), rev(3, [1], { priceCents: 250 })];
    expect(one(...forks).conflict).toBe(true);
    const merged = s.reviseTrip(forks[1]!, one(...forks).heads, {}, { id: uuid(4), createdAt: rev(1).createdAt });
    const state = one(...forks, merged);
    expect(state.conflict).toBe(false);
    expect(state.current.priceCents).toBe(380);
  });
  it('collapses equal heads but keeps all of them as parents', () => {
    const state = one(rev(1), rev(2, [1], { priceCents: 380 }), rev(3, [1], { priceCents: 380 }));
    expect(state.conflict).toBe(false);
    expect(state.heads).toHaveLength(2);
  });
  it('keeps a trip visible when edit and delete collide', () => {
    const state = one(rev(1), rev(2, [1], { deleted: true }), rev(3, [1], { priceCents: 1 }));
    expect(state).toMatchObject({ conflict: true, deleted: false });
    expect(state.current.id).toBe(uuid(3));
  });
  it('does not overwrite a version that arrived during editing', () => {
    const base = rev(1);
    const edited = s.reviseTrip(base, [base], { priceCents: 5 }, { id: uuid(3), createdAt: base.createdAt });
    expect(one(base, rev(2, [1], { priceCents: 9 }), edited).versions).toHaveLength(2);
  });
  it('carries unknown fields, also nested ones', () => {
    const base = rev(1, [], { line: '11', from: { name: 'HTWK', city: 'Leipzig', platform: 'A' } });
    const next = s.reviseTrip(base, [base], { from: { name: 'Markt', city: 'Leipzig' } }, { id: uuid(2), createdAt: base.createdAt });
    expect(next).toMatchObject({ line: '11', from: { name: 'Markt', platform: 'A' } });
  });
  it('never writes to trips of a newer version', () => {
    const base = rev(1, [], { schemaVersion: 2 });
    expect(one(base).readOnly).toBe(true);
    expect(() => s.reviseTrip(base, [base], {}, { id: uuid(2), createdAt: '' })).toThrow();
  });
});

describe('validation', () => {
  it('accepts valid revisions including unknown fields', () => {
    expect(s.validateRevision(rev(1, [], { line: '11', comment: 'Vorlesung' }))).toBeNull();
  });
  it.each([
    [{ id: 'x' }, 'invalid-id'], [{ date: '2026-02-30' }, 'invalid-content'],
    [{ priceCents: 1.5 }, 'invalid-content'], [{ from: { name: ' ', city: 'L' } }, 'invalid-content'],
    [{ parents: [uuid(1)] }, 'invalid-parents'], [{ deleted: 0 }, 'invalid-deleted'],
    [{ comment: ' ' }, 'invalid-content'], [{ comment: 'x'.repeat(1001) }, 'invalid-content'], [{ comment: undefined }, 'invalid-content'],
  ])('rejects %j', (extra, reason) => {
    expect(s.validateRevision(rev(1, [], extra))).toBe(reason);
  });
  it('checks newer schema versions only structurally', () => {
    expect(s.validateRevision(rev(1, [], { schemaVersion: 2, from: 'changed' }))).toBeNull();
    expect(s.validateRevision(rev(1, [], { schemaVersion: 2, id: 'x' }))).toBe('invalid-id');
  });
});

describe('money and date', () => {
  it.each([[0, true], [380, true], [1.5, false], [-1, false], ['3', false]])('checks cents %j', (value, valid) =>
    expect(s.isPriceCents(value)).toBe(valid));
  it('uses the local date', () => expect(s.toLocalIsoDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05'));
});

describe('digest and reconcile', () => {
  it('is independent of order and runtime', async () => {
    expect(await s.digestIds(['b', 'a'])).toBe(await s.digestIds(['a', 'b', 'a']));
    expect(await s.digestIds([])).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
  it('compares independent of key order', () => {
    const r = rev(1);
    expect(s.sameRevision(r, Object.fromEntries(Object.entries(r).reverse()) as unknown as s.TripRevision)).toBe(true);
  });
  it('finds differences', () => expect(s.difference(['a', 'b'], ['b'])).toEqual(['a']));
});
