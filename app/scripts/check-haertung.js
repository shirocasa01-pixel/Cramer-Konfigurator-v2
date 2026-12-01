/**
 * HÄRTUNG FÜR DEN LIVE-BETRIEB — Konfliktschutz beim Speichern von Entwürfen.
 *
 * Spielt `saveProject` gegen eine simulierte `projects`-Tabelle durch (kein Zugriff auf
 * das echte Supabase):
 *
 *   · neuer Entwurf = INSERT, danach UPDATE gegen den zuletzt gesehenen Stand
 *   · fremde Änderung dazwischen ⇒ Konflikt, nichts wird überschrieben
 *   · gleiche Entwurfsnummer bei anderem Berater ⇒ Kollision, fremder Entwurf bleibt unberührt
 *   · Antwort verloren, Wiederholung ⇒ kein falscher Alarm
 *   · zwei Speicherungen gleichzeitig (Auto-Speichern bei langsamer Leitung) ⇒ nacheinander
 *
 *   npm run haertung:test
 */

import { createServer } from 'vite'

const c = {
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
}
let fehler = 0
function pruefe(ok, text, detail) {
  console.log(`  ${ok ? c.green('✓') : c.red('✗')} ${text}`)
  if (!ok) {
    fehler++
    if (detail !== undefined) console.log('     ', JSON.stringify(detail))
  }
}

/** Minimale Nachbildung der PostgREST-Kette, die `supabaseProjects.ts` benutzt. */
function fakeDb() {
  const zeilen = new Map()
  let takt = 0
  const stempel = () => `2026-12-01T10:00:${String(++takt).padStart(2, '0')}.000000+00:00`
  const stand = { antwortVerlieren: 0, schreibzugriffe: 0 }
  class Abfrage {
    constructor() {
      this.op = 'select'
      this.filter = []
    }
    insert(r) { this.op = 'insert'; this.r = r; return this }
    update(r) { this.op = 'update'; this.r = r; return this }
    select() { return this }
    eq(k, v) { this.filter.push([k, v]); return this }
    single() { this.eins = true; return this }
    maybeSingle() { this.eins = 'maybe'; return this }
    then(ok, nein) { return Promise.resolve(this.laufe()).then(ok, nein) }
    laufe() {
      const treffer = [...zeilen.values()].filter((z) => this.filter.every(([k, v]) => z[k] === v))
      if (this.op === 'insert') {
        if (zeilen.has(this.r.id)) return { data: null, error: { code: '23505', message: 'duplicate key' } }
        const z = { ...this.r, created_at: stempel(), updated_at: stempel() }
        zeilen.set(z.id, z)
        stand.schreibzugriffe++
        return { data: { ...z }, error: null }
      }
      if (this.op === 'update') {
        for (const z of treffer) Object.assign(z, this.r, { updated_at: stempel() }) // wie der Trigger
        stand.schreibzugriffe += treffer.length
        if (stand.antwortVerlieren > 0 && treffer.length) {
          stand.antwortVerlieren--
          return { data: null, error: { message: 'Failed to fetch' } }
        }
        return { data: treffer.map((z) => ({ ...z })), error: null }
      }
      if (this.eins === true) return treffer[0] ? { data: treffer[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } }
      if (this.eins === 'maybe') return { data: treffer[0] ?? null, error: null }
      return { data: treffer, error: null }
    }
  }
  return { zeilen, stand, from: () => new Abfrage() }
}

const entwurf = (id, berater, extra = {}) => ({
  id,
  createdAt: '2026-12-01T09:00:00.000Z',
  consultant: { id: berater, name: `Berater ${berater}` },
  orderNumber: '',
  customerName: 'Muster',
  branchId: 'F-001',
  ...extra,
})

console.log(c.bold('\nHÄRTUNG — Konfliktschutz beim Speichern von Entwürfen'))
let server
try {
  server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
  const { saveProject, EntwurfKonflikt, vergissBasis } = await server.ssrLoadModule('/src/lib/supabaseProjects.ts')
  const db = fakeDb()

  // 1 — neu = INSERT, danach UPDATE
  {
    const a = entwurf('T-1', 'M-1')
    const r1 = await saveProject({ configuration: a }, db)
    const r2 = await saveProject({ configuration: { ...a, customerName: 'Muster 2' } }, db)
    pruefe(r1.id === 'T-1' && r2.updated_at !== r1.updated_at && db.zeilen.size === 1, 'Neuer Entwurf wird angelegt, das zweite Speichern ändert dieselbe Zeile')
    pruefe(db.zeilen.get('T-1').configuration.customerName === 'Muster 2', 'Änderung ist angekommen')
  }

  // 2 — fremde Änderung dazwischen
  {
    const a = entwurf('T-2', 'M-1')
    await saveProject({ configuration: a }, db)
    Object.assign(db.zeilen.get('T-2'), { configuration: { ...a, customerName: 'Von Kollegin' }, created_by_name: 'Kollegin', updated_at: '2026-12-01T11:00:00.000000+00:00' })
    let fang
    try {
      await saveProject({ configuration: { ...a, customerName: 'Meine Änderung' } }, db)
    } catch (e) {
      fang = e
    }
    pruefe(fang instanceof EntwurfKonflikt && fang.art === 'geaendert', 'Fremde Änderung dazwischen ⇒ Konflikt „geändert"', fang?.message)
    pruefe(db.zeilen.get('T-2').configuration.customerName === 'Von Kollegin', 'Der fremde Stand wurde NICHT überschrieben')
    let nochmal
    try {
      await saveProject({ configuration: { ...a, customerName: 'Noch eine' } }, db)
    } catch (e) {
      nochmal = e
    }
    pruefe(nochmal instanceof EntwurfKonflikt, 'Der Konflikt bleibt bestehen, bis der Stand neu geladen wurde')
  }

  // 3 — Nummern-Kollision mit fremdem Entwurf
  {
    await saveProject({ configuration: entwurf('CRAMER-2026-AB-0001', 'M-7', { customerName: 'Kunde von Berater 7' }) }, db)
    vergissBasis('CRAMER-2026-AB-0001') // zweiter Berater = anderer Browser, kennt den Stand nicht
    let fang
    try {
      await saveProject({ configuration: entwurf('CRAMER-2026-AB-0001', 'M-8', { createdAt: '2026-12-01T09:30:00.000Z', customerName: 'Kunde von Berater 8' }) }, db)
    } catch (e) {
      fang = e
    }
    pruefe(fang instanceof EntwurfKonflikt && fang.art === 'nummer', 'Gleiche Entwurfsnummer bei anderem Berater ⇒ Kollision', fang?.message)
    pruefe(db.zeilen.get('CRAMER-2026-AB-0001').configuration.customerName === 'Kunde von Berater 7', 'Der fremde Entwurf bleibt unberührt (früher: still überschrieben)')
  }

  // 4 — Antwort verloren, Wiederholung
  {
    const a = entwurf('T-4', 'M-1')
    await saveProject({ configuration: a }, db)
    db.stand.antwortVerlieren = 1
    const neu = { ...a, customerName: 'Neu' }
    let netz
    try {
      await saveProject({ configuration: neu }, db)
    } catch (e) {
      netz = e
    }
    pruefe(netz && !(netz instanceof EntwurfKonflikt), 'Verlorene Antwort wird als Netzwerkfehler gemeldet, nicht als Konflikt')
    const wieder = await saveProject({ configuration: neu }, db).catch((e) => e)
    pruefe(!(wieder instanceof Error), 'Wiederholung mit gleichem Inhalt gelingt ohne falschen Alarm', wieder?.message)
    const weiter = await saveProject({ configuration: { ...neu, customerName: 'Danach' } }, db).catch((e) => e)
    pruefe(!(weiter instanceof Error) && db.zeilen.get('T-4').configuration.customerName === 'Danach', 'Danach läuft das Speichern normal weiter')
  }

  // 5 — zwei Speicherungen gleichzeitig
  {
    const a = entwurf('T-5', 'M-1')
    await saveProject({ configuration: a }, db)
    const ergebnisse = await Promise.allSettled([
      saveProject({ configuration: { ...a, customerName: 'Erste' } }, db),
      saveProject({ configuration: { ...a, customerName: 'Zweite' } }, db),
      saveProject({ configuration: { ...a, customerName: 'Dritte' } }, db),
    ])
    pruefe(ergebnisse.every((e) => e.status === 'fulfilled'), 'Drei gleichzeitige Speicherungen desselben Entwurfs: kein Selbst-Konflikt', ergebnisse.map((e) => e.status))
    pruefe(db.zeilen.get('T-5').configuration.customerName === 'Dritte', 'Es gilt die zuletzt ausgelöste Speicherung')
  }

  // 6 — Wiederaufnahme nach Neuladen derselben Sitzung (Stand vergessen, eigener Entwurf)
  {
    const a = entwurf('T-6', 'M-1')
    await saveProject({ configuration: a }, db)
    vergissBasis('T-6')
    const r = await saveProject({ configuration: { ...a, customerName: 'Nach Neustart' } }, db).catch((e) => e)
    pruefe(!(r instanceof Error) && db.zeilen.get('T-6').configuration.customerName === 'Nach Neustart', 'Eigener Entwurf ohne bekannten Stand: wird als Fortsetzung erkannt (gleicher Berater, gleiche Anlagezeit)', r?.message)
  }

  // 7 — zwischenzeitlich gelöscht
  {
    const a = entwurf('T-7', 'M-1')
    await saveProject({ configuration: a }, db)
    db.zeilen.delete('T-7')
    const r = await saveProject({ configuration: { ...a, customerName: 'Neu angelegt' } }, db).catch((e) => e)
    pruefe(!(r instanceof Error) && db.zeilen.has('T-7'), 'Zwischenzeitlich gelöschter Entwurf wird wieder angelegt (wie bisher)', r?.message)
  }
} catch (e) {
  pruefe(false, 'Härtungs-Prüfung über Vite-SSR', e?.stack?.split('\n').slice(0, 4).join(' | '))
} finally {
  await server?.close()
}

console.log(fehler === 0 ? c.green(c.bold('\nAlle Prüfungen bestanden.\n')) : c.red(c.bold(`\n${fehler} Befund(e).\n`)))
process.exit(fehler === 0 ? 0 : 1)
