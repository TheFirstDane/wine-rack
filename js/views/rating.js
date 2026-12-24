// Bewertungsblatt: Sterne (1–5) und Notiz zu einer getrunkenen Flasche.
// Handy: Blatt von unten, Tablet: zentrierter Dialog (wie alle Dialoge, siehe css/style.css).

import { h, nextFrame } from '../ui.js';
import { getWine, saveWine } from '../db.js';
import { setTasting } from '../logic.js';

// Liefert { rating, note } bei "Speichern", null bei "Später" (auch Tipp neben das Blatt).
function askRating(wine, tasting) {
  return new Promise((resolve) => {
    let rating = tasting.rating;
    const starBtns = [1, 2, 3, 4, 5].map((n) => h('button', {
      type: 'button', class: 'star', 'aria-label': `${n} ${n === 1 ? 'Stern' : 'Sterne'}`,
      onclick: () => { rating = rating === n ? null : n; paint(); },
    }, '★'));
    const paint = () => starBtns.forEach((s, i) => {
      s.classList.toggle('on', rating != null && i < rating);
      s.setAttribute('aria-pressed', String(rating === i + 1));
    });
    const note = h('textarea', { class: 'input', rows: '3', maxlength: '2000', placeholder: 'Wie fandest du ihn?', 'aria-label': 'Wie fandest du ihn?' }, tasting.note || '');

    const close = (value) => {
      overlay.classList.remove('show');
      setTimeout(() => overlay.remove(), 200);
      resolve(value);
    };
    const overlay = h('div', { class: 'overlay rating-overlay', onclick: (e) => e.target === overlay && close(null) },
      h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true' },
        h('h2', {}, 'Wie hat dir der Wein geschmeckt?'),
        h('p', {}, [wine.name, wine.vintage].filter(Boolean).join(' · ')),
        h('div', { class: 'stars' }, starBtns),
        note,
        h('div', { class: 'dialog-buttons' },
          h('button', { class: 'btn primary', type: 'button', onclick: () => close({ rating, note: note.value }) }, 'Speichern'),
          h('button', { class: 'btn', type: 'button', onclick: () => close(null) }, 'Später'))));
    paint();
    document.body.append(overlay);
    nextFrame(() => overlay.classList.add('show'));
  });
}

// Zeigt das Blatt für eine Verkostung und speichert die Eingabe. Liefert true, wenn gespeichert wurde.
export async function rateTasting(wine, tastingId) {
  const tasting = (wine.tastings || []).find((t) => t.id === tastingId);
  if (!tasting) return false;
  const answer = await askRating(wine, tasting);
  if (!answer) return false;
  const current = await getWine(wine.id); // frisch lesen: nichts Zwischenzeitliches überschreiben
  if (!current) return false;
  await saveWine(setTasting(current, tastingId, answer));
  return true;
}
