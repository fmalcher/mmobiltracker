import { DatabaseSync } from 'node:sqlite';
import { sameRevision, validateRevision, type PushResponse, type TripRevision } from '@mmobiltracker/shared';

/** Additive only: never edit an entry, never drop or rewrite data. */
const MIGRATIONS = [
  `CREATE TABLE revisions (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     id TEXT NOT NULL UNIQUE,
     trip_id TEXT NOT NULL,
     received_at TEXT NOT NULL,
     data TEXT NOT NULL
   ) STRICT;
   CREATE INDEX revisions_trip ON revisions (trip_id);
   CREATE TRIGGER revisions_no_update BEFORE UPDATE ON revisions
     BEGIN SELECT RAISE(ABORT, 'revisions are immutable'); END;
   CREATE TRIGGER revisions_no_delete BEFORE DELETE ON revisions
     BEGIN SELECT RAISE(ABORT, 'revisions are immutable'); END;`,
];

/** Append-only store. The database itself refuses updates and deletes. */
export class RevisionStore {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec(
      'PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA fullfsync = ON; PRAGMA busy_timeout = 5000;',
    );
    this.#migrate();
  }

  #migrate(): void {
    const row = this.#db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (row.user_version > MIGRATIONS.length) {
      throw new Error('Database was written by a newer server version');
    }
    for (let version = row.user_version; version < MIGRATIONS.length; version++) {
      this.#transaction(() => {
        this.#db.exec(MIGRATIONS[version]!);
        this.#db.exec(`PRAGMA user_version = ${version + 1}`);
      });
    }
  }

  #transaction<T>(work: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.#db.isTransaction) this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Returns only after the commit, so an accepted revision is durably stored. */
  add(revisions: readonly unknown[]): PushResponse {
    const select = this.#db.prepare('SELECT data FROM revisions WHERE id = ?');
    const insert = this.#db.prepare(
      'INSERT INTO revisions (id, trip_id, received_at, data) VALUES (?, ?, ?, ?)',
    );
    return this.#transaction(() => {
      const result: PushResponse = { accepted: [], rejected: [] };
      for (const revision of revisions) {
        const reason = validateRevision(revision);
        if (reason) {
          const id = (revision as { id?: unknown } | null)?.id;
          result.rejected.push({ id: typeof id === 'string' ? id : '', reason });
          continue;
        }
        const valid = revision as TripRevision;
        const existing = select.get(valid.id) as { data: string } | undefined;
        if (!existing) {
          insert.run(valid.id, valid.tripId, new Date().toISOString(), JSON.stringify(valid));
        } else if (!sameRevision(JSON.parse(existing.data) as TripRevision, valid)) {
          result.rejected.push({ id: valid.id, reason: 'id-collision' });
          continue;
        }
        result.accepted.push(valid.id);
      }
      return result;
    });
  }

  ids(): string[] {
    return (this.#db.prepare('SELECT id FROM revisions').all() as { id: string }[]).map((r) => r.id);
  }

  get(ids: readonly string[]): TripRevision[] {
    const select = this.#db.prepare('SELECT data FROM revisions WHERE id = ?');
    return ids.flatMap((id) => {
      const row = select.get(id) as { data: string } | undefined;
      return row ? [JSON.parse(row.data) as TripRevision] : [];
    });
  }

  close(): void {
    this.#db.close();
  }
}
