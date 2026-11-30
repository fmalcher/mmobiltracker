#!/usr/bin/env bash
# Aktualisiert mmobiltracker in Produktion.
#
# Vorlage: In Produktion eine Ebene über das Repo kopieren und dort ausführen.
# Erwartete Struktur:
#   ./mmobiltracker-update.sh
#   ./compose.yaml        angepasste Produktionskopie mit "build: ./mmobiltracker"
#   ./mmobiltracker/      Git-Repo
#
# Abweichende Pfade: REPO_DIR=/pfad COMPOSE_FILE=/pfad/compose.yaml ./mmobiltracker-update.sh
set -euo pipefail

# main() wird erst ausgeführt, wenn das Skript komplett eingelesen ist.
main() {
  local base repo compose f before after
  base="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
  repo="${REPO_DIR:-$base/mmobiltracker}"
  compose="${COMPOSE_FILE:-}"

  if [[ -z "$compose" ]]; then
    for f in compose.yaml compose.yml docker-compose.yaml docker-compose.yml; do
      if [[ -f "$base/$f" ]]; then compose="$base/$f"; break; fi
    done
  fi

  [[ -e "$repo/.git" ]] || fail "Kein Git-Repo: $repo"
  # Bewusst kein Rückgriff auf die Dev-Version im Repo.
  [[ -f "$compose" ]] || fail "Keine Compose-Datei gefunden (gesucht: ${compose:-$base})"
  docker compose -f "$compose" config --quiet

  step "Repo aktualisieren"
  before="$(git -C "$repo" rev-parse --short HEAD)"
  git -C "$repo" pull --ff-only
  after="$(git -C "$repo" rev-parse --short HEAD)"

  step "Basis-Images aktualisieren und Stack bauen"
  # Der alte Container läuft währenddessen weiter. Schlägt der Build fehl, bleibt er aktiv.
  docker compose -f "$compose" build --pull

  step "Stack neu starten"
  if ! docker compose -f "$compose" up -d --force-recreate --wait --wait-timeout 120; then
    docker compose -f "$compose" ps --all || true
    docker compose -f "$compose" logs --tail 50 || true
    fail "Der Stack ist nicht gesund gestartet (Stand vorher: $before, jetzt: $after)"
  fi

  docker compose -f "$compose" ps
  step "Fertig: $before -> $after"
}

step() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nFEHLER: %s\n' "$*" >&2; exit 1; }

main "$@"; exit
