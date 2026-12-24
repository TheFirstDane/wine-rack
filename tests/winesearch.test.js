// Tests für die Weinsuche (js/winesearch.js), mit Beispielzeilen und der echten Liste.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { parseIndex, searchWines, parseQuery, conflictingFields } from '../js/winesearch.js';

const NOW = new Date(2026, 11, 24);
const sample = parseIndex([
  'P\tSouth Africa\tCoastal Region\tStellenbosch',
  'P\tFrance\tBordeaux\tMargaux',
  'P\tFrance\tChampagne\t',
  'P\tPortugal\tDouro\t',
  '1140163\tKanonkop\tPaul Sauer\t0\tr\t\t',
  '1140176\tKanonkop\tPinotage\t0\tr\t\t',
  '1012781\tChateau Margaux\t\t1\tr\t\tPremier Cru Classe',
  '1081819\tBollinger\tSpecial Cuvee\t2\tw\ts\t',
  '1000002\tTaylor\'s\tTawny 20\t3\tr\tf\t',
].join('\n'));
const find = (q) => searchWines(sample, q, { now: NOW });

test('Eingabe: Jahrgang wird erkannt, Akzente und Satzzeichen spielen keine Rolle', () => {
  assert.deepEqual(parseQuery('Château Margaux, 2015', NOW), { words: ['chateau', 'margaux'], vintage: 2015 });
  assert.deepEqual(parseQuery('Tawny 20', NOW), { words: ['tawny', '20'], vintage: null });
});

test('Treffer füllen Name, Weingut, Land, Region, Typ und Jahrgang', () => {
  const [hit] = find('Kanonkop Paul Sauer 2021');
  assert.deepEqual(hit, { lwin: '1140163', name: 'Paul Sauer', winery: 'Kanonkop', country: 'Südafrika',
    region: 'Coastal Region, Stellenbosch', classification: '', type: 'red', vintage: 2021 });
});

test('Ohne Weinnamen (Château) heißt der Wein wie das Weingut', () => {
  const [hit] = find('chateau marg');
  assert.equal(hit.name, 'Chateau Margaux');
  assert.equal(hit.classification, 'Premier Cru Classe');
  assert.equal(hit.country, 'Frankreich');
});

test('Weintyp: Champagner und Likörwein', () => {
  assert.equal(find('bollinger')[0].type, 'champagne');
  assert.equal(find('taylor tawny')[0].type, 'other');
});

test('Ein überzähliges Wort wird ab drei Wörtern verziehen; reine Ortsangaben finden nichts', () => {
  assert.equal(find('Kanonkop Estate Paul Sauer')[0].lwin, '1140163');
  assert.deepEqual(find('Stellenbosch'), []);
  assert.deepEqual(find(''), []);
  assert.deepEqual(find('voellig unbekannt'), []);
});

test('Schon der erste Buchstabe liefert Vorschläge, Namensanfang zuerst', () => {
  assert.deepEqual(find('k').map((h) => h.winery), ['Kanonkop', 'Kanonkop']);
  assert.equal(find('b')[0].winery, 'Bollinger');
  assert.equal(find('ch')[0].winery, 'Chateau Margaux');
});

test('Ersetzen fragen: nur selbst Ausgefülltes, das abweicht', () => {
  const [hit] = find('Kanonkop Paul Sauer 2021');
  assert.deepEqual(conflictingFields({ winery: '', type: '' }, hit), []);
  assert.deepEqual(conflictingFields({ winery: 'kanonkop', type: 'white', vintage: '2019' }, hit), ['type', 'vintage']);
});

// ---- Die echte Liste ----

const real = parseIndex(gunzipSync(readFileSync(new URL('../data/lwin.tsv.gz', import.meta.url))).toString('utf8'));

test('Echte Liste: über 150.000 Weine, bekannte Weine stehen oben', () => {
  assert.ok(real.wines.length > 150000, String(real.wines.length));
  const top = (q) => searchWines(real, q, { now: NOW });
  assert.equal(top('Kanonkop Paul Sauer 2021')[0].name, 'Paul Sauer');
  assert.equal(top('Chateau Margaux 2015')[0].name, 'Chateau Margaux');
  assert.ok(top('Cloudy Bay Sauvignon Blanc').some((h) => h.winery.startsWith('Cloudy Bay')));
  assert.equal(top('Bollinger Special Cuvee')[0].type, 'champagne');
  assert.ok(top('Dönnhoff Riesling').length > 0);
  assert.equal(top('Paul Sauer').length >= 1, true);
  assert.equal(top('m').length, 50);
});
