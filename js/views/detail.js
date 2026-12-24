// Wein-Detail: großes Foto, alle Angaben, Trinkfenster, Trinken, Bearbeiten und Löschen.

import { h, toast, dialog } from '../ui.js';
import { wineImage } from '../images.js';
import { getWine, saveWine, deleteWine } from '../db.js';
import { resizeImage, renderCrop } from '../image.js';
import { openCropper } from './cropper.js';
import { DEFAULT_CROP_PARAMS } from '../constants.js';
import { placeLabel, averageRating, formatRating, sortTastings } from '../logic.js';
import { rateTasting } from './rating.js';
import { typeBadge, statusBadge, stars, fmtDate } from './wines.js';
import { icon } from '../icons.js';
import { homeHash } from '../nav.js';
import { drinkWine } from './drink.js';

const fmtMoney = (n) => (n == null ? '' : n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }));

export async function createDetailView(config, id) {
  const wine = await getWine(id);
  if (!wine) {
    return h('div', { class: 'view' }, h('div', { class: 'empty' }, h('p', {}, 'Diesen Wein gibt es nicht mehr.'),
      h('a', { class: 'btn block', href: '#/weine' }, 'Zur Weinliste')));
  }
  const archived = wine.status === 'archived';

  const window_ = [wine.drinkFrom, wine.drinkTo].some(Boolean)
    ? `${wine.drinkFrom || '…'} – ${wine.drinkTo || '…'}` : '';

  // Nur Zeilen mit Inhalt anzeigen
  const rows = [
    ['Getrunken am', fmtDate(wine.drunkAt)],
    ['Weingut', wine.winery],
    ['Jahrgang', wine.vintage],
    ['Flaschengröße', wine.bottleSize],
    ['Land', wine.country],
    ['Region', wine.region],
    ['Rebsorten', wine.grapes],
    ['Alkohol', wine.abv != null ? `${String(wine.abv).replace('.', ',')} % vol.` : ''],
    ['Trinkfenster', window_],
    ['Kaufpreis', fmtMoney(wine.price)],
    ['Marktwert', fmtMoney(wine.marketValue)],
    ['Herkunft', wine.origin === 'gift' ? 'Geschenk' : 'Gekauft'],
    [wine.origin === 'gift' ? 'Geschenk von' : 'Gekauft bei', wine.origin === 'gift' ? wine.giftFrom : wine.boughtAt],
    [wine.origin === 'gift' ? 'Erhalten am' : 'Gekauft am', fmtDate(wine.acquiredDate)],
    ['Eingelagert am', fmtDate(wine.storedAt)],
    ['Speiseempfehlung', wine.pairing],
  ].filter(([, v]) => v !== '' && v != null);

  const placed = wine.places || [];
  const unplaced = wine.count - placed.length;

  // "Zuschnitt ändern": gleicher Zuschnitt-Schritt mit dem vorhandenen Foto.
  // "Neu aufnehmen" im Zuschnitt öffnet die Kamera und ersetzt danach Foto und Zuschnitt.
  const cameraInput = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  async function changeCrop(photo = wine.photo, params = wine.cropParams || DEFAULT_CROP_PARAMS) {
    try {
      const res = await openCropper({ blob: photo, params });
      if (!res) return;
      if (res.retake) { cameraInput.click(); return; }
      const { blob, params: finalParams } = await renderCrop(photo, res.params);
      const current = (await getWine(wine.id)) || wine;
      await saveWine({ ...current, photo, crop: blob, cropParams: finalParams });
      toast('Zuschnitt gespeichert');
      window.dispatchEvent(new Event('wr:refresh'));
    } catch (err) {
      toast(err.message);
    }
  }
  const libraryInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  for (const input of [cameraInput, libraryInput]) {
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      try { await changeCrop(await resizeImage(file), { ...DEFAULT_CROP_PARAMS }); } catch (err) { toast(err.message); }
    });
  }

  // Unter dem großen Bild: Ausschnitt ändern, oder "Foto hinzufügen", wenn das Foto fehlt
  const imageRow = wine.photo
    ? !archived && h('div', { class: 'crop-row' },
      wineImage(wine, { className: 'round-preview small', alt: 'Bild im Regal' }),
      h('div', { class: 'crop-row-text' },
        h('strong', {}, 'Bild im Regal'),
        h('span', { class: 'muted small' }, 'So erscheint der Wein im Regal.')),
      h('button', { class: 'btn', onclick: () => changeCrop() }, 'Zuschnitt ändern'))
    : h('div', { class: 'crop-row' },
      h('div', { class: 'crop-row-text' },
        h('strong', {}, 'Foto hinzufügen'),
        h('span', { class: 'muted small' }, wine.imageUnreadable
          ? 'Ein Bild lässt sich gerade nicht lesen. Schließe die App ganz und öffne sie noch einmal. Hilft das nicht: neu aufnehmen oder ein Backup importieren.'
          : 'Zu diesem Wein gibt es noch kein Foto.')),
      h('button', { class: 'btn', onclick: () => cameraInput.click() }, 'Aufnehmen'),
      h('button', { class: 'btn', onclick: () => libraryInput.click() }, 'Aus Fotos'));

  // Durchschnitt und Verlauf aller Verkostungen; jede lässt sich (nach)bewerten
  function ratingCard() {
    if (!wine.tastings?.length) return null;
    const r = averageRating(wine);
    const rate = async (t) => {
      try { if (await rateTasting(wine, t.id)) { toast('Bewertung gespeichert'); window.dispatchEvent(new Event('wr:refresh')); } }
      catch (err) { toast(err.message); }
    };
    return h('div', { class: 'card tastings' },
      h('div', { class: 'row' }, h('strong', {}, 'Bewertung'),
        r ? h('span', { class: 'rating big-rating' }, `${stars(r.average)} ${formatRating(r.average)}`)
          : h('span', { class: 'muted' }, 'noch keine')),
      sortTastings(wine.tastings).map((t) => h('div', { class: 'tasting' },
        h('div', { class: 'tasting-head' },
          h('span', { class: 'muted small' }, t.date ? fmtDate(t.date) : 'Frühere Bewertung'),
          t.rating != null && h('span', { class: 'rating', 'aria-label': `${t.rating} von 5 Sternen` }, stars(t.rating))),
        t.note && h('p', { class: 'notes' }, t.note),
        h('button', { class: 'btn small' + (t.rating == null ? ' primary' : ''), onclick: () => rate(t) }, t.rating == null ? 'Jetzt bewerten' : 'Ändern'))));
  }

  async function onDelete() {
    const ok = await dialog({
      title: 'Wein löschen?',
      message: `„${wine.name}“${archived ? '' : ` mit ${wine.count} ${wine.count === 1 ? 'Flasche' : 'Flaschen'}`} wird endgültig gelöscht. Das lässt sich nicht rückgängig machen.`,
      buttons: [{ label: 'Endgültig löschen', value: true, danger: true }, { label: 'Abbrechen', value: false, primary: true }],
    });
    if (!ok) return;
    await deleteWine(wine.id);
    toast('Wein gelöscht');
    location.hash = homeHash(archived ? '#/archiv' : '#/weine');
  }

  return h('div', { class: 'view' },
    h('header', { class: 'view-header' },
      h('button', { class: 'back', onclick: () => history.back() }, '‹ Zurück'),
      h('h1', {}, wine.name)),
    wineImage(wine, { prefer: 'photo', className: 'detail-photo' }),
    imageRow, cameraInput, libraryInput,
    h('div', { class: 'detail-badges' }, typeBadge(wine.type),
      archived ? h('span', { class: 'status archived' }, 'Getrunken') : statusBadge(wine)),

    !archived && h('button', { class: 'btn primary big block', onclick: () => drinkWine(wine, config) }, icon('glass'), 'Wein trinken'),

    !archived && h('div', { class: 'card' },
      h('div', { class: 'row' }, h('strong', {}, 'Flaschen'), h('strong', {}, String(wine.count))),
      h('div', { class: 'row top' }, h('span', {}, 'Lagerplatz'),
        h('span', { class: 'muted right' },
          placed.length ? placed.map((p) => h('div', {}, placeLabel(config, p))) : 'kein Platz zugewiesen',
          placed.length && unplaced > 0 ? h('div', {}, `${unplaced} ohne Platz`) : null))),

    h('div', { class: 'card' }, rows.map(([k, v]) =>
      h('div', { class: 'row top' }, h('span', { class: 'muted' }, k), h('span', { class: 'right' }, String(v))))),

    ratingCard(),

    h('div', { class: 'detail-actions' },
      !archived && h('a', { class: 'btn big grow', href: `#/wein/${wine.id}/bearbeiten` }, 'Bearbeiten'),
      h('button', { class: 'btn big danger' + (archived ? ' grow' : ''), onclick: onDelete }, 'Löschen')));
}
