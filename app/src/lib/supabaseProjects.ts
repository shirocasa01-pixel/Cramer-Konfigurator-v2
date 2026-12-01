/**
 * Supabase-Anbindung für Cramer-Planer-Entwürfe (Tabelle `public.projects`).
 *
 * Die Zugangsdaten kommen aus `.env.local` (VITE_SUPABASE_URL /
 * VITE_SUPABASE_ANON_KEY) und landen über Vite im Browser-Bundle — hier darf
 * deshalb nur der ANON-Key mit aktiver Row-Level-Security stehen.
 */
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js'
import type { Draft } from '../types'
import { friereBeimSpeichernEin, normalisiereBeimLaden } from './pricingSnapshot'
import { isSupabaseConfigured, supabase } from './supabaseClient'

/**
 * Fehlt die Konfiguration, bleibt die App lauffähig, statt schon beim Import zu
 * crashen — die Speicherfunktion meldet den fehlenden Zugang dann im Klartext.
 */
export { isSupabaseConfigured, supabase }

/** Liefert den Client oder wirft eine verständliche Fehlermeldung. */
function client(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase ist nicht konfiguriert: VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY ' +
        'fehlen in .env.local (nach dem Anlegen den Dev-Server neu starten).',
    )
  }
  return supabase
}

/**
 * Eine Zeile der Tabelle `public.projects`.
 *
 * PFLICHT sind nur die Spalten, die die Tabelle heute hat. Alles Weitere sind
 * DENORMALISIERTE Bequemlichkeits-Spalten: Sie stehen ohnehin im `configuration`-JSON
 * und dienen nur dazu, in Supabase filtern/sortieren zu können, ohne das JSON
 * auszupacken. Fehlen sie in der Tabelle, wird trotzdem gespeichert (siehe
 * `saveProject`); anlegen lassen sie sich mit `supabase/projects-zusatzspalten.sql`.
 */
export interface ProjectRow {
  id: string
  project_name: string
  created_at: string
  updated_at: string
  created_by_user_id: string
  created_by_name: string
  configuration: Draft
  branch_id?: string | null
  customer_name?: string
  total_price?: number | null
  shared_with?: string[]
  finalized_at?: string | null
  is_verification?: boolean
}

/**
 * Spalten, die die Tabelle haben KANN, aber nicht haben MUSS. Meldet PostgREST
 * eine davon als unbekannt, lässt `saveProject` sie fallen und schreibt erneut.
 */
const OPTIONALE_SPALTEN = [
  'branch_id',
  'customer_name',
  'total_price',
  'shared_with',
  'finalized_at',
  'is_verification',
] as const

/**
 * Merkt sich pro Session, welche optionalen Spalten die Tabelle nicht kennt —
 * damit nur der allererste Speichervorgang einen Fehlversuch kostet.
 */
const unbekannteSpalten = new Set<string>()

/** Liest den Spaltennamen aus einer PostgREST-Meldung („Could not find the 'x' column"). */
function fehlendeSpalte(message: string): string | null {
  const treffer = /Could not find the '([^']+)' column/i.exec(message)
  return treffer ? treffer[1] : null
}

/**
 * KONFLIKTSCHUTZ FÜR ENTWÜRFE (optimistisches Sperren über `updated_at`).
 *
 * Der Browser merkt sich je Entwurf den Zeitstempel, den er zuletzt GESEHEN hat (beim Laden,
 * beim Speichern). Geschrieben wird nur, wenn die Zeile in Supabase noch genau diesen Stand
 * trägt; hat zwischenzeitlich jemand anderes gespeichert, wird NICHT überschrieben, sondern
 * ein `EntwurfKonflikt` gemeldet. Ein NEUER Entwurf (kein bekannter Stand) wird per INSERT
 * angelegt: Ist die Nummer schon vergeben, überschreibt er keinen fremden Entwurf, sondern
 * meldet eine Nummern-Kollision (Initialen + geräteeigener Zähler kollidieren bei 100 Beratern).
 *
 * Voraussetzung für den Schutz bei Änderungen ist der Trigger aus
 * `supabase/projects-updated-at-trigger.sql` — ohne ihn bleibt `updated_at` gleich, die
 * Prüfung greift dann nie (aber sie löst auch keinen falschen Alarm aus).
 */
const basisStand = new Map<string, string>()

/** Speicherungen desselben Entwurfs laufen nacheinander — sonst konkurriert das Auto-Speichern mit sich selbst. */
const warteschlange = new Map<string, Promise<unknown>>()

export class EntwurfKonflikt extends Error {
  constructor(
    readonly art: 'geaendert' | 'nummer',
    readonly entwurfId: string,
    readonly von?: string,
  ) {
    super(
      art === 'nummer'
        ? `Die Entwurfsnummer ${entwurfId} ist bereits an ${von ?? 'einen anderen Berater'} vergeben.`
        : `Entwurf ${entwurfId} wurde zwischenzeitlich von ${von ?? 'jemand anderem'} geändert.`,
    )
    this.name = 'EntwurfKonflikt'
  }
}

/** Nach einem Konflikt: den Stand dieses Entwurfs neu einlesen lassen. */
export function vergissBasis(id: string): void {
  basisStand.delete(id)
}

function merke(row: Pick<ProjectRow, 'id' | 'updated_at'>): void {
  if (row.updated_at) basisStand.set(row.id, row.updated_at)
}

/** Inhaltsgleich, unabhängig von der Schlüsselreihenfolge (jsonb sortiert Schlüssel um). */
function gleichInhalt(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined)
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined)
  return ka.length === kb.length && ka.every((k) => gleichInhalt((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

type Schreibergebnis = { data: ProjectRow | null; error: PostgrestError | null }

/**
 * Eine Zeile ist da, obwohl der Schreibversuch nichts getroffen hat. Entweder war es unser
 * eigener Schreibvorgang (Antwort ging verloren), oder jemand anderes war schneller.
 */
async function pruefeAbweichung(db: SupabaseClient, row: Record<string, unknown>, hatteBasis: boolean): Promise<Schreibergebnis> {
  const id = row.id as string
  const { data: roh, error } = await db.from('projects').select('*').eq('id', id).maybeSingle()
  if (error) return { data: null, error }
  const server = roh as ProjectRow | null
  // Inzwischen gelöscht (z. B. Papierkorb geleert): neu anlegen wie bisher.
  if (!server) return db.from('projects').insert(row).select().single() as unknown as Promise<Schreibergebnis>

  if (gleichInhalt(server.configuration, row.configuration)) return { data: server, error: null }

  const eigener =
    server.created_by_user_id === row.created_by_user_id &&
    (server.configuration as Draft).createdAt === (row.configuration as Draft).createdAt
  if (!hatteBasis && eigener) {
    // Unser früherer Schreibvorgang kam an, die Antwort nicht — jetzt als Änderung fortsetzen.
    merke(server)
    return schreibeEntwurf(db, row)
  }
  throw new EntwurfKonflikt(hatteBasis ? 'geaendert' : 'nummer', id, server.created_by_name)
}

async function schreibeEntwurf(db: SupabaseClient, row: Record<string, unknown>): Promise<Schreibergebnis> {
  const id = row.id as string
  const basis = basisStand.get(id)
  if (basis) {
    const { data, error } = await db.from('projects').update(row).eq('id', id).eq('updated_at', basis).select()
    if (error) return { data: null, error }
    if (data && data.length > 0) return { data: data[0] as ProjectRow, error: null }
    return pruefeAbweichung(db, row, true)
  }
  const { data, error } = await db.from('projects').insert(row).select().single()
  if (!error) return { data: data as ProjectRow, error: null }
  if (error.code !== '23505') return { data: null, error }
  return pruefeAbweichung(db, row, false)
}

export interface SaveProjectInput {
  configuration: Draft
  projectName?: string
  sharedWith?: string[]
}

function parseGermanPrice(value: string | undefined): number | null {
  if (!value) return null
  const normalized = value.trim().replace(/\./g, '').replace(',', '.')
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

function toProjectRow(input: SaveProjectInput): Omit<ProjectRow, 'created_at' | 'updated_at'> {
  const draft = input.configuration
  return {
    id: draft.id,
    project_name: input.projectName ?? draft.variantLabel ?? draft.customerName,
    created_by_user_id: draft.consultant.id,
    created_by_name: draft.consultant.name,
    branch_id: draft.branchId ?? null,
    customer_name: draft.customerName,
    total_price: parseGermanPrice(draft.vkPreis),
    configuration: draft,
    shared_with: input.sharedWith ?? [],
    finalized_at: draft.finalizedAt ?? null,
    is_verification: draft.isVerification ?? false,
  }
}

/**
 * Speichert einen offenen Entwurf oder einen abgeschlossenen Auftrag
 * (neu: INSERT, bekannt: UPDATE gegen den zuletzt gesehenen `updated_at` — siehe oben).
 *
 * ENTWURF vs. AUFTRAG: Die Unterscheidung hängt an `finalizedAt` im Entwurf, das
 * zugleich in die Spalte `finalized_at` geschrieben wird. Ein Auftrag bekommt beim
 * ersten Speichern nach der Finalisierung seinen `pricing_snapshot` — danach bleibt
 * der Preisstand unangetastet, egal wie oft noch gespeichert wird und was in der
 * Artikelverwaltung passiert. Offene Entwürfe werden bewusst OHNE Snapshot abgelegt.
 *
 * Der vollständige Schrank-Status steckt immer im `configuration`-JSON. Die
 * zusätzlichen Spalten sind nur Duplikate zum Filtern — kennt die Tabelle eine
 * davon nicht, wird sie verworfen und der Schreibvorgang wiederholt, statt das
 * Speichern komplett scheitern zu lassen.
 */
export function saveProject(input: SaveProjectInput, db?: SupabaseClient): Promise<ProjectRow> {
  const id = input.configuration.id
  const vorher = warteschlange.get(id) ?? Promise.resolve()
  const lauf = vorher.then(
    () => schreibe(input, db ?? client()),
    () => schreibe(input, db ?? client()),
  )
  const aufraeumen = () => {
    if (warteschlange.get(id) === lauf) warteschlange.delete(id)
  }
  warteschlange.set(id, lauf)
  lauf.then(aufraeumen, aufraeumen)
  return lauf
}

async function schreibe(input: SaveProjectInput, db: SupabaseClient): Promise<ProjectRow> {
  const eingefroren = friereBeimSpeichernEin(input.configuration)
  const row: Record<string, unknown> = { ...toProjectRow({ ...input, configuration: eingefroren }) }
  for (const spalte of unbekannteSpalten) delete row[spalte]

  // Höchstens ein Durchgang je optionaler Spalte, danach ist Schluss.
  for (let versuch = 0; versuch <= OPTIONALE_SPALTEN.length; versuch++) {
    const { data, error } = await schreibeEntwurf(db, row)

    if (!error && data) {
      merke(data)
      return data
    }
    if (!error) break

    const spalte = fehlendeSpalte(error.message)
    const verzichtbar =
      spalte !== null &&
      spalte in row &&
      (OPTIONALE_SPALTEN as readonly string[]).includes(spalte)
    if (!verzichtbar) throw error

    unbekannteSpalten.add(spalte)
    delete row[spalte]
  }

  throw new Error('Speichern in Supabase fehlgeschlagen: Tabelle „projects" passt nicht zum Entwurf.')
}


/**
 * Baut aus einer Datenbankzeile den Entwurf für die Oberfläche.
 *
 * `finalized_at` aus der SPALTE ist führend: Danach filtern und sortieren Abfragen,
 * und sie ist der Wert, den andere Werkzeuge (Supabase-Dashboard, spätere Reports)
 * sehen. Weicht das JSON davon ab, gewinnt die Spalte.
 */
function ausProjectRow(row: ProjectRow): Draft {
  const draft = row.configuration
  const finalizedAt = row.finalized_at ?? draft.finalizedAt ?? undefined
  return normalisiereBeimLaden({ ...draft, finalizedAt })
}

/**
 * Lädt einen einzelnen Entwurf/Auftrag.
 *
 * Was danach angezeigt wird, entscheidet `aufgeloestePreise` (lib/pricingSnapshot):
 *
 *   • Auftrag (`finalizedAt` gesetzt) ⇒ Preise starr aus `pricing_snapshot`.
 *     Änderungen an Stammdaten/Preisen erreichen diesen Auftrag nicht mehr.
 *   • Offener Entwurf                 ⇒ Preise werden gegen den aktuellen
 *     Stammdaten-Stand neu durchgerechnet; ein alter Snapshot wird hier entfernt,
 *     damit er nicht doch noch in eine Anzeige gerät.
 */
export async function loadProject(projectId: string): Promise<Draft> {
  const { data, error } = await client()
    .from('projects')
    .select('*')
    .eq('id', projectId)
    .single()

  if (error) throw error
  merke(data as ProjectRow)
  return ausProjectRow(data as ProjectRow)
}

/**
 * Lädt alle Entwürfe und Aufträge, die der angemeldete Nutzer sehen DARF — die
 * Datenquelle der Dashboard-Übersicht.
 *
 * Bewusst ohne Filter auf den Berater: Das Dashboard hat einen eigenen
 * Berater-Filter mit der Option „Alle Berater", über den auch fremde Vorgänge
 * sichtbar sein sollen. Wer was sehen darf, entscheidet Row-Level-Security in
 * Supabase — heute (Variante A) alles, nach der Umstellung auf Supabase Auth
 * (Variante B) automatisch nur noch eigene und freigegebene. Die Sichtbarkeits-
 * Regel gehört in die Datenbank, nicht in eine Client-Abfrage.
 */
export async function getAllProjects(): Promise<Draft[]> {
  // PostgREST liefert höchstens 1000 Zeilen je Abfrage — ohne Seitenlogik verschwänden bei
  // ~100 Beratern still die ältesten Entwürfe aus der Übersicht (und aus der Nummernprüfung).
  const SEITE = 1000
  const alle = new Map<string, ProjectRow>()
  for (let von = 0; ; von += SEITE) {
    const { data: seite, error: seitenFehler } = await client()
      .from('projects')
      .select('*')
      .order('updated_at', { ascending: false })
      .order('id', { ascending: true })
      .range(von, von + SEITE - 1)
    if (seitenFehler) throw seitenFehler
    for (const row of (seite ?? []) as ProjectRow[]) alle.set(row.id, row)
    if (!seite || seite.length < SEITE) break
  }
  const zeilen = [...alle.values()]
  // Nur merken, was noch unbekannt ist: ein erneutes Laden der Liste darf den Stand eines
  // gerade offenen Entwurfs nicht auf fremde Änderungen vorspulen (sonst wäre der Schutz weg).
  for (const row of zeilen) if (!basisStand.has(row.id)) merke(row)
  return zeilen.map(ausProjectRow)
}

/**
 * Löscht einen Entwurf/Auftrag endgültig.
 *
 * ACHTUNG, RLS-FALLE: Fehlt die DELETE-Policy, filtert Row-Level-Security die Zeile
 * einfach heraus — PostgREST liefert dann KEINEN Fehler, sondern „0 Zeilen gelöscht".
 * Ohne die Prüfung unten meldete die Oberfläche fröhlich Erfolg, während der Entwurf
 * in der Datenbank stehen bliebe und nach dem nächsten Neuladen wieder aufträte.
 * Deshalb wird das Ergebnis zurückgelesen und ein leeres Ergebnis als Fehler behandelt.
 */
export async function deleteProject(projectId: string): Promise<void> {
  const { data, error } = await client()
    .from('projects')
    .delete()
    .eq('id', projectId)
    .select('id')

  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error(
      `Entwurf ${projectId} wurde nicht gelöscht: Die Zeile existiert nicht, oder ` +
        'Row-Level-Security erlaubt kein DELETE. Fehlende Policy nachziehen — ' +
        'siehe supabase/projects-rls.sql.',
    )
  }
}

/**
 * Lädt alle Entwürfe, die für den Berater sichtbar sind: eigene Entwürfe
 * sowie Entwürfe, die explizit für ihn freigegeben wurden.
 */
export async function getProjectsForUser(userId: string): Promise<ProjectRow[]> {
  const [owned, shared] = await Promise.all([
    client().from('projects').select('*').eq('created_by_user_id', userId),
    client().from('projects').select('*').contains('shared_with', [userId]),
  ])

  if (owned.error) throw owned.error
  // Ohne Spalte `shared_with` gibt es schlicht keine Freigaben — eigene Entwürfe
  // sollen deshalb trotzdem geladen werden.
  if (shared.error && !fehlendeSpalte(shared.error.message)) throw shared.error

  const byId = new Map<string, ProjectRow>()
  for (const roh of [...(owned.data ?? []), ...(shared.data ?? [])]) {
    const row = roh as ProjectRow
    byId.set(row.id, { ...row, configuration: ausProjectRow(row) })
  }

  return [...byId.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
}

/**
 * Dupliziert einen bestehenden Entwurf für einen Kollegen. Die Kopie bekommt
 * eine neue ID, wird dem Ziel-Berater zugeordnet, verweist per `variantOf`
 * auf den Ursprung und startet ohne eigene Freigaben sowie ohne `finalizedAt`.
 */
export async function duplicateProjectAsCopy(
  projectId: string,
  targetUserId: string,
  targetUserName: string,
  newId: string,
): Promise<ProjectRow> {
  const { data: source, error: fetchError } = await client()
    .from('projects')
    .select('*')
    .eq('id', projectId)
    .single()

  if (fetchError) throw fetchError
  const sourceRow = source as ProjectRow

  const copy: Draft = {
    ...sourceRow.configuration,
    id: newId,
    createdAt: new Date().toISOString(),
    consultant: { id: targetUserId, name: targetUserName },
    variantOf: sourceRow.configuration.id,
    finalizedAt: undefined,
  }

  return saveProject({
    configuration: copy,
    projectName: sourceRow.project_name,
    sharedWith: [],
  })
}

/** Fügt eine Consultant-ID/E-Mail zur Freigabeliste eines Entwurfs hinzu. */
export async function shareProject(projectId: string, shareWithId: string): Promise<ProjectRow> {
  const { data: existing, error: fetchError } = await client()
    .from('projects')
    .select('shared_with')
    .eq('id', projectId)
    .single()

  if (fetchError) throw fetchError

  const current = (existing?.shared_with as string[]) ?? []
  const next = current.includes(shareWithId) ? current : [...current, shareWithId]

  const { data, error } = await client()
    .from('projects')
    .update({ shared_with: next })
    .eq('id', projectId)
    .select()
    .single()

  if (error) throw error
  merke(data as ProjectRow)
  return data as ProjectRow
}

/** Entfernt eine Consultant-ID/E-Mail aus der Freigabeliste eines Entwurfs. */
export async function unshareProject(projectId: string, shareWithId: string): Promise<ProjectRow> {
  const { data: existing, error: fetchError } = await client()
    .from('projects')
    .select('shared_with')
    .eq('id', projectId)
    .single()

  if (fetchError) throw fetchError

  const current = (existing?.shared_with as string[]) ?? []
  const next = current.filter((id) => id !== shareWithId)

  const { data, error } = await client()
    .from('projects')
    .update({ shared_with: next })
    .eq('id', projectId)
    .select()
    .single()

  if (error) throw error
  merke(data as ProjectRow)
  return data as ProjectRow
}
