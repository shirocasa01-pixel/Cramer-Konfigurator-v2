# HANDOVER RUNBOOK — CRAMER PLANER

Übergabe an **Cramer Möbel + Design** (Termin 02.12.2026) und eigene Sicherungskopie für das **Entwickler-Team**.
Stand: 01.12.2026. Dieses Dokument enthält bewusst **keine Passwörter und keine Schlüssel** — es sagt, wo sie stehen und wie man sie wechselt.

## Kontakt

| | |
|---|---|
| **Ansprechpartner** | Sarib Khan & Johannes Wassermann |
| **E-Mail** | ksarib02@gmail.com |
| **Telefon** | +49 151 68595349 |

> **Zum Aufbau.** Abschnitt 1–3 beschreiben den Ist-Zustand. Abschnitt 4 ist die Sicherheitsbilanz — bitte vor der Übergabe lesen.
> Abschnitt 5 (Sicherung für das Entwickler-Team) und 6 (Übergabe an Cramer) sind die eigentlichen Anleitungen. Abschnitt 7 ist die Checkliste für den Tag selbst.

---

## 1 · Wie das System aufgebaut ist (in drei Sätzen)

Der CRAMER PLANER ist eine reine **Web-Anwendung** (Vite + React). **Vercel** liefert sie aus, **Supabase** speichert alle Daten (Entwürfe, Stammdaten-Korrekturen, Einstellungen, Passwörter). Es gibt **keinen eigenen Server** und **keine direkte Datenbankverbindung** der Anwendung: Der Browser spricht über die Supabase-Schnittstelle (HTTPS) mit der Datenbank.

```
Browser (iPad/Laptop)  ──►  Vercel: statische Seite + 2 kleine Funktionen (/api/scan, /api/net-host)
        │
        └──────────────►  Supabase: Tabellen projects · stammdaten_overrides · system_daten · benutzer_zugaenge
```

**Zum Supabase Connection Pooler (Port 6543):** Die Anwendung öffnet keine Postgres-Verbindungen, der Pooler ist für sie deshalb nicht relevant — Supabase pooled die Zugriffe der REST-Schnittstelle selbst. Der Pooler wird erst wichtig, falls später serverseitiger Code direkt auf die Datenbank zugreift (dann *Transaction Mode*, Port 6543). Für `pg_dump` dagegen **nicht** den Transaction-Pooler nehmen, sondern *Session Pooler* (Port 5432) oder die direkte Verbindung (siehe 5.2).

---

## 2 · Live-URLs, Konten und Zuständigkeiten

| Was | Wert / Fundort |
|---|---|
| **Quellcode** | `https://github.com/shirocasa01-pixel/Cramer-Konfigurator-v2` (Konto `shirocasa01-pixel`; Sichtbarkeit **bitte prüfen — muss „Private" sein**, siehe 4) |
| **Vercel-Projekt** | `cramer-planer-v02` (Projekt-ID `prj_csBBh7xMH3z36dm1ZVAu1ivpaoM7`). Produktiv-Adresse: **https://cramer-planer-v02.vercel.app** (am 01.12.2026 geprüft: antwortet mit „CRAMER PLANER"). Weitere Domains: Vercel → Projekt → *Domains* |
| **Supabase-Projekt** | `dtovttzgagwllnekjnmy` · `https://dtovttzgagwllnekjnmy.supabase.co` (Dashboard: supabase.com/dashboard/project/dtovttzgagwllnekjnmy) |
| **Smartphone-Scan** | `https://cramer-planer-v02.vercel.app/scan/<Entwurfsnummer>` (wird per QR-Code aus der Zusammenfassung erzeugt) |
| **Admin-Bereich** | `https://cramer-planer-v02.vercel.app/admin` — nur mit Administrator-Konto |
| **Wartungsseite** | `https://cramer-planer-v02.vercel.app/wartung` |
| **In-App-Handbuch** | Admin-Bereich → *Handbuch* (Stammdaten, Artikelnummern, Preisarten) |

### Zugangswege (ohne Passwörter)

- **Anmeldung:** Berater und Administratoren stammen aus dem Blatt „40 Mitarbeiter" der Stammdaten-Mappe (`Cramer-Stammdaten.xlsx`) bzw. aus der Benutzerverwaltung im Admin-Bereich. Wer **kein eigenes Passwort** hat, meldet sich mit dem **Standard-Passwort** an (`STANDARD_PASSWORT` in `app/src/data/consultants.ts`, im Klartext auch in `app/README.md`). **Vor der Übergabe ändern — siehe 4.**
- **Root-Administrator `admin@cramer.de`:** ist **fest im Quelltext verankert** (`app/src/data/seedAdmin.ts`, Passwort als SHA-256-Hash) und immer anmeldbar — auch ohne Datenbank. Sein Passwort lässt sich **nicht** in der Benutzerverwaltung ändern, sondern nur durch eine Code-Änderung (Anleitung in 4.2). Weitere Administratoren legt man in *Admin → Konten & Betrieb* an.
- **Eigene Passwörter** vergibt der Administrator je Konto in *Admin → Benutzer & Rechte* (für Mitarbeiter-Konten; nicht für den fest verankerten Root-Administrator). Sie liegen als SHA-256-Hash in `benutzer_zugaenge` und ersetzen das Standard-Passwort.
- **Wartungsmodus:** *Admin → Betrieb & Wartung* (wirkt sofort auf allen Geräten). Zusätzlich global über die Vercel-Variable `VITE_MAINTENANCE_MODE=true` (braucht ein neues Deployment).

---

## 3 · Umgebungsvariablen (Environment Variables)

Alle Werte stehen in `app/.env.example`. Im Code ist **nichts hartverdrahtet** (geprüft: keine URLs, Schlüssel oder Zugangsdaten im versionierten Quelltext; `.env*` ist per `.gitignore` ausgeschlossen, nur `.env.example` ist im Repo).

| Variable | Pflicht | Bedeutung |
|---|---|---|
| `VITE_SUPABASE_URL` | ja | Adresse des Supabase-Projekts (Dashboard → *Project Settings → API*) |
| `VITE_SUPABASE_ANON_KEY` | ja | Öffentlicher („anon") Schlüssel. **Niemals den `service_role`-Schlüssel eintragen** — Variablen mit `VITE_` landen im Browser. |
| `VITE_MAINTENANCE_MODE` | nein | `true` = Wartungsseite für alle (Standard: aus) |
| `VITE_SCAN_API_BASE` | nein | Nur für ein getrenntes Scan-Relay; leer lassen |

**Wo sie gesetzt werden:** lokal in `app/.env.local` (nicht im Repo), produktiv in Vercel unter *Project → Settings → Environment Variables* (für *Production*, *Preview*, *Development*). **Nach jeder Änderung neu deployen** — die Werte werden beim Bauen in die Seite eingebrannt.

> Auf dem Entwicklungsrechner liegt zusätzlich die Datei `app/.env.local.txt` mit denselben Werten. Sie ist ignoriert (nicht im Repo), kann aber verwirren: **gelesen wird nur `.env.local`.** Nach der Übergabe löschen.

---

## 4 · Sicherheitsbilanz — ehrlich, vor der Übergabe lesen

**Kurz:** Für ein *internes* Werkzeug mit überschaubarem Nutzerkreis ist der Stand vertretbar, **solange** die Punkte unter „Pflicht vor der Übergabe" erledigt sind. Für den Einsatz mit ~100 Beratern und echten Kundendaten empfehlen wir als erste Ausbaustufe die persönliche Anmeldung auf Datenbankebene (4.3).

### 4.1 Befunde

| # | Befund | Folge |
|---|---|---|
| 1 | **Datenbank-Zugriffsregeln sind offen** (`using (true)` für `projects`, `stammdaten_overrides`, `system_daten`; siehe `supabase/projects-rls.sql` „Variante A", `supabase/system-sync.sql`). Der öffentliche anon-Schlüssel steht im Browser-Bundle. | Wer den Schlüssel aus der Seite ausliest, kann **alle Entwürfe (Kundennamen, Preise), Stammdaten und Einstellungen lesen, ändern und löschen** — unabhängig von der Rolle in der App. |
| 2 | **Anmeldung nur im Browser:** Der Login prüft ein Passwort, erzeugt aber **keine Datenbank-Sitzung** (kein Supabase Auth). Die Rolle (Berater/Admin) wird nur in der Oberfläche durchgesetzt. | Die Datenbank kann Berater nicht unterscheiden. „Berater sehen nur eigene Entwürfe" ist technisch **nicht erzwingbar**, bis Supabase Auth eingeführt ist. |
| 3 | **Standard-Passwort im Quelltext und im README** (siehe 2). | Wer den Quelltext oder das Bundle kennt, kennt das Anfangspasswort aller Konten ohne eigenes Passwort. |
| 4 | **Passwort-Funktionen für anon aufrufbar** (`zugang_setzen`, `zugang_entfernen`, `zugang_pruefen`, `zugang_liste`). Hashes sind nicht lesbar, aber **setzbar**. Hash = unsalted SHA-256. | Ein Angreifer mit dem Schlüssel könnte Konten sperren oder übernehmen. |
| 5 | **Scan-Funktion** (`/api/scan`) ist unauthentifiziert; Bilder liegen nur im Arbeitsspeicher der Funktion (jetzt: 15 Minuten, max. 8 MB je Bild). | Ein Scan ist für kurze Zeit über die Entwurfsnummer abrufbar. Geringes Risiko, aber bekannt. |
| 6 | **Datenschutz:** Kundennamen und Preise liegen in Supabase/Vercel (US-Anbieter, Region prüfen). | Vor Produktivbetrieb: Auftragsverarbeitungsverträge (AV-Verträge) mit Supabase und Vercel durch **Cramer als Verantwortlichen**; Region des Supabase-Projekts im Dashboard prüfen (EU gewünscht). Das ist keine Rechtsberatung. |

### 4.2 Pflicht vor der Übergabe (kein Code, ~30 Minuten)

- [ ] **GitHub-Repository auf „Private"** stellen (Settings → General → Danger Zone → Change visibility) — das Standard-Passwort steht im README.
- [ ] **Root-Administrator absichern** — sein Passwort steckt als Hash im Quelltext und kann nur per Code-Änderung gewechselt werden:
  1. In *Admin → Konten & Betrieb* **zuerst einen zweiten Administrator** anlegen und anmelden (sonst Aussperr-Gefahr).
  2. Neuen Hash erzeugen: `node -e "console.log(require('crypto').createHash('sha256').update('NEUES-PASSWORT').digest('hex'))"`
  3. In `app/src/data/seedAdmin.ts` den Wert `passwordHash` ersetzen, committen, deployen. Neues Passwort sicher beim Inhaber ablegen — **nicht** ins Repo.
  4. Anmelden mit dem neuen Passwort testen, dann erst die Sitzung des zweiten Administrators schließen.
- [ ] **Allen aktiven Konten ein eigenes Passwort geben** (oder Cramer-Administratoren bitten, es beim ersten Login zu tun). Danach gilt das Standard-Passwort für niemanden mehr.
- [ ] Die **Produktiv-Adresse nicht öffentlich streuen** (nur an Berater und Administratoren).
- [ ] **AV-Verträge** und Supabase-Region klären (Cramer).
- [ ] Datei `app/.env.local.txt` auf dem Entwicklungsrechner löschen.

### 4.3 Empfohlene Ausbaustufe „Persönliche Anmeldung" (nach der Übergabe, nicht vorher)

Ziel: Die Datenbank erkennt jeden Berater selbst und erzwingt die Regeln.

1. **Supabase Auth** (E-Mail + Passwort) einführen; Tabelle `profiles (user_id, personalnr, rolle)`.
2. **RLS „Variante B"** aktivieren — als Vorlage steht sie bereits auskommentiert in `supabase/projects-rls.sql` (Berater sehen/ändern/löschen nur eigene und freigegebene Entwürfe).
3. Schreibrechte auf `stammdaten_overrides` und `system_daten` nur für `rolle = 'admin'`.
4. `zugang_*`-Funktionen und Standard-Passwort entfernen; Konten per Einladung migrieren.
5. Auswahl `select *` in der Übersicht durch eine schlanke Spaltenliste ersetzen (Geschwindigkeit bei vielen Entwürfen).

Aufwand: einige Arbeitstage inklusive Tests und Umzug der Konten. **Nicht am Vortag eines Termins einbauen** — die Änderung berührt Login, Datenzugriff und Rechte gleichzeitig.

---

## 5 · Eigene Sicherungskopie für das Entwickler-Team

Ziel: Falls Cramer in 2–4 Monaten Erweiterungen wünscht, kann das Entwickler-Team ohne Zugriff auf das Cramer-Produktivsystem weiterarbeiten — mit eigenem Code-Stand und eigener, **kundendatenfreier** Datenbasis.

> **Vorab klären (schriftlich, mit Cramer):** Die Stammdaten enthalten Cramers **Preislisten** (vertrauliche Geschäftsdaten). Ob das Entwickler-Team eine Arbeitskopie inklusive dieser Preise behalten darf, sollte im Übergabeprotokoll stehen. Kundendaten (Tabelle `projects`) werden **nie** mitgesichert.

### 5.1 Code sichern

```bash
# 1) Stand der Übergabe markieren (im normalen Arbeitsordner)
git tag -a handover-2026-12-02 -m "Stand bei Übergabe an Cramer Möbel + Design"
git push origin handover-2026-12-02

# 2) Vollständiger Spiegel inkl. aller Branches, Tags und der kompletten Historie
git clone --mirror https://github.com/shirocasa01-pixel/Cramer-Konfigurator-v2.git cramer-planer-mirror.git

# 3) Als einzelne Datei archivieren (Offline-Backup, z. B. auf externe Platte)
cd cramer-planer-mirror.git
git bundle create ../cramer-planer-2026-12-02.bundle --all

# 4) Ins eigene, PRIVATE Repository spiegeln (zuvor leer anlegen)
git push --mirror https://github.com/<eigenes-konto>/cramer-planer.git
```

Wiederherstellen aus dem Bundle: `git clone cramer-planer-2026-12-02.bundle cramer-planer`.
Die Excel-Mappen im Repo enthalten **keine echten Kundendaten** (Blatt „Kunden": ein Beispieleintrag), aber Cramers Preise und die Mitarbeiterliste.

### 5.2 Datenbank sichern (Struktur + Stammdaten, ohne Kundendaten)

Verbindungs-Adresse: Supabase Dashboard → **Connect** → *Session pooler* (Port 5432). In die Shell-Variable legen, **nie in eine Datei im Repo schreiben**:

```bash
export SUPABASE_DB_URL='postgresql://postgres.<projekt-ref>:<DB-PASSWORT>@aws-0-<region>.pooler.supabase.com:5432/postgres'
```

```bash
# a) Struktur: Tabellen, Funktionen, Trigger, Indizes, Zugriffsregeln (public-Schema)
pg_dump "$SUPABASE_DB_URL" --schema-only --no-owner --no-privileges --schema=public \
  -f backup-schema-2026-12-02.sql

# b) Stammdaten-Korrekturen und Systemeinstellungen — OHNE projects und OHNE benutzer_zugaenge
pg_dump "$SUPABASE_DB_URL" --data-only --no-owner --no-privileges --column-inserts \
  -t public.stammdaten_overrides -t public.system_daten \
  -f backup-stammdaten-2026-12-02.sql
```

**Kontrolle, dass nichts Sensibles drin ist** (beide Befehle müssen `0` liefern):

```bash
grep -c "customer_name" backup-stammdaten-2026-12-02.sql
grep -c "passwort_hash" backup-stammdaten-2026-12-02.sql
```

Hinweise:
- `system_daten` enthält u. a. Konfigurator-Struktur, Versionen, Einstellungen und den Papierkorb der **Benutzerkonten** (Namen/E-Mails von Cramer-Mitarbeitern). Vor dem Behalten prüfen, ob das gewollt ist; sonst `-t public.system_daten` weglassen.
- Unter Windows ohne installiertes PostgreSQL: Supabase CLI (`npx supabase db dump --db-url "$SUPABASE_DB_URL" -f schema.sql`) oder Dashboard → *Database → Backups* (nur ab Pro-Plan).
- Die Tabelle `projects` ist **nicht** in `supabase/*.sql` originalgetreu hinterlegt (wurde im Dashboard angelegt). `supabase/projects-tabelle.sql` ist eine **Rekonstruktion** — Schritt a) liefert die maßgebliche Definition.

### 5.3 Zweite Instanz aufsetzen („Klon")

1. **Neues Supabase-Projekt** anlegen (eigene Organisation des Entwickler-Teams). Region EU wählen.
2. Im SQL Editor **in dieser Reihenfolge** ausführen (alle aus `app/supabase/`):
   1. `projects-tabelle.sql` *(oder das Schema aus 5.2a, wenn exakter gewünscht)*
   2. `projects-rls.sql` — dort die **Variante A bewusst entkommentieren** (Hinweise im Kopf lesen)
   3. `system-sync.sql`
   4. `haertung-2026-12.sql`
3. Stammdaten einspielen: `psql "<URI der NEUEN Instanz>" -f backup-stammdaten-2026-12-02.sql`.
4. **Neues Vercel-Projekt** aus dem eigenen Repository: *Root Directory* `app`, *Framework* Vite, *Build Command* `npm run build`, *Output* `dist`.
5. Variablen aus Abschnitt 3 mit den Werten der **neuen** Instanz setzen, deployen.
6. Ersten Administrator über `/admin/activate` anlegen, danach eigene Passwörter vergeben.
7. **Kontrolle:** lokal `cd app && npm install && npm run haertung:test && npm run preisart:test` — beide müssen „Alle Prüfungen bestanden" melden.

Lokaler Entwicklungsstand ohne Supabase: `cd app && npm install && npm run dev` — ohne Variablen läuft die Oberfläche gegen den Excel-Grundstand, Speichern ist dann deaktiviert (Hinweis erscheint).

---

## 6 · Übergabe an Cramer Möbel + Design

**Empfehlung:** Cramer wird **Eigentümer** von Supabase- und Vercel-Organisation (und trägt dort die Zahlungsmittel selbst ein). Das Entwickler-Team wird als **Mitglied eingeladen**, falls die Wartung weiterläuft. Das ist sauberer als eine fremde Firmenkarte im Konto des Entwickler-Teams: Vertragspartner und Haftung liegen dann bei dem, dem das System gehört.

### Option A — vollständige Übertragung (100 % Eigenregie)

| Schritt | Wo | Hinweis |
|---|---|---|
| 1. Cramer legt Konten/Organisationen an | supabase.com · vercel.com · github.com | Mindestens zwei Personen als Owner (Ausfallschutz). |
| 2. Pläne wählen | Supabase **Pro**, Vercel **Pro** | siehe 6.1 — der Free-/Hobby-Stand ist nicht für den Dauerbetrieb gedacht. |
| 3. Supabase-Projekt übertragen | Project Settings → General → *Transfer project* | Ziel: Cramer-Organisation. Projekt-URL und Schlüssel bleiben unverändert. |
| 4. Vercel-Projekt übertragen | Project → Settings → General → *Transfer Project* | Variablen und Domains ziehen mit. Danach Deployment prüfen. |
| 5. Repository übertragen | GitHub → Settings → Danger Zone → *Transfer ownership* | Alternativ: Cramer erhält Zugriff, das Entwickler-Team behält das Repo (dann ist die Rechtefrage in 5 zu klären). |
| 6. Schlüssel erneuern | Supabase → Project Settings → API | Nach dem Wechsel anon-Schlüssel rotieren, in Vercel eintragen, neu deployen. Alte Schlüssel verlieren dabei ihre Gültigkeit. |
| 7. Zugänge bereinigen | Alle drei Plattformen | Zugänge des Entwickler-Teams entfernen oder auf Mitglied zurückstufen; Datenbank-Passwort neu setzen. |
| 8. Passwörter wechseln | App → Benutzer & Rechte | Root-Administrator und alle Konten (Abschnitt 4.2). |

### Option B — Cramer bezahlt, das Entwickler-Team betreut weiter

1. Wie Option A Schritt 1–3, aber das Entwickler-Team bleibt in beiden Organisationen als **Mitglied** (Supabase: Rolle *Developer*; Vercel: Teammitglied).
2. Zahlungsmittel und Rechnungsadresse hinterlegt **Cramer selbst** in *seiner* Organisation (Supabase: Organization → Billing; Vercel: Team → Billing). Keine Kartendaten werden an das Entwickler-Team weitergegeben.
3. Vereinbaren: Reaktionszeit, Leistungsumfang (Hosting, Updates, Support), Vergütung. Mitglieder in Vercel können Zusatzkosten je Platz verursachen — vor dem Einladen in der aktuellen Preisübersicht prüfen.
4. Quartalsweise: Backup nach 5.2 anstoßen und Wiederherstellbarkeit stichprobenartig prüfen.

> Die in Option B ursprünglich erwogene Variante („Cramer-Firmenkarte im Konto des Entwickler-Teams") empfehlen wir nicht: das Entwickler-Team wäre Vertragspartner gegenüber dem Anbieter, haftet für Verbrauchskosten und könnte das Konto nicht ohne Weiteres abtreten.

### 6.1 Warum Pro-Pläne (Stand der Anbieter-Dokumentation bei Erstellung; Preise vor Entscheidung prüfen)

- **Supabase Free:** Projekte werden nach ca. einer Woche Inaktivität **pausiert**; pausierte Projekte sind nur begrenzte Zeit wiederherstellbar (die Anbieter-Angaben nennen je nach Dokument 90 Tage bis ein Jahr — im Dashboard den aktuellen Stand und das Pausierungsdatum prüfen). Keine automatischen Tages-Backups. **Pro** (ca. 25 US-$/Monat): wird nie wegen Inaktivität pausiert, tägliche Backups (7 Tage Aufbewahrung), mehr Kapazität.
- **Vercel Hobby:** laut Anbieter nur für **persönliche, nicht-kommerzielle** Nutzung. Ein Betrieb für Cramer ist kommerziell → **Pro** (ca. 20 US-$/Monat, je nach Modell pro Platz).
- Einmaliger Aufwand beim Wechsel: Plan in der jeweiligen Billing-Seite umstellen; keine Änderung am Code nötig.

---

## 7 · Checkliste

### Vor dem Termin (Dienstag, 01.12.)
- [ ] `cd app && npm run haertung:test && npm run preisart:test && npm run ue10:test` → alle grün
- [ ] **SQL einspielen** (Supabase → SQL Editor): `app/supabase/haertung-2026-12.sql` — *nicht* während einer Vorführung
- [ ] Danach mit dem Kontroll-Block am Ende der Datei prüfen: Trigger `projects_set_updated_at` vorhanden?
- [ ] Neu deployen (Vercel baut automatisch aus `main`, sobald die Änderungen gepusht sind)
- [ ] Punkte aus 4.2 abhaken
- [ ] Ein Test-Entwurf: anlegen, speichern, Browser neu laden, öffnen, abschließen, PDF herunterladen
- [ ] Testdaten sichten (Übersicht unten), nur bewusst bereinigen

### Am Tag der Übergabe
- [ ] Wartungsmodus **aus**
- [ ] Muster-Berater „Anna Berger" (M-001) kann sich anmelden — mit eigenem Passwort
- [ ] Produktiv-Adresse und Zugänge im Übergabeprotokoll vermerkt (Abschnitt 2)
- [ ] Entscheidung Option A oder B dokumentiert

### Nach der Übergabe
- [ ] Nach 7 Tagen: läuft Supabase noch (nicht pausiert)? Plan-Wechsel erledigt?
- [ ] Sicherung nach 5.1/5.2 liegt beim Entwickler-Team (Code-Mirror, Bundle, Schema-Dump, Stammdaten-Dump)
- [ ] Nach 30 Tagen: Rückmeldungen der Berater sammeln; Ausbaustufe 4.3 terminieren

### Notfall
- **Seite zeigt Fehler nach Deployment:** Vercel → Deployments → vorheriges Deployment → *Instant Rollback* / „Promote to Production".
- **„Supabase ist nicht konfiguriert":** Variablen in Vercel prüfen (Abschnitt 3), neu deployen.
- **Alle sehen eine Wartungsseite:** Die Anmeldeseite ist nie gesperrt. Administratoren landen nach dem Login im Admin-Bereich und schalten dort unter *Betrieb & Wartung* ab; prüfen, ob zusätzlich `VITE_MAINTENANCE_MODE=true` in Vercel steht.
- **Passwort vergessen (Mitarbeiter-Konto):** in der Supabase-Tabelle `benutzer_zugaenge` die Zeile des Kontos löschen — danach gilt kurz das Standard-Passwort; sofort ein neues vergeben. **Root-Administrator:** nur per Code (siehe 4.2).
- **Entwurf scheinbar verschwunden:** Papierkorb (30 Tage Aufbewahrung); Konflikt-Hinweis beim Speichern bedeutet, dass jemand anderes den Entwurf gleichzeitig geändert hat — der aktuelle Stand wird dann automatisch geladen.

---

## 8 · Was in dieser Härtung geändert wurde (Dezember 2026)

| Änderung | Wirkung |
|---|---|
| **Konfliktschutz für Entwürfe** (`app/src/lib/supabaseProjects.ts`) | Ein Entwurf wird nur überschrieben, wenn er in Supabase noch den Stand hat, den der Browser zuletzt gesehen hat. Sonst: Hinweis + aktueller Stand wird geladen. Gleichzeitige Speicherungen desselben Entwurfs laufen nacheinander. |
| **Nummern-Kollision** | Neue Entwürfe werden jetzt angelegt, statt per Upsert eine vorhandene Zeile zu überschreiben. Ist die Nummer schon an einen anderen Berater vergeben, bekommt der neue Entwurf automatisch eine freie Nummer — der fremde Entwurf wird nicht mehr überschrieben (vorher möglich: Initialen + geräteeigener Zähler). |
| **Übersicht mit Seitenlogik** | Supabase liefert höchstens 1.000 Zeilen je Abfrage; ohne Seitenlogik wären ältere Entwürfe still aus der Übersicht verschwunden. |
| **Mehrfachklick-Schutz** (`DraftContext.tsx`, `Summary.tsx`) | Speichern, Abschließen, Duplizieren, Papierkorb und Wiederherstellen starten bei Doppelklick nur einen Vorgang. Die PDF-Knöpfe sind während der Erzeugung gesperrt. „Speichern & abschließen" verlässt die Seite nur noch bei erfolgreichem Speichern. |
| **Scan-Funktion** (`api/scan.ts`) | Bilder verfallen nach 15 Minuten, max. 8 MB je Bild (vorher unbegrenztes Wachstum im Speicher). |
| **SQL-Migration** (`app/supabase/haertung-2026-12.sql`) | Trigger für `updated_at` und Indizes. **Muss einmal im SQL Editor ausgeführt werden.** |
| **Prüfung** (`npm run haertung:test`) | 14 Prüfungen des Konfliktschutzes gegen eine simulierte Tabelle. |

Bereits vorhanden und geprüft: Stammdaten-Korrekturen und Systemdokumente tragen eine `version` und werden nur geschrieben, wenn sie noch dem gelesenen Stand entsprechen (`supabaseSystem.ts`, `aendereDokument` atomar; `schreibeOverrides` mit Konfliktmeldung — dort bleibt ein Zeitfenster von Sekundenbruchteilen zwischen Prüfen und Schreiben, bei wenigen Administratoren unkritisch).

---

## 9 · Test- und Entwicklungsdaten

| Was | Wo | Empfehlung |
|---|---|---|
| **Anna Berger** (M-001, Berater) | Stammdaten, Blatt „40 Mitarbeiter" | **Behalten** als Muster-Berater für Cramer. |
| **Sarib Test-Berater** (M-004, `sarib.test@cramer.de`) | Stammdaten, Blatt „40 Mitarbeiter" | **Entfernen** vor Produktivbetrieb (Konto deaktivieren/löschen in *Benutzer & Rechte*). Er ist Eigentümer der 20 Praxistest-Entwürfe. |
| **Beispielkunde K-001** | Blatt „Kunden" | Harmlos; kann bleiben. |
| **CRAMER-2026-TEST-0001 / -0002** („Testentwurf A/B") | Supabase `projects`, Berater Anna Berger | **Behalten** als Beispielvorlagen (Drehtüren mit Raster-Höhen / zweiläufige Schiebetür). |
| **CRAMER-2026-PREISPROBE** | Supabase `projects` | Behalten, falls Cramer die Preisprüfung nachvollziehen will; sonst entfernen. |
| **CRAMER-2026-PRAXIS-01 … 20** | Supabase `projects`, Berater Sarib Test-Berater | **Entfernen** (reine Entwicklungs-Testläufe, laufen über `npm run praxis:test`). |
| Einträge wie „aaa", „Test 3", „Pruefkunde" | Supabase `projects` | **Entfernen**. |
| Versionshistorie im Admin | `system_daten` → `versionen` | Vor der Übergabe auf v1.00 zurücksetzen (Teil der Vorführ-Bereinigung). |

**Wichtig:** Der Knopf *Admin → Vorführung vorbereiten* löscht **alle** Entwürfe und Aufträge in Supabase (inklusive Anna Bergers Beispielentwürfe), leert den Benutzer-Papierkorb und setzt Versionshistorie und Konfigurator-Struktur zurück. Er ist nicht umkehrbar. Konten und Stammdaten bleiben erhalten. **Danach** die Beispielentwürfe bei Bedarf neu anlegen: `cd app && node scripts/seed-entwuerfe.js` (nur nach vorherigem `--dry-run`).
Wer nur die Praxistests entfernen will, löscht sie einzeln im Dashboard (Filter nach Berater „Sarib Test-Berater").

---

*Hinweis zu den Angaben über Anbieter-Pläne: Sie geben den Stand der öffentlichen Dokumentation bei Erstellung dieses Dokuments wieder (Supabase: Pausierung und Pro-Plan; Vercel: Hobby-Nutzungsbedingungen und Pro-Preis). Preise und Fristen können sich ändern und sind vor der Entscheidung auf den Anbieterseiten zu prüfen.*
