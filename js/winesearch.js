// Weinsuche in der LWIN-Liste (reine Logik, in Node testbar).
//
// Daten: data/lwin.tsv.gz, erzeugt mit tools/build_lwin.py aus der LWIN-Datenbank von Liv-ex (CC BY 4.0).
// Die Suche läuft vollständig auf dem Gerät; es wird nichts gesendet.

import { normalizeText } from './logic.js';

// Häufige Länder auf Deutsch (so wie man sie selbst eintragen würde); alle anderen bleiben englisch.
const COUNTRIES = {
  France: 'Frankreich', Italy: 'Italien', Spain: 'Spanien', Germany: 'Deutschland', Austria: 'Österreich',
  Portugal: 'Portugal', Switzerland: 'Schweiz', 'United States': 'USA', 'United Kingdom': 'Großbritannien',
  'South Africa': 'Südafrika', Australia: 'Australien', 'New Zealand': 'Neuseeland', Argentina: 'Argentinien',
  Chile: 'Chile', Greece: 'Griechenland', Hungary: 'Ungarn', Slovenia: 'Slowenien', Croatia: 'Kroatien',
  Romania: 'Rumänien', Bulgaria: 'Bulgarien', Georgia: 'Georgien', Lebanon: 'Libanon', Israel: 'Israel',
  Canada: 'Kanada', China: 'China', Japan: 'Japan', Uruguay: 'Uruguay', Brazil: 'Brasilien',
  Luxembourg: 'Luxemburg', 'Czech Republic': 'Tschechien', Turkey: 'Türkei', Moldova: 'Moldawien',
};

export const MIN_QUERY = 1;     // Vorschläge schon ab dem ersten Buchstaben
export const MAX_RESULTS = 50;  // die Liste ist scrollbar

// Zerlegt die Eingabe: vierstellige Jahreszahl = Jahrgang, der Rest sind Suchwörter.
export function parseQuery(input, now = new Date()) {
  let vintage = null;
  const words = [];
  for (const word of normalizeText(input).split(/[^a-z0-9]+/).filter(Boolean)) {
    const year = Number(word);
    if (/^(19|20)\d\d$/.test(word) && year <= now.getFullYear() + 1 && vintage === null) vintage = year;
    else words.push(word);
  }
  return { words, vintage };
}

// Text der Datei → Suchindex. Die Vergleichstexte werden einmal vorbereitet.
export function parseIndex(text) {
  const places = [];
  const wines = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    const f = line.split('\t');
    if (f[0] === 'P') {
      const [, country = '', region = '', sub = ''] = f;
      places.push({ country, region, sub, key: ` ${words(`${country} ${COUNTRIES[country] || ''} ${region} ${sub}`)}` });
    } else {
      const [lwin, producer, wine, place, colour, kind, classification] = f;
      wines.push({ lwin, producer, wine, place: Number(place), colour, kind, classification,
        key: ` ${words(`${producer} ${wine}`)}` });
    }
  }
  return { places, wines };
}

const words = (s) => normalizeText(s).replace(/[^a-z0-9]+/g, ' ').trim();

// Punktzahl eines Weins: jedes Wort muss als Wortanfang vorkommen (im Namen zählt mehr als im Ort).
// allowMissing: so viele Wörter dürfen fehlen (für Zusätze wie "Estate" oder Tippfehler).
function score(entry, placeKey, query, allowMissing) {
  let points = 0;
  let missing = 0;
  let inName = false;
  for (const word of query) {
    const start = ` ${word}`;
    const i = entry.key.indexOf(start);
    if (i >= 0) {
      inName = true;
      const end = entry.key[i + start.length];
      points += word.length > 1 && (end === undefined || end === ' ') ? 12 : 9; // ganzes Wort besser als Wortanfang (einzelne Buchstaben sind meist Initialen)
    } else if (placeKey.includes(start)) points += 4;
    else if (entry.classification && ` ${words(entry.classification)}`.includes(start)) points += 2;
    else if (++missing > allowMissing) return 0;
  }
  if (!inName) return 0; // ein Treffer nur über Land oder Region ist zu beliebig
  // Kürzere Namen zuerst: "Paul Sauer" vor "Paul Sauer Sonderfüllung Kiste"
  // Beginnt der Name mit dem Getippten, steht er weiter oben (wichtig bei ein, zwei Buchstaben)
  if (entry.key.startsWith(` ${query.join(' ')}`)) points += 3;
  return points - missing * 6 - entry.key.length / 200;
}

// Liefert bis zu `limit` Treffer als Vorschläge.
export function searchWines(index, input, { limit = MAX_RESULTS, now } = {}) {
  const { words: query, vintage } = parseQuery(input, now);
  if (query.join('').length < MIN_QUERY) return [];
  const run = (allowMissing) => {
    const hits = [];
    for (const entry of index.wines) {
      const s = score(entry, index.places[entry.place]?.key || '', query, allowMissing);
      if (s > 0 && (hits.length < limit || s > hits[hits.length - 1].s)) {
        hits.push({ s, entry });
        hits.sort((a, b) => b.s - a.s);
        if (hits.length > limit) hits.pop();
      }
    }
    return hits;
  };
  let hits = run(0);
  if (!hits.length && query.length >= 3) hits = run(1);
  return hits.map(({ entry }) => toSuggestion(entry, index.places[entry.place], vintage));
}

// Eintrag → Felder des Formulars. Unbekanntes bleibt leer und wird dann nicht eingetragen.
export function toSuggestion(entry, place = {}, vintage = null) {
  const champagne = place.region === 'Champagne';
  let type = { r: 'red', w: 'white', p: 'rose' }[entry.colour] || '';
  if (entry.kind === 's') type = champagne ? 'champagne' : 'sparkling';
  else if (entry.kind === 'f') type = 'other';
  return {
    lwin: entry.lwin,
    name: entry.wine || entry.producer,
    winery: entry.producer,
    country: COUNTRIES[place.country] || place.country || '',
    region: [place.region, place.sub].filter((v, i, a) => v && a.indexOf(v) === i).join(', '),
    classification: entry.classification || '',
    type,
    vintage,
  };
}

// Welche selbst ausgefüllten Felder würde der Vorschlag ändern? (Weinname wird immer ersetzt,
// denn dort steht der Suchtext.) current: { winery, country, region, type, vintage } als Texte.
export const FILL_FIELDS = ['winery', 'country', 'region', 'type', 'vintage'];
export function conflictingFields(current, suggestion) {
  return FILL_FIELDS.filter((key) => {
    const have = String(current[key] ?? '').trim();
    const next = String(suggestion[key] ?? '').trim();
    return have && next && normalizeText(have) !== normalizeText(next);
  });
}
