-- ---------------------------------------------------------------------------
-- Tabelle `public.projects` — REKONSTRUIERT für den Aufbau einer zweiten Instanz.
--
-- ACHTUNG, BITTE LESEN: Die Tabelle wurde ursprünglich im Supabase-Dashboard angelegt;
-- es gibt keine Original-Anweisung im Repository. Diese Datei ist aus dem rekonstruiert,
-- was der Code schreibt und liest (src/lib/supabaseProjects.ts → `ProjectRow`) und fasst
-- projects-zusatzspalten.sql zusammen. Vor dem Einsatz gegen den Stand der echten
-- Instanz abgleichen:
--
--     pg_dump --schema-only --no-owner --no-privileges -t public.projects "<VERBINDUNGS-URI>"
--
-- (oder im Dashboard: Table Editor → projects → „Definition"). Weichen Typen ab, gilt die
-- echte Instanz.
--
-- Reihenfolge für eine NEUE Instanz:
--   1. projects-tabelle.sql        (diese Datei)
--   2. projects-rls.sql            (Variante A wie heute — siehe Warnhinweise dort)
--   3. system-sync.sql             (Stammdaten-Overrides, Systemdaten, Zugänge, Funktionen)
--   4. haertung-2026-12.sql        (Trigger + Indizes)
-- ---------------------------------------------------------------------------

create table if not exists public.projects (
  id                  text        primary key,                -- Entwurfsnummer, z. B. CRAMER-2026-AB-0001
  project_name        text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by_user_id  text,                                   -- Personalnummer des Beraters, z. B. M-001
  created_by_name     text,
  configuration       jsonb       not null,                   -- der vollständige Entwurf — die eigentliche Quelle

  -- Duplikate aus `configuration` zum Filtern/Sortieren (projects-zusatzspalten.sql)
  branch_id           text,
  customer_name       text,
  total_price         numeric,
  shared_with         text[]      not null default '{}',
  finalized_at        timestamptz,
  is_verification     boolean     not null default false
);

alter table public.projects enable row level security;
