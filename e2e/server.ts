import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TripRevision } from '@mmobiltracker/shared';

const PORT = 18473;
export const BASE = `http://localhost:${PORT}`;

// Fixed names, so that the tests can never touch the real volumes.
const DATA = 'mmobiltracker-e2e-data';
const SNAPSHOT = 'mmobiltracker-e2e-snapshot';

const docker = (args: string[]) => execFileSync('docker', args, { stdio: 'pipe' });
const removeVolume = (name: string) => docker(['volume', 'rm', '-f', name]);

/** The real image with its own volume, see compose.yaml next to this file. */
export class Server {
  readonly dir = mkdtempSync(join(tmpdir(), 'mmobil-e2e-'));

  #compose(...args: string[]): void {
    docker(['compose', '-f', join(import.meta.dirname, 'compose.yaml'), ...args]);
  }
  async start(): Promise<void> {
    docker(['volume', 'create', DATA]);
    this.#compose('up', '-d', '--wait');
  }
  stop(): void {
    this.#compose('down', '-v', '-t', '5');
  }
  async reset(): Promise<void> {
    this.stop();
    removeVolume(DATA);
    await this.start();
  }
  #copy(from: string, to: string): void {
    removeVolume(to);
    docker(['run', '--rm', '--user', 'root', '-v', `${from}:/from`, '-v', `${to}:/to`, 'mmobiltracker', 'cp', '-a', '/from/.', '/to/']);
  }
  /** Copies the data of the stopped server. */
  snapshot(): void {
    this.stop();
    this.#copy(DATA, SNAPSHOT);
  }
  async restore(): Promise<void> {
    this.stop();
    this.#copy(SNAPSHOT, DATA);
    await this.start();
  }
  dispose(): void {
    this.stop();
    for (const name of [DATA, SNAPSHOT]) removeVolume(name);
    rmSync(this.dir, { recursive: true, force: true });
  }
  async revisions(): Promise<TripRevision[]> {
    const response = await fetch(`${BASE}/api/reconcile`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"ids":[]}',
    });
    return ((await response.json()) as { revisions: TripRevision[] }).revisions;
  }
}
