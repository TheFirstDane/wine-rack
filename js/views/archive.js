// Archiv: getrunkene Weine mit Datum, Bewertung und Notiz.

import { h } from '../ui.js';
import { icon } from '../icons.js';
import { getAllWines } from '../db.js';
import { sortArchive } from '../logic.js';
import { typeBadge, fmtDate, ratingLine } from './wines.js';
import { sortTastings } from '../logic.js';
import { wineImage } from '../images.js';

const latestNote = (w) => sortTastings(w.tastings).find((t) => t.note)?.note;

export async function createArchiveView() {
  const wines = sortArchive((await getAllWines()).filter((w) => w.status === 'archived'));

  const header = h('header', { class: 'view-header' },
    h('h1', {}, 'Archiv'),
    h('p', { class: 'muted' }, wines.length ? `${wines.length} ${wines.length === 1 ? 'Wein' : 'Weine'} getrunken` : 'Noch nichts getrunken'));

  if (!wines.length) {
    return h('div', { class: 'view' }, header,
      h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, icon('archive')),
        h('p', {}, 'Wenn du die letzte Flasche eines Weins trinkst, erscheint er hier mit Datum, Bewertung und Notiz.')));
  }

  return h('div', { class: 'view' }, header,
    h('div', { class: 'cards' }, wines.map((w, i) => h('a', { class: 'wine-card archive-card', href: `#/wein/${w.id}`, 'data-wine-id': w.id, style: { '--i': i } },
      wineImage(w, { className: 'wine-thumb', lazy: true }),
      h('div', { class: 'wine-card-body' },
        h('strong', { class: 'wine-name' }, w.name),
        h('span', { class: 'muted small' }, [w.winery, w.vintage].filter(Boolean).join(' · ') || 'ohne Weingut'),
        h('span', { class: 'small' }, `Getrunken am ${fmtDate(w.drunkAt)}`),
        ratingLine(w) || h('span', { class: 'small to-rate' }, 'Jetzt bewerten'),
        latestNote(w) && h('span', { class: 'muted small clamp' }, latestNote(w)),
        h('div', { class: 'wine-card-meta' }, typeBadge(w.type)))))));
}
