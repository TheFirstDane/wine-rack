// Zentrale Bild-Funktionen: Speicherformat, Anzeige und Rückfälle.
//
// WICHTIG: In IndexedDB liegen Bilder NIE als Blob, sondern als Bytes { type, data: ArrayBuffer }.
// Grund: Safari (iOS) verliert die Datei hinter einem Blob, wenn ein aus der Datenbank gelesener
// Eintrag wieder gespeichert wird (z. B. beim Bearbeiten). Das Bild ist dann unwiederbringlich weg.
// db.js wandelt beim Speichern (dehydrateWine) und Lesen (hydrateWine) um; alle anderen Teile der
// App arbeiten weiter mit Blobs, die nur im Arbeitsspeicher leben.

import { h, blobUrl } from './ui.js';
import { WINE_TYPES } from './constants.js';

export const IMAGE_FIELDS = ['photo', 'crop'];
const UNREADABLE = Symbol('unreadable');

export const isStoredImage = (v) => !!v && typeof v === 'object' && v.data instanceof ArrayBuffer;

// Lassen sich die Bytes eines Blobs noch lesen? (Ein zweiter Versuch, falls es nur kurz hakt.)
export async function readBytes(blob) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { return await blob.arrayBuffer(); } catch { /* nochmal versuchen */ }
  }
  return UNREADABLE;
}

// Blob → gespeichertes Format. null = kein Bild; UNREADABLE = Bilddaten sind verloren.
async function toStored(value) {
  if (!value) return null;
  if (isStoredImage(value)) return value;
  const data = await readBytes(value);
  return data === UNREADABLE ? UNREADABLE : { type: value.type || 'image/jpeg', data };
}

// Wein für die Datenbank vorbereiten. Liefert { record, unreadable } (Namen der nicht lesbaren Bilder).
export async function dehydrateWine(wine) {
  const record = { ...wine };
  delete record.imageUnreadable; // nur ein Merker im Arbeitsspeicher
  const unreadable = [];
  for (const key of IMAGE_FIELDS) {
    const stored = await toStored(wine[key]);
    if (stored === UNREADABLE) { record[key] = null; unreadable.push(key); }
    else record[key] = stored;
  }
  return { record, unreadable };
}

export const UNREADABLE_MESSAGE = 'Ein Bild dieses Weins lässt sich gerade nicht lesen. Damit nichts verloren geht, wurde nicht gespeichert. Schließe die App ganz und öffne sie noch einmal.';

// Sicherheitsnetz beim Speichern: Ein vorhandenes Bild wird nie durch "nichts" ersetzt.
// Die App hat keine Funktion, ein Bild zu löschen. Fehlt es im neuen Eintrag, bleibt das alte.
// Ist das alte noch als Blob gespeichert und gerade nicht lesbar, wird NICHT gespeichert: Safari kann
// solche Bilder nach einem Neustart wieder lesen, ein Überschreiben würde sie endgültig entfernen.
export async function keepExistingImages(record, previous) {
  if (!previous) return record;
  const next = { ...record };
  for (const key of IMAGE_FIELDS) {
    if (next[key] || !previous[key]) continue;
    const stored = await toStored(previous[key]);
    if (stored === UNREADABLE) throw new Error(UNREADABLE_MESSAGE);
    next[key] = stored;
  }
  return next;
}

// Datensatz aus der Datenbank → Wein mit Blobs im Arbeitsspeicher.
export async function hydrateWine(record) {
  const wine = { ...record };
  for (const key of IMAGE_FIELDS) {
    const value = record[key];
    if (isStoredImage(value)) wine[key] = new Blob([value.data], { type: value.type });
    else if (value) {
      // Altbestand (noch als Blob gespeichert): vollständig in den Arbeitsspeicher lesen, damit die App
      // nie einen an die Datenbank gebundenen Blob anzeigt. Bei beschädigten Einträgen kann selbst das
      // erste Byte noch "funktionieren", deshalb wird alles gelesen.
      const data = await readBytes(value);
      if (data !== UNREADABLE) wine[key] = new Blob([data], { type: value.type || 'image/jpeg' });
      else {
        wine[key] = null;
        wine.imageUnreadable = true; // in der Datenbank bleibt der Eintrag unangetastet
      }
    }
  }
  return wine;
}

// ---- Anzeige ------------------------------------------------------------------------------

const typeVar = Object.fromEntries(WINE_TYPES.map((t) => [t.key, t.cssVar]));

// Platzhalter in der Farbe des Weintyps (statt eines kaputten Bild-Symbols)
export function placeholderImage(type, className = '', alt = '') {
  return h('span', {
    class: `${className} no-photo`.trim(), role: 'img', 'aria-label': alt ? `Kein Bild: ${alt}` : 'Kein Bild',
    style: { '--type-color': `var(${typeVar[type] || '--type-other'})` },
  });
}

// Zeigt die erste Quelle, die sich laden lässt. Scheitert das Laden, wird die Adresse einmal neu
// aus den Bilddaten erzeugt, dann die nächste Quelle versucht und zuletzt onFail aufgerufen.
export function showImage(img, sources, onFail) {
  const list = sources.filter(Boolean);
  let index = 0;
  let retried = false;
  const next = () => {
    if (index < list.length) img.src = blobUrl(list[index]);
    else onFail?.();
  };
  img.onerror = async () => {
    if (!retried && list[index]) {
      retried = true;
      const data = await readBytes(list[index]);
      if (data !== UNREADABLE) { img.src = blobUrl(new Blob([data], { type: list[index].type })); return; }
    }
    retried = false;
    index++;
    next();
  };
  next();
}

// Bild eines Weins als Element. prefer: 'crop' (Etikett-Ausschnitt) oder 'photo' (Originalfoto);
// fehlt das bevorzugte Bild, wird das andere genommen, sonst der Platzhalter.
export function wineImage(wine, { prefer = 'crop', className = '', alt = wine.name, lazy = false, onFail } = {}) {
  const sources = (prefer === 'crop' ? [wine.crop, wine.photo] : [wine.photo, wine.crop]).filter(Boolean);
  if (!sources.length) return placeholderImage(wine.type, className, alt);
  const img = h('img', { class: className, alt, draggable: 'false', loading: lazy ? 'lazy' : null });
  showImage(img, sources, onFail || (() => img.replaceWith(placeholderImage(wine.type, className, alt))));
  return img;
}

// Lässt sich das Bild als Bild lesen? (nur im Browser)
export async function canDecode(blob) {
  try {
    const bitmap = await createImageBitmap(blob);
    bitmap.close?.();
    return true;
  } catch {
    return false;
  }
}
