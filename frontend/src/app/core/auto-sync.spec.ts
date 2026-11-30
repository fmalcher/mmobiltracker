import {
  FAILURE_PAUSE_MS,
  STALE_AFTER_MS,
  shouldAutoSync,
  type AutoSyncContext,
} from './auto-sync';

const now = 1_000_000_000;
const base: AutoSyncContext = {
  trigger: 'saved',
  now,
  online: true,
  visible: true,
  pending: 1,
  lastSuccess: now - 1000,
  lastFailure: null,
};

describe('shouldAutoSync', () => {
  it.each<[string, Partial<AutoSyncContext>, boolean]>([
    ['after saving', {}, true],
    ['never offline', { online: false }, false],
    ['never in the background', { visible: false }, false],
    ['not shortly after a failure', { lastFailure: now - FAILURE_PAUSE_MS + 1 }, false],
    ['again after the pause', { lastFailure: now - FAILURE_PAUSE_MS }, true],
    ['despite a failure time in the future', { lastFailure: now + 1 }, true],
    ['not on resume when fresh', { trigger: 'resume', pending: 0 }, false],
    [
      'on resume when stale',
      { trigger: 'resume', pending: 0, lastSuccess: now - STALE_AFTER_MS - 1 },
      true,
    ],
    ['on resume without any sync', { trigger: 'resume', pending: 0, lastSuccess: null }, true],
    ['not on online without pending', { trigger: 'online', pending: 0, lastSuccess: null }, false],
  ])('%s', (_name, context, expected) => {
    expect(shouldAutoSync({ ...base, ...context })).toBe(expected);
  });
});
