// Datenmodell-Version und Migrationen (reine Logik, auch in Node testbar).
//
// SCHEMA_VERSION ist zugleich die IndexedDB-Version (siehe db.js) und steht in jedem Backup.
//
// So fügst du später eine Änderung am Datenmodell hinzu (Beispiel: Version 2):
//   1. SCHEMA_VERSION auf 2 erhöhen.
//   2. Hier in STEPS einen Schritt "1" ergänzen, der Daten von Version 1 auf 2 hebt:
//        1: (data) => ({ ...data, wines: data.wines.map((w) => ({ ...w, neuesFeld: '' })) }),
//   3. Falls sich Speicher/Indizes ändern: in db.js migrate() einen "if (oldVersion < 2)"-Block ergänzen.
// Dieselben Schritte laufen beim Update der App (IndexedDB) und beim Import älterer Backups.

import { DEFAULT_CROP_PARAMS } from './constants.js';

export const SCHEMA_VERSION = 3;

// STEPS[n] hebt { wines, shelfConfig } von Version n auf n + 1.
// Schritte dürfen die Eingabe nicht verändern, sondern liefern neue Objekte.
export const STEPS = {
  // Version 1 → 2: Wein bekommt einen runden Bildausschnitt fürs Regal.
  //   crop        – quadratisches Bild (Blob), wird nach dem Start im Hintergrund aus dem Foto erzeugt
  //   cropParams  – gewählter Ausschnitt { cx, cy, zoom }, Vorgabe: Mitte
  // Vorhandene Felder bleiben unangetastet; schon gesetzte neue Felder werden nicht überschrieben.
  1: (data) => ({
    ...data,
    wines: (data.wines || []).map((w) => ({
      ...w,
      crop: w.crop ?? null,
      cropParams: w.cropParams ?? { ...DEFAULT_CROP_PARAMS },
    })),
  }),
  // Version 2 → 3: Verkostungen statt einer einzelnen Bewertung, dazu elid/lwin aus der Weinsuche.
  2: (data) => ({ ...data, wines: (data.wines || []).map(toTastings) }),
};

// Alte Felder: rating = 0 bis 5, auch mit Komma (Eingabefeld) bzw. 1 bis 5 Sterne (beim letzten Trinken);
// notes = "Verkostungsnotiz". Beides wird EIN Verkostungs-Eintrag mit 1 bis 5 Sternen. Der alte Zahlenwert
// bleibt als legacyRating erhalten. Mehrfaches Anwenden ändert nichts.
function toTastings(w) {
  const { rating, notes, ...rest } = w;
  const tastings = [...(w.tastings || [])];
  const hasRating = rating != null && rating !== '' && Number.isFinite(Number(rating));
  const note = String(notes ?? '').trim();
  if (hasRating || note) {
    tastings.push({
      id: `alt-${tastings.length + 1}`,
      date: w.drunkAt || null, // bei Weinen im Bestand ist kein Trinkdatum bekannt
      rating: hasRating ? Math.min(5, Math.max(1, Math.round(Number(rating)))) : null,
      note,
      ...(hasRating ? { legacyRating: Number(rating) } : {}),
    });
  }
  return { ...rest, tastings, elid: w.elid ?? null, lwin: w.lwin ?? null };
}

// Hebt einen einzelnen Datensatz aus der Datenbank auf das aktuelle Modell. Die Schritte sind so
// geschrieben, dass sie mehrfach angewendet werden dürfen. Liefert { record, changed }.
export function upgradeRecord(record, steps = STEPS) {
  const [next] = migrateData({ wines: [record] }, 1, SCHEMA_VERSION, steps).wines;
  const changed = Object.keys({ ...record, ...next }).some((k) => !(k in record) || !(k in next));
  return { record: next, changed };
}

export function migrateData(data, from, to = SCHEMA_VERSION, steps = STEPS) {
  if (from > to) {
    throw new Error(`Die Daten haben Version ${from}, diese App kennt nur Version ${to}. Bitte die App aktualisieren.`);
  }
  let current = data;
  for (let v = from; v < to; v++) {
    if (!steps[v]) throw new Error(`Es fehlt die Migration von Version ${v} auf ${v + 1}.`);
    current = steps[v](current);
  }
  return current;
}
