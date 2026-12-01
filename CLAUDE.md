# mmobiltracker

Single-user app for recording public transport trips. Offline-first Angular PWA that syncs to a small Node.js server. Internal network only: no login, no multi-user support.

**Top rule: data must never be lost.** When in doubt, choose the safer option over the simpler one.

## Structure

npm workspaces with one lockfile in the root.

- `shared/`: types and rules needed by **both** sides. No Angular, Node or DOM, no runtime dependencies. Import only from `@mmobiltracker/shared`. Logic used only by the frontend does not belong here.
- `frontend/`: Angular, SCSS, Tailwind 4, Dexie. Also follow `frontend/CLAUDE.md` and the skill `angular-developer` in `frontend/.claude/skills/`.
- `backend/`: Node.js 24, Fastify, SQLite via built-in `node:sqlite`.
- `e2e/`: Playwright tests against the Docker image, with their own container, port and volume (`e2e/compose.yaml`).

## Commands

```sh
npm run build            # shared, backend, frontend (shared must be built first)
npm test                 # all unit and integration tests
npm run dev:api          # API on :3000
npm run dev:web          # Angular on :4200, proxies /api
docker compose build && npm run e2e   # e2e uses the built image, so rebuild after every change
npm run e2e -- -g "Autocomplete"      # single e2e test
```

## Data model

- Every create, edit, delete and restore adds an immutable `TripRevision`. Nothing is updated or removed. SQLite triggers enforce this on the server.
- The current state of a trip is its head: the revision that is nobody's parent. Several heads with different content are a conflict that the user resolves; equal heads collapse.
- An edit's `parents` are the heads **when the form was opened**, not when it is saved. Otherwise a version received meanwhile would be silently overwritten.
- Timestamps never decide which data survives.
- Unknown fields are carried along by client and server. Trips with a newer `schemaVersion` are read-only in the app and only checked structurally by the server.
- Once released, a new field means: raise `SCHEMA_VERSION`, keep accepting and reading older revisions. Dexie and SQLite migrations are additive only.
- Trips can be edited and deleted for 12 hours after they were first recorded (`trip-lock.ts`). Only the UI enforces this, never the server or sync. The user can turn it off in the settings (`edit-lock.ts`): stored per device in `localStorage`, on by default, never synced. Resolving conflicts and restoring stay possible.
- Importing a dump (`trip-dump.ts`) only adds, in one transaction, and never takes `synced` or `rejected` from the file: new revisions are always unsynced. Known identical revisions are skipped, a known id with other content or a parent cycle rejects the whole file.
- A stop's `city` is `null` when it has none (since schema version 2); the key is always present.
- Prices are integer cents, dates are local `YYYY-MM-DD` strings. Stops, cities and favorites are derived from trips.

## Sync

1. Push pending revisions; the server answers for each id after its commit.
2. Compare digests of all ids. Equal means done.
3. Otherwise reconcile id lists in both directions. New devices and a reset server are the same case.

- The client marks a revision as synced only after explicit confirmation and never deletes local revisions. Rejected ones stay on the device.
- Saving succeeds once IndexedDB has committed, independent of the network. On failure the form keeps its input.
- **Battery:** no timers, polling, background sync or automatic retries. One attempt on save, app open/resume and `online`, then a 5 minute pause after a failure (`auto-sync.ts`). The sync button ignores the pause.
- Requests cut off by leaving the page must not trigger that pause. Safari aborts them right after `beforeunload`, Chrome around `pagehide`.
- Responses are validated before they are trusted, a proxy may answer with anything.
- The service worker never caches `/api`. App updates never reload on their own.

## Conventions

- Work and commit directly on `main` by default. Create a branch only when asked to.
- UI texts are German and use "du", including errors and aria labels. Code, comments, route paths, query parameters and API are English.
- Routed components end with `Page` (`TripListPage` in `trip-list-page/`). Lazy loading goes inline into the route.
- ES private fields (`#foo`), never TypeScript `private`. Exception: Angular queries such as `viewChild` do not support them and are `protected`.
- Display prices with Angular's `CurrencyPipe`. Fares are constants in `frontend/src/app/core/fares.ts`; their labels only prefill the price and are not stored.
- Tailwind import and color tokens live in `src/tailwind.css` because Tailwind 4 must not be processed by Sass. Everything else is SCSS using the CSS variables, without `@apply`.
- Text fields with suggestions use `ngCombobox` **without** `ngListbox`: the listbox activates its first option, so Enter would replace typed text.
- Accessibility: WCAG AA, axe without violations, touch targets of at least 44 px, inputs of at least 16 px font size, usable at 360 px width.

## Deployment

- `compose.yaml` is the development version and an example. Production uses an adapted copy outside this repository. Settings go directly into it, there is no `.env`.
- Backups are handled elsewhere and are not part of this app.
- The healthcheck runs inside the container, no published port required.

## Testing notes

- Playwright uses an iPhone preset, so tests run in WebKit. Like Safari, it reaches links and buttons only with Alt+Tab.
- `shared` tests run in Node and jsdom, because both sides must agree on every rule.
- e2e tests delete their own volume. Never point them at `mmobiltracker-data`.
