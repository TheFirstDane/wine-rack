// Tests für Verkostungen (Bewertung je getrunkener Flasche) und die Umwandlung alter Bewertungen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  drinkBottle, setTasting, averageRating, formatRating, sortTastings, mergeInto, validateWineInput,
  matchesShelfFilter, activeFilterChips, removeFilterChip, EMPTY_SHELF_FILTER,
} from '../js/logic.js';
import { migrateData, upgradeRecord, SCHEMA_VERSION } from '../js/migrations.js';
import { createBackup, parseBackup, BACKUP_FORMAT } from '../js/backup.js';

const NOW = new Date(2026, 11, 24);
const wine = (over = {}) => ({ id: 1, name: 'A', type: 'red', count: 2, places: [], status: 'active', drunkAt: null, tastings: [], ...over });
const convert = (over) => upgradeRecord({ id: 1, name: 'A', status: 'active', ...over }).record;

// ---- Umwandlung der alten Felder ----

test('Alte Bewertung 0–5 wird zu 1–5 Sternen, der alte Wert bleibt erhalten', () => {
  const stars = (rating) => convert({ rating }).tastings[0].rating;
  assert.equal(stars(4.5), 5);
  assert.equal(stars(4.4), 4);
  assert.equal(stars(2), 2);
  assert.equal(stars(0), 1, '0 war eine sehr schlechte Bewertung, nicht "keine"');
  assert.equal(stars(5), 5);
  assert.equal(convert({ rating: 4.5 }).tastings[0].legacyRating, 4.5);
});

test('Alte Notiz wird übernommen, die alten Felder verschwinden', () => {
  const w = convert({ rating: 3, notes: '  Würzig  ', drunkAt: '2026-05-01', status: 'archived' });
  assert.deepEqual(w.tastings, [{ id: 'alt-1', date: '2026-05-01', rating: 3, note: 'Würzig', legacyRating: 3 }]);
  assert.ok(!('rating' in w) && !('notes' in w));
});

test('Nur Notiz: Eintrag ohne Sterne; nichts vorhanden: leere Liste', () => {
  assert.deepEqual(convert({ notes: 'offen' }).tastings, [{ id: 'alt-1', date: null, rating: null, note: 'offen' }]);
  assert.deepEqual(convert({ rating: null, notes: '' }).tastings, []);
  assert.deepEqual(convert({}).tastings, []);
});

test('Mehrfaches Anwenden ändert nichts und die Eingabe bleibt unverändert', () => {
  const input = { id: 1, name: 'A', rating: 4, notes: 'x', photo: 'foto' };
  const copy = { ...input };
  const once = upgradeRecord(input);
  assert.equal(once.changed, true);
  assert.deepEqual(input, copy);
  const twice = upgradeRecord(once.record);
  assert.equal(twice.changed, false);
  assert.deepEqual(twice.record, once.record);
  assert.equal(once.record.photo, 'foto', 'Fotos werden nicht angefasst');
});

test('Datenmodell ist Version 3 mit elid und lwin', () => {
  assert.equal(SCHEMA_VERSION, 3);
  const [w] = migrateData({ wines: [{ name: 'A' }] }, 1).wines;
  assert.equal(w.elid, null);
  assert.equal(w.lwin, null);
});

// ---- Trinken und Bewerten ----

test('Jede getrunkene Flasche bekommt einen eigenen Eintrag, auch die letzte', () => {
  const first = drinkBottle(wine(), null, { now: NOW, tastingId: 't1' });
  const second = drinkBottle(first.wine, null, { now: NOW, tastingId: 't2' });
  assert.equal(second.archived, true);
  assert.deepEqual(second.wine.tastings.map((t) => [t.id, t.date, t.rating]), [['t1', '2026-12-24', null], ['t2', '2026-12-24', null]]);
  assert.equal(second.tastingId, 't2');
});

test('Bewerten ändert nur den gewählten Eintrag; ungültige Sterne gelten als "keine"', () => {
  const w = wine({ tastings: [{ id: 'a', rating: null, note: '' }, { id: 'b', rating: 2, note: 'ja' }] });
  const next = setTasting(w, 'a', { rating: 4, note: ' gut ' });
  assert.deepEqual(next.tastings[0], { id: 'a', rating: 4, note: 'gut' });
  assert.equal(next.tastings[1], w.tastings[1]);
  assert.equal(w.tastings[0].rating, null);
  assert.equal(setTasting(w, 'b', { rating: 9, note: '' }).tastings[1].rating, null);
});

test('Durchschnitt zählt nur bewertete Einträge', () => {
  assert.equal(averageRating(wine()), null);
  assert.equal(averageRating(wine({ tastings: [{ rating: null }] })), null);
  assert.deepEqual(averageRating(wine({ tastings: [{ rating: 4 }, { rating: 5 }, { rating: null }] })), { average: 4.5, count: 2 });
  assert.equal(formatRating(4.5), '4,5');
  assert.equal(formatRating(11 / 3), '3,7');
});

test('Verlauf: neueste zuerst, Einträge ohne Datum am Ende', () => {
  const list = [{ id: 'alt', date: null }, { id: 'x', date: '2026-01-01' }, { id: 'y', date: '2026-03-01' }, { id: 'z', date: '2026-03-01' }];
  assert.deepEqual(sortTastings(list).map((t) => t.id), ['z', 'y', 'x', 'alt']);
});

test('Formular: speichern setzt keine Verkostungen zurück; Zusammenführen behält alle', () => {
  const { wine: fromForm } = validateWineInput({ photo: {}, name: 'A', type: 'red' });
  assert.ok(!('tastings' in fromForm) && !('rating' in fromForm) && !('notes' in fromForm));
  const merged = mergeInto(wine({ tastings: [{ id: 'a' }] }), { ...fromForm, tastings: [] });
  assert.deepEqual(merged.tastings, [{ id: 'a' }]);
});

test('Filter Mindestbewertung mit Chip', () => {
  const config = { shelves: [] };
  const f = { ...EMPTY_SHELF_FILTER, types: [], minRating: 4 };
  assert.equal(matchesShelfFilter(wine({ tastings: [{ rating: 4 }, { rating: 5 }] }), f, config), true);
  assert.equal(matchesShelfFilter(wine({ tastings: [{ rating: 3 }] }), f, config), false);
  assert.equal(matchesShelfFilter(wine(), f, config), false, 'unbewertet passt nicht');
  const [chip] = activeFilterChips(f);
  assert.equal(chip.label, 'ab 4 Sternen');
  assert.equal(removeFilterChip(f, chip).minRating, 0);
});

// ---- Backup ----

const config = { version: 1, shelves: [{ id: 'a', name: 'F', slots: 2, zone: 'upper' }] };

test('Backup: Verkostungen, elid und lwin überstehen Export und Import', async () => {
  const tastings = [{ id: 't1', date: '2026-12-24', rating: 4, note: 'fein' }];
  const text = JSON.stringify(await createBackup({ wines: [wine({ tastings, elid: 'E1', lwin: '1234567', photo: null, crop: null })], shelfConfig: config, appVersion: 't' }));
  const res = parseBackup(text);
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(res.data.wines[0].tastings, tastings);
  assert.equal(res.data.wines[0].elid, 'E1');
  assert.equal(res.data.wines[0].lwin, '1234567');
});

test('Backup: alte Datei (Version 2) wird beim Import umgewandelt', () => {
  const old = { format: BACKUP_FORMAT, schemaVersion: 2, shelfConfig: config,
    wines: [{ name: 'Alt', type: 'red', count: 0, status: 'archived', drunkAt: '2026-02-02', places: [], rating: 4.5, notes: 'toll' }] };
  const res = parseBackup(JSON.stringify(old));
  assert.equal(res.ok, true, res.error);
  assert.equal(res.data.wines[0].tastings[0].rating, 5);
  assert.equal(res.data.wines[0].tastings[0].note, 'toll');
  assert.equal(res.data.wines[0].tastings[0].date, '2026-02-02');
});

test('Backup: kaputte Verkostungen werden abgelehnt', () => {
  const bad = { format: BACKUP_FORMAT, schemaVersion: 3, shelfConfig: config,
    wines: [{ name: 'A', type: 'red', count: 1, status: 'active', places: [], tastings: [{ id: 'x', rating: 7 }] }] };
  assert.match(parseBackup(JSON.stringify(bad)).error, /Verkostungen/);
});
