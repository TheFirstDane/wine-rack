// Tests für das Speicherformat der Bilder (js/images.js) – reines Node.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dehydrateWine, hydrateWine, keepExistingImages, isStoredImage } from '../js/images.js';
import { planMerge } from '../js/backup.js';

const blob = (bytes) => new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' });
const bytesOf = async (b) => [...new Uint8Array(await b.arrayBuffer())];
// Wie ein in Safari beschädigter Blob: Größe steht da, Lesen schlägt fehl
const broken = { size: 100, type: 'image/jpeg', arrayBuffer: async () => { throw new TypeError('Blob loading failed'); } };

test('Speichern: Blobs werden zu Bytes, nie bleibt ein Blob im Datensatz', async () => {
  const { record } = await dehydrateWine({ name: 'A', photo: blob([1, 2, 3]), crop: blob([4]) });
  assert.ok(isStoredImage(record.photo) && isStoredImage(record.crop));
  assert.ok(!(record.photo instanceof Blob));
  assert.equal(record.photo.type, 'image/jpeg');
});

test('Lesen: Bytes werden wieder zum Blob, mit denselben Daten', async () => {
  const { record } = await dehydrateWine({ name: 'A', photo: blob([9, 8, 7]), crop: null });
  const wine = await hydrateWine(record);
  assert.ok(wine.photo instanceof Blob);
  assert.deepEqual(await bytesOf(wine.photo), [9, 8, 7]);
  assert.equal(wine.crop, null);
});

test('Mehrmals speichern und lesen verändert die Bilder nicht', async () => {
  let wine = { name: 'A', photo: blob([5, 6]), crop: blob([7]) };
  for (let i = 0; i < 5; i++) wine = await hydrateWine((await dehydrateWine({ ...wine, name: `A${i}` })).record);
  assert.deepEqual(await bytesOf(wine.photo), [5, 6]);
  assert.deepEqual(await bytesOf(wine.crop), [7]);
});

test('Sicherheitsnetz: fehlendes Bild im neuen Eintrag überschreibt das alte nicht', async () => {
  const previous = (await dehydrateWine({ photo: blob([1]), crop: blob([2]) })).record;
  const next = await keepExistingImages({ name: 'neu', photo: null, crop: undefined }, previous);
  assert.equal(next.photo, previous.photo);
  assert.equal(next.crop, previous.crop);
  assert.equal(next.name, 'neu');
});

test('Sicherheitsnetz: ein alter Blob wird dabei in Bytes umgewandelt', async () => {
  const next = await keepExistingImages({ photo: null }, { photo: blob([3, 4]) });
  assert.ok(isStoredImage(next.photo));
});

test('Sicherheitsnetz: ist das alte Bild unlesbar und kein neues da, wird nicht gespeichert', async () => {
  await assert.rejects(keepExistingImages({ photo: null }, { photo: broken }), /nicht lesen/);
});

test('Sicherheitsnetz: ein neues Foto darf ein unlesbares ersetzen', async () => {
  const fresh = (await dehydrateWine({ photo: blob([1]) })).record;
  const next = await keepExistingImages(fresh, { photo: broken, crop: null });
  assert.equal(next.photo, fresh.photo);
});

test('Lesen: beschädigter Altbestand erscheint ohne Bild und ist markiert', async () => {
  const wine = await hydrateWine({ name: 'A', photo: broken, crop: null });
  assert.equal(wine.photo, null);
  assert.equal(wine.imageUnreadable, true);
  const { record } = await dehydrateWine({ name: 'A', imageUnreadable: true, photo: null });
  assert.ok(!('imageUnreadable' in record));
});

test('Backup zusammenführen: nur fehlende Bilder werden ergänzt', () => {
  const base = { name: 'A', winery: 'W', vintage: 2019, bottleSize: '0,75 l', status: 'active', places: [] };
  const config = { shelves: [] };
  const existing = [{ ...base, id: 4, photo: null, crop: 'vorhanden', note: 'bleibt' }];
  const { toRepair, toAdd } = planMerge(existing, config, [{ ...base, photo: 'ausBackup', crop: 'ausBackup', cropParams: { zoom: 2 } }]);
  assert.equal(toAdd.length, 0);
  assert.deepEqual(toRepair, [{ id: 4, photo: 'ausBackup', crop: null, cropParams: { zoom: 2 } }]);
});
