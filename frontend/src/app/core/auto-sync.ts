export type AutoSyncTrigger = 'saved' | 'resume' | 'online';

export interface AutoSyncContext {
  trigger: AutoSyncTrigger;
  now: number;
  online: boolean;
  visible: boolean;
  pending: number;
  lastSuccess: number | null;
  lastFailure: number | null;
}

export const FAILURE_PAUSE_MS = 5 * 60_000;
export const STALE_AFTER_MS = 15 * 60_000;

/**
 * Decides about a single automatic attempt. There is deliberately no timer and no retry:
 * this is only asked when the user does something, so a lying phone never uses its radio.
 */
export function shouldAutoSync(context: AutoSyncContext): boolean {
  const { trigger, now, online, visible, pending, lastSuccess, lastFailure } = context;
  if (!online || !visible) return false;
  // A timestamp in the future (clock was changed) must not block syncing.
  if (lastFailure !== null && now >= lastFailure && now - lastFailure < FAILURE_PAUSE_MS) {
    return false;
  }
  if (pending > 0) return true;
  if (trigger !== 'resume') return false;
  return lastSuccess === null || now < lastSuccess || now - lastSuccess > STALE_AFTER_MS;
}
