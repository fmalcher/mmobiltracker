# mmobiltracker

Erfasst ÖPNV-Fahrten. Angular-PWA, die komplett offline funktioniert, mit Node.js-Server zur Synchronisation.

## Starten mit Docker

```sh
docker volume create mmobiltracker-data
docker compose up -d --build
```

Die App läuft dann auf <http://localhost:8480>. Das `volume create` ist nur einmal nötig und schadet auch später nicht (kurz: `npm run docker:up`).

`compose.yaml` ist die Dev-Version und dient als Vorlage. Für die Produktion kopierst du sie und passt die Kopie an. Liegt der Reverse Proxy im selben Docker-Netzwerk, braucht es keine Portfreigabe.

Der Container spricht HTTP. Ein Reverse Proxy **muss HTTPS mit einem Zertifikat** davorsetzen, dem das Handy vertraut. Ohne HTTPS gibt es keinen Service Worker und damit keine Offline-App. Beispiel nginx:

```nginx
location / {
  proxy_pass http://mmobiltracker:3000;
  proxy_set_header Host $host;
  client_max_body_size 32m;
}
```

- Der Proxy darf `index.html`, `ngsw.json` und `ngsw-worker.js` nicht cachen und kein Login davorschalten.
- **Hostnamen stabil halten.** Die Daten auf dem Handy hängen an der Adresse. Vor einem Wechsel synchronisieren.
- App auf dem Startbildschirm installieren und unter „Synchronisation“ den Speicher schützen.

## Speicherort

Die Datenbank liegt im Volume `mmobiltracker-data`. Es ist `external`, auch `docker compose down -v` löscht es nicht. `docker volume rm` und `docker volume prune -a` tun das sehr wohl.

Fehlen dem Server Daten, ergänzt das Handy sie beim nächsten Sync. Ein geleerter Server wird also wieder befüllt.

Jede Änderung wird zuerst auf dem Gerät gespeichert. **Fahrten, die noch nie synchronisiert wurden, gibt es nur dort.** Öffne die App also gelegentlich im internen Netz.

## Import

Unter „Synchronisation“ lässt sich eine JSON-Datei im Format des Exports importieren (`{ "revisions": [ { "id", "tripId", "data": { … } } ] }`, UTF-8). Das geht auch offline, die Revisionen gehen danach über den normalen Sync an den Server.

- Der Import ergänzt nur. Vorhandenes wird nie geändert oder gelöscht, bekannte identische Revisionen werden übersprungen. Dieselbe Datei kann also beliebig oft importiert werden.
- Alles oder nichts: Ein Fehler in der Datei lehnt sie komplett ab.
- `synced` und `rejected` aus der Datei werden ignoriert, neue Revisionen gelten immer als noch nicht synchronisiert.
- Fahrten sind 12 Stunden nach `createdAt` schreibgeschützt. Alt datierte Importe lassen sich also sofort nicht mehr bearbeiten, es sei denn, die Bearbeitungssperre ist in den Einstellungen ausgeschaltet (gilt pro Gerät).

## Entwicklung

```sh
npm ci
npm run dev:api      # Terminal 1
npm run dev:web      # Terminal 2, http://localhost:4200
npm test
```

Für die E2E-Tests (benötigt Docker):

```sh
npx playwright install webkit    # einmalig
docker compose build && npm run e2e
```

Architektur und Konventionen stehen in [CLAUDE.md](CLAUDE.md).
