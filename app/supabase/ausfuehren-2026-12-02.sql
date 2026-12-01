-- ---------------------------------------------------------------------------
-- ZUM EINFÜGEN IN DEN SUPABASE SQL EDITOR — Übergabe 02.12.2026
--
-- Dashboard → SQL Editor → neue Abfrage → alles markieren, einfügen, „Run".
-- Idempotent: ein zweiter Lauf ändert nichts. Sekundenschnell, sperrt nur kurz.
--
-- Inhalt: 1. Trigger `updated_at` (Voraussetzung des Konfliktschutzes)
--         2. Indizes für die Abfragen der App
--         3. Kontrollabfrage (zeigt Trigger + Indizes in EINER Tabelle)
--
-- Die Testdaten-Bereinigung (20 Praxistest-Entwürfe, 5 Dummy-Entwürfe, Konto M-004)
-- ist bereits über die Schnittstelle der App erfolgt; Anna Berger (M-001),
-- CRAMER-2026-TEST-0001 und -0002 sind unverändert. Hier muss nichts gelöscht werden.
-- ---------------------------------------------------------------------------

-- 1. updated_at mitziehen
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

-- 2. Indizes
create index if not exists projects_updated_at_idx on public.projects (updated_at desc, id);
create index if not exists projects_created_by_idx on public.projects (created_by_user_id);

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

-- 3. Kontrolle — erwartet: 1 Zeile „trigger" (Status O = aktiv) und 3–4 Zeilen „index"
select 'trigger' as art, tgname::text as name, tgenabled::text as status
  from pg_trigger
 where tgrelid = 'public.projects'::regclass and not tgisinternal
union all
select 'index', indexname::text, tablename::text
  from pg_indexes
 where schemaname = 'public'
   and indexname in ('projects_updated_at_idx', 'projects_created_by_idx', 'projects_shared_with_idx', 'stammdaten_overrides_updated_idx')
order by 1, 2;


-- ---------------------------------------------------------------------------
-- OPTIONAL — NUR NACH EIGENER PRÜFUNG. Nicht Teil des Laufs oben (auskommentiert).
--
-- Übrige NICHT abgeschlossene Test-/Entwicklungsentwürfe, die ich bewusst NICHT
-- gelöscht habe, weil sie nicht eindeutig als Dummy erkennbar sind (Namen wie
-- „Test / Khan", „Kerschbaummayr", „Dietmar", „Peters", „D6", „13.10" …).
-- Abgeschlossene Aufträge (AB-0015, AB-0027, AD-0007/-0016/-0017) und die
-- Demo-Vorlagen TEST-0001/-0002 und PREISPROBE stehen nicht in der Liste.
--
-- Zuerst ansehen:
--   select id, customer_name, created_by_name from public.projects where id in (<Liste>) order by id;
-- Dann erst löschen (nicht umkehrbar — vorher Sicherung über „Table Editor → Export"):
--
-- delete from public.projects
--  where finalized_at is null
--    and id in (
--      'CRAMER-2026-AB-0001', 'CRAMER-2026-AB-0002', 'CRAMER-2026-AB-0004', 'CRAMER-2026-AB-0005',
--      'CRAMER-2026-AB-0009', 'CRAMER-2026-AB-0012', 'CRAMER-2026-AB-0013', 'CRAMER-2026-AB-0014',
--      'CRAMER-2026-AB-0016', 'CRAMER-2026-AB-0017', 'CRAMER-2026-AB-0018', 'CRAMER-2026-AB-0019',
--      'CRAMER-2026-AB-0020', 'CRAMER-2026-AB-0023', 'CRAMER-2026-AB-0024', 'CRAMER-2026-AB-0025',
--      'CRAMER-2026-AB-0026', 'CRAMER-2026-AD-0002', 'CRAMER-2026-AD-0015', 'CRAMER-2026-AD-0018',
--      'CRAMER-2026-MS-0014'
--    );
-- ---------------------------------------------------------------------------
