import { Service } from '@angular/core';
import {
  API,
  isDigestResponse,
  isPushResponse,
  isReconcileResponse,
  type DigestResponse,
  type PushRequest,
  type PushResponse,
  type ReconcileRequest,
  type ReconcileResponse,
} from '@mmobiltracker/shared';

/** The server could not be reached, or something else answered in its place. */
export class ServerUnreachable extends Error {}

@Service()
export class SyncApi {
  push(body: PushRequest, timeout: number): Promise<PushResponse> {
    return this.#request(API.push, isPushResponse, timeout, body);
  }

  digest(timeout: number): Promise<DigestResponse> {
    return this.#request(API.digest, isDigestResponse, timeout);
  }

  reconcile(body: ReconcileRequest, timeout: number): Promise<ReconcileResponse> {
    return this.#request(API.reconcile, isReconcileResponse, timeout, body);
  }

  async #request<T>(
    url: string,
    isValid: (value: unknown) => value is T,
    timeout: number,
    body?: PushRequest | ReconcileRequest,
  ): Promise<T> {
    let value: unknown;
    try {
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: { 'ngsw-bypass': 'true', ...(body && { 'content-type': 'application/json' }) },
        body: body ? JSON.stringify(body) : null,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      value = await response.json();
    } catch (cause) {
      throw new ServerUnreachable('Server unreachable', { cause });
    }
    if (!isValid(value)) throw new ServerUnreachable('Unexpected response');
    return value;
  }
}
