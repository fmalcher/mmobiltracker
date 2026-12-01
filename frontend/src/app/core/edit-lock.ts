import { Service, signal } from '@angular/core';
import type { TripState } from '@mmobiltracker/shared';
import { isLocked } from './trip-lock';

const KEY = 'mmobiltracker.editLock';
const OFF = 'off';

/**
 * Setting of this device that decides whether old trips are protected against accidental
 * changes. Anything but an explicitly stored "off" means on.
 */
@Service()
export class EditLock {
  readonly #enabledSignal = signal(readEnabled());
  readonly enabled = this.#enabledSignal.asReadonly();

  /** Returns false, and changes nothing, if the setting could not be stored. */
  setEnabled(enabled: boolean): boolean {
    try {
      if (enabled) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, OFF);
    } catch (error) {
      console.error(error);
      return false;
    }
    this.#enabledSignal.set(enabled);
    return true;
  }

  applies(trip: TripState): boolean {
    return this.enabled() && isLocked(trip);
  }
}

function readEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== OFF;
  } catch {
    return true;
  }
}
