// Vorschläge unter dem Feld "Weinname": sucht beim Tippen in der Weinliste auf dem Gerät und füllt
// die Felder aus. Alles bleibt danach frei bearbeitbar; "Vorschlag zurücknehmen" stellt den Stand davor her.

import { h, dialog } from '../ui.js';
import { WINE_TYPES } from '../constants.js';
import { MIN_QUERY, parseQuery, conflictingFields, FILL_FIELDS } from '../winesearch.js';

const typeVar = Object.fromEntries(WINE_TYPES.map((t) => [t.key, t.cssVar]));
const DELAY = 200;

// ---- Worker (einmal pro Sitzung, lädt die Liste erst bei der ersten Suche) ------------------
let worker = null;
let nextId = 0;
const waiting = new Map();

function search(query) {
  if (!worker) {
    worker = new Worker(new URL('../lwin-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { waiting.get(data.id)?.(data); waiting.delete(data.id); };
    worker.onerror = () => { for (const done of waiting.values()) done({ error: 'Suche nicht verfügbar' }); waiting.clear(); worker = null; };
  }
  const id = ++nextId;
  return new Promise((resolve) => { waiting.set(id, resolve); worker.postMessage({ id, query }); });
}

const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);

// Quellenangabe (CC BY 4.0), auch in den Einstellungen
export const attribution = () => h('p', { class: 'muted small attribution' },
  'Weindaten: ', link('https://www.liv-ex.com/lwin/', 'LWIN von Liv-ex'), ', ',
  link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0'), ' (gekürzt und umgewandelt)');

// input: das Namensfeld. read(): aktuelle Werte, write(werte): Felder setzen (liefert die geänderten
// Elemente für die Markierung). Liefert { el, getLwin() }.
export function createWineSuggest({ input, read, write, lwin = null }) {
  let currentLwin = lwin;
  let timer = null;
  let latest = 0;
  let undoState = null;

  const status = h('div', { class: 'suggest-status muted small', 'aria-live': 'polite' });
  const list = h('div', { class: 'suggest-list' });
  const credit = attribution();
  credit.hidden = true;
  const undo = h('button', { type: 'button', class: 'btn small', hidden: true, onclick: () => {
    write(undoState.values);
    currentLwin = undoState.lwin;
    undo.hidden = true;
  } }, 'Vorschlag zurücknehmen');
  const el = h('div', { class: 'suggest' }, status, list, undo, credit);

  const clear = () => { list.replaceChildren(); status.textContent = ''; credit.hidden = true; };

  async function apply(s) {
    const before = read();
    const conflicts = conflictingFields(before, s);
    let replace = true;
    if (conflicts.length) {
      replace = await dialog({
        title: 'Eingetragene Angaben ersetzen?',
        message: 'Du hast schon etwas ausgefüllt, das vom Vorschlag abweicht.',
        buttons: [{ label: 'Ja', value: true, primary: true }, { label: 'Nein', value: false }],
      });
      if (replace === null) return;
    }
    const next = { name: s.name };
    for (const key of FILL_FIELDS) {
      if (s[key] && (replace || !String(before[key] ?? '').trim())) next[key] = String(s[key]);
    }
    undoState = { values: before, lwin: currentLwin };
    currentLwin = s.lwin;
    for (const changed of write(next)) {
      changed.classList.add('autofilled');
      setTimeout(() => changed.classList.remove('autofilled'), 2500);
    }
    clear();
    undo.hidden = false;
  }

  function card(s) {
    return h('button', { type: 'button', class: 'suggest-card', onclick: () => apply(s) },
      h('span', { class: 'dot', style: { '--chip-color': `var(${typeVar[s.type] || '--type-other'})` } }),
      h('span', { class: 'suggest-text' },
        h('strong', {}, s.name, s.classification ? ` · ${s.classification}` : ''),
        h('span', { class: 'muted small' }, s.winery),
        h('span', { class: 'muted small' }, [s.region, s.country].filter(Boolean).join(' · '))));
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const id = ++latest;
    const text = input.value;
    if (parseQuery(text).words.join('').length < MIN_QUERY) { clear(); return; }
    timer = setTimeout(async () => {
      status.textContent = 'Suche …';
      const { results, error } = await search(text);
      if (id !== latest || !el.isConnected) return; // inzwischen weitergetippt
      list.replaceChildren(...(results || []).map(card));
      list.scrollTop = 0;
      credit.hidden = !results?.length;
      status.textContent = error ? 'Die Weinliste ist gerade nicht verfügbar. Du kannst alles selbst eintragen.'
        : results.length ? '' : 'Kein Wein gefunden, du kannst alles selbst eintragen.';
    }, DELAY);
  });

  return { el, getLwin: () => currentLwin };
}
