-- ---------------------------------------------------------------------------
-- HÄRTUNG FÜR DEN LIVE-BETRIEB (Dezember 2026) — Trigger und Indizes
--
-- Ausführen im Supabase-Dashboard unter SQL Editor, EINMAL. Idempotent: ein zweiter
-- Lauf ändert nichts. Die Anweisungen sind klein und kurz; sie sperren die Tabellen nur
-- für Sekundenbruchteile. Trotzdem nicht während einer Vorführung ausführen.
--
-- WAS DAS TUT
--   1. `updated_at` wird bei jedem Update der Tabelle `projects` neu gesetzt. Das ist die
--      VORAUSSETZUNG für den Konfliktschutz der App: Sie schreibt einen Entwurf nur, wenn
--      die Zeile noch den Zeitstempel trägt, den sie zuletzt gesehen hat (siehe
--      src/lib/supabaseProjects.ts). Ohne Trigger bleibt der Zeitstempel stehen, der
--      Schutz greift dann nie — er schadet aber auch nicht.
--   2. Indizes für genau die Abfragen, die die App stellt:
--        projects            Übersicht sortiert nach `updated_at` (alle Berater, seitenweise)
--                            · „meine Entwürfe" nach `created_by_user_id`
--                            · Freigaben über `shared_with`
--        stammdaten_overrides  Laden sortiert nach `updated_at, bereich, schluessel`
--      Andere Tabellen brauchen keinen weiteren Index: `system_daten` und
--      `benutzer_zugaenge` werden nur über ihren Primärschlüssel gelesen.
--
-- WAS DAS NICHT TUT — bewusst
--   Die Zugriffsregeln (Row-Level-Security) bleiben, wie sie sind. Eine personenscharfe
--   Regel („Berater sehen nur eigene Entwürfe") setzt Supabase Auth voraus; heute läuft
--   die Anmeldung der App über eigene Konten ohne Datenbank-Sitzung, die Datenbank kann
--   die Berater also nicht unterscheiden. Siehe HANDOVER_RUNBOOK.md, Abschnitt „Sicherheit".
-- ---------------------------------------------------------------------------


-- === 1. updated_at mitziehen =================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists projects_set_updated_at on public.projects;

create trigger projects_set_updated_at
  before update on public.projects
  for each row
  execute function public.set_updated_at();


-- === 2. Indizes ==============================================================

create index if not exists projects_updated_at_idx
  on public.projects (updated_at desc, id);

create index if not exists projects_created_by_idx
  on public.projects (created_by_user_id);

-- `shared_with` gibt es nur, wenn projects-zusatzspalten.sql gelaufen ist.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'projects' and column_name = 'shared_with'
  ) then
    create index if not exists projects_shared_with_idx on public.projects using gin (shared_with);
  end if;
end $$;

create index if not exists stammdaten_overrides_updated_idx
  on public.stammdaten_overrides (updated_at, bereich, schluessel);


-- === 3. Kontrolle (nur lesen — einzeln markieren und ausführen) ===============
--
-- Trigger vorhanden?
--   select tgname, tgenabled from pg_trigger where tgrelid = 'public.projects'::regclass and not tgisinternal;
--
-- Indizes vorhanden?
--   select tablename, indexname from pg_indexes
--    where schemaname = 'public' and tablename in ('projects', 'stammdaten_overrides') order by 1, 2;
--
-- Welche Zugriffsregeln gelten heute? (`qual = true` heißt: für jeden mit dem öffentlichen Schlüssel offen)
--   select tablename, policyname, cmd, roles, qual, with_check from pg_policies
--    where schemaname = 'public' order by tablename, cmd;
--
-- Wie viele Entwürfe liegen drin?
--   select count(*) filter (where finalized_at is null) as offen,
--          count(*) filter (where finalized_at is not null) as abgeschlossen,
--          count(*) as gesamt from public.projects;
