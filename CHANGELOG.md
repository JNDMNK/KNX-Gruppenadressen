# Changelog

Alle nennenswerten Änderungen am GA-Planer. Versionsschema: `MAJOR.MINOR.PATCH`, Git-Tags ohne „v“.

## [0.0.2] – 2026-12-06

### Geändert

- Standard-Port von `8080` auf `8085` geändert: Container (`PORT`, `EXPOSE`, Healthcheck), Unraid-Template, `docker-compose.yml`, Entwicklungs-Proxy und README.
  **Hinweis für bestehende Installationen:** Im Unraid-Container die Port-Zuordnung auf `8085` → `8085` anpassen (oder `PORT=8080` setzen) und im Nginx Proxy Manager den Forward Port auf `8085` ändern.

## [0.0.1] – 2026-12-06

Grundgerüst.

### Neu

- Monorepo mit `server` (Fastify, TypeScript, Drizzle/SQLite), `web` (SvelteKit-PWA) und `shared` (gemeinsame zod-Schemas und Typen)
- Setup-Assistent: Beim ersten Aufruf ohne Nutzer wird das Server-Admin-Konto angelegt
- Login mit E-Mail und Passwort (argon2id), Abmelden, Profil (Name ändern, Passwort ändern; andere Sitzungen werden dabei abgemeldet)
- Sicherheit:
  - Sessions in der Datenbank, Cookies mit `httpOnly`, `SameSite=Lax` und `Secure` bei HTTPS bzw. `X-Forwarded-Proto`
  - CSRF-Schutz per Double-Submit-Token
  - Rate-Limit auf Login und Setup, Kontosperre nach 5 Fehlversuchen für 15 Minuten
  - Audit-Log für Setup, Login, fehlgeschlagene Logins, Sperren, Abmelden und Passwortänderungen
- Betrieb hinter einem Reverse Proxy: `PUBLIC_URL`, `TRUST_PROXY`, Healthcheck `/api/health`
- `APP_SECRET` wird, falls nicht gesetzt, beim ersten Start erzeugt und unter `/data/app_secret` gespeichert (mit Warnung im Log)
- Oberfläche: dunkelgrüne Farbwelt, helles und dunkles Theme (Standard folgt dem System), Seitenleiste am Desktop, Bottom-Navigation auf dem Handy, Texte in i18n-Dateien, installierbar als PWA
- Docker-Image (Multi-Stage, läuft als Nicht-Root-User mit `PUID`/`PGID`, Port 8080, Volume `/data`, `HEALTHCHECK`)
- `docker-compose.yml` und Unraid-Template `unraid/ga-planer.xml`
- GitHub Action: Lint, Typecheck, Tests und Build, danach Multi-Arch-Image (`linux/amd64`, `linux/arm64`) nach GHCR mit den Tags `latest` und Version, plus GitHub Release
