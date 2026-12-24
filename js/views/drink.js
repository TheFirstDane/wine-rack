// Ablauf "Wein trinken": ggf. Flasche wählen, bestätigen, speichern, dann bewerten.
// Nach jeder Flasche erscheint das Bewertungsblatt; bei der letzten wandert der Wein ins Archiv.

import { toast, dialog } from '../ui.js';
import { saveWine } from '../db.js';
import { drinkChoices, drinkBottle, placeLabel } from '../logic.js';
import { rateTasting } from './rating.js';

// wine: der Wein; place: schon bekannte Flasche (z. B. im Regal angetippt) oder null.
// Liefert true, wenn getrunken wurde.
export async function drinkWine(wine, config, { place = null } = {}) {
  const { placed, unplaced, needsChoice, isLast } = drinkChoices(wine);
  let chosen = place;

  if (!chosen && needsChoice) {
    const buttons = placed.map((p, i) => ({ label: placeLabel(config, p), value: i }));
    if (unplaced > 0) buttons.push({ label: unplaced === 1 ? 'Die Flasche ohne Platz' : 'Eine Flasche ohne Platz', value: 'none' });
    buttons.push({ label: 'Abbrechen', value: null });
    const v = await dialog({ title: 'Welche Flasche nimmst du?', message: wine.name, buttons });
    if (v == null) return false;
    chosen = v === 'none' ? null : placed[v];
  } else {
    const ok = await dialog({
      title: isLast ? 'Die letzte Flasche trinken?' : 'Eine Flasche trinken?',
      message: isLast ? `„${wine.name}“ wandert danach ins Archiv.`
        : `„${wine.name}“: danach bleiben ${wine.count - 1} ${wine.count - 1 === 1 ? 'Flasche' : 'Flaschen'}.`,
      buttons: [{ label: 'Prost!', value: true, primary: true }, { label: 'Abbrechen', value: false }],
    });
    if (!ok) return false;
  }

  try {
    const { wine: updated, archived, tastingId } = drinkBottle(wine, chosen);
    await saveWine(updated); // erst speichern: die Flasche zählt auch, wenn man "Später" bewertet
    await rateTasting(updated, tastingId);
    toast(archived ? 'Im Archiv gelandet' : `Prost! Noch ${updated.count} ${updated.count === 1 ? 'Flasche' : 'Flaschen'}`);
    if (archived) location.hash = '#/archiv';
    window.dispatchEvent(new Event('wr:refresh'));
    return true;
  } catch (err) {
    toast(err.message);
    return false;
  }
}
