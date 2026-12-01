import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API, digestIds } from '@mmobiltracker/shared';
import { createApp } from './app.ts';
import { RevisionStore } from './revision-store.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rev = (n: number, extra: object = {}) => ({
  id: uuid(n), tripId: uuid(900 + n), parents: [], createdAt: '2026-11-30T10:00:00.000Z',
  schemaVersion: 2, deleted: false, from: { name: 'A', city: 'Leipzig' },
  to: { name: 'B', city: 'Leipzig' }, date: '2026-11-30', priceCents: null, comment: null, ...extra,
});

let dir: string, store: RevisionStore, app: FastifyInstance;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mmobil-'));
  store = new RevisionStore(join(dir, 'db.sqlite'));
  app = createApp({ store });
});
afterEach(async () => {
  await app.close();
  store.close();
  rmSync(dir, { recursive: true });
});
const push = async (...revisions: unknown[]) =>
  (await app.inject({ method: 'POST', url: API.push, payload: { revisions } })).json();

describe('push', () => {
  it('is idempotent', async () => {
    await push(rev(1));
    expect(await push(rev(1))).toEqual({ accepted: [uuid(1)], rejected: [] });
    expect(store.ids()).toEqual([uuid(1)]);
  });
  it('stores valid revisions even if others are invalid', async () => {
    const result = await push(rev(1), rev(2, { date: 'x' }), null, 5, rev(3));
    expect(result.accepted).toEqual([uuid(1), uuid(3)]);
    expect(result.rejected).toHaveLength(3);
  });
  it('never overwrites on id collision', async () => {
    await push(rev(1));
    expect((await push(rev(1, { priceCents: 1 }))).rejected).toEqual([{ id: uuid(1), reason: 'id-collision' }]);
    expect(store.get([uuid(1)])[0]?.priceCents).toBeNull();
  });
  it('keeps unknown fields and newer versions unchanged', async () => {
    const newer = rev(2, { schemaVersion: 3, from: ['x'], extra: { a: 1 } });
    await push(rev(1, { line: '11' }), newer);
    expect(store.get([uuid(1), uuid(2)])).toEqual([rev(1, { line: '11' }), newer]);
  });
  it('stores a revision without a city unchanged', async () => {
    const cityless = rev(1, { from: { name: 'A', city: null }, to: { name: 'B', city: null } });
    expect(await push(cityless)).toEqual({ accepted: [uuid(1)], rejected: [] });
    expect(store.get([uuid(1)])).toEqual([cityless]);
    const response = await app.inject({ method: 'POST', url: API.reconcile, payload: { ids: [] } });
    expect(response.json().revisions).toEqual([cityless]);
  });
  it('still accepts revisions of version 1', async () => {
    const old = rev(1, { schemaVersion: 1 });
    expect(await push(old)).toEqual({ accepted: [uuid(1)], rejected: [] });
    expect(store.get([uuid(1)])).toEqual([old]);
  });
  it.each([[undefined], [''], [' ']])('rejects the city %j', async (city) => {
    const from = city === undefined ? { name: 'A' } : { name: 'A', city };
    expect((await push(rev(1, { from }))).rejected).toEqual([{ id: uuid(1), reason: 'invalid-content' }]);
  });
  it('answers 400 to malformed requests', async () => {
    expect((await app.inject({ method: 'POST', url: API.push, payload: {} })).statusCode).toBe(400);
  });
});

describe('reconcile', () => {
  it('returns differences in both directions', async () => {
    await push(rev(1), rev(2));
    const response = await app.inject({ method: 'POST', url: API.reconcile, payload: { ids: [uuid(2), uuid(3)] } });
    expect(response.json()).toEqual({ revisions: [rev(1)], missing: [uuid(3)] });
  });
  it('reports the digest of all ids', async () => {
    await push(rev(1), rev(2));
    const { digest } = (await app.inject(API.digest)).json();
    expect(digest).toBe(await digestIds([uuid(2), uuid(1)]));
  });
  it('handles many revisions', async () => {
    store.add(Array.from({ length: 10_000 }, (_, i) => rev(i)));
    const response = await app.inject({ method: 'POST', url: API.reconcile, payload: { ids: [] } });
    expect(response.json().revisions).toHaveLength(10_000);
  });
});

describe('storage', () => {
  it('survives a restart', async () => {
    await push(rev(1));
    const reopened = new RevisionStore(join(dir, 'db.sqlite'));
    expect(reopened.ids()).toEqual([uuid(1)]);
    reopened.close();
  });
  it('refuses updates and deletes in the database', async () => {
    await push(rev(1));
    const db = new DatabaseSync(join(dir, 'db.sqlite'));
    expect(() => db.exec('DELETE FROM revisions')).toThrow('immutable');
    expect(() => db.exec("UPDATE revisions SET data = ''")).toThrow('immutable');
    db.close();
  });
  it('answers unknown api paths with JSON 404', async () => {
    expect((await app.inject('/api/nope')).statusCode).toBe(404);
  });
});
