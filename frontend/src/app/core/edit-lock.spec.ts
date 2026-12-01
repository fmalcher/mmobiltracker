import { TestBed } from '@angular/core/testing';
import { buildTrips, createRevision } from '@mmobiltracker/shared';
import { EditLock } from './edit-lock';

const KEY = 'mmobiltracker.editLock';
const stop = { name: 'A', city: 'Leipzig' };
const content = { from: stop, to: stop, date: '2026-10-01', priceCents: null, comment: null };
const tripRecordedAt = (createdAt: string) =>
  buildTrips([createRevision('t', content, { id: 'r1', createdAt })])[0]!;

const old = () => tripRecordedAt(new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString());
const recent = () => tripRecordedAt(new Date(Date.now() - 60 * 1000).toISOString());

function create(): EditLock {
  TestBed.resetTestingModule();
  return TestBed.inject(EditLock);
}

function failStoring(): void {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota');
  });
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new Error('quota');
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('EditLock', () => {
  it('is on by default', () => {
    expect(create().enabled()).toBe(true);
  });
  it('treats an unknown stored value as on', () => {
    localStorage.setItem(KEY, 'maybe');
    expect(create().enabled()).toBe(true);
  });
  it('is on if the storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(create().enabled()).toBe(true);
  });

  it('keeps "off" for a fresh instance', () => {
    expect(create().setEnabled(false)).toBe(true);
    expect(localStorage.getItem(KEY)).toBe('off');
    expect(create().enabled()).toBe(false);
  });
  it('removes the key when enabled again and keeps that', () => {
    const lock = create();
    lock.setEnabled(false);
    expect(lock.setEnabled(true)).toBe(true);
    expect(lock.enabled()).toBe(true);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(create().enabled()).toBe(true);
  });

  it('stays on and returns false if switching off cannot be stored', () => {
    const lock = create();
    failStoring();
    expect(lock.setEnabled(false)).toBe(false);
    expect(lock.enabled()).toBe(true);
  });
  it('stays off and returns false if switching on cannot be stored', () => {
    const lock = create();
    lock.setEnabled(false);
    failStoring();
    expect(lock.setEnabled(true)).toBe(false);
    expect(lock.enabled()).toBe(false);
    vi.restoreAllMocks();
    expect(localStorage.getItem(KEY)).toBe('off');
  });

  describe('applies', () => {
    it('locks an old trip while on', () => {
      expect(create().applies(old())).toBe(true);
    });
    it('does not lock an old trip while off', () => {
      const lock = create();
      lock.setEnabled(false);
      expect(lock.applies(old())).toBe(false);
    });
    it('follows the setting when it changes', () => {
      const lock = create();
      const trip = old();
      lock.setEnabled(false);
      lock.setEnabled(true);
      expect(lock.applies(trip)).toBe(true);
    });
    it('never locks a recent trip', () => {
      const lock = create();
      expect(lock.applies(recent())).toBe(false);
      lock.setEnabled(false);
      expect(lock.applies(recent())).toBe(false);
    });
  });
});
