// Web Worker: lädt die Weinliste und sucht darin, damit das Tippen nicht stockt.
// Nachrichten: { id, query } → { id, results } bzw. { id, error }

import { parseIndex, searchWines } from './winesearch.js';

let indexPromise = null;

async function loadIndex() {
  const res = await fetch(new URL('../data/lwin.tsv.gz', import.meta.url));
  if (!res.ok) throw new Error(`Weinliste nicht gefunden (${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  // Manche Server entpacken schon selbst; dann beginnt die Datei nicht mit der gzip-Kennung
  const zipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
  const stream = new Blob([bytes]).stream();
  return parseIndex(await new Response(zipped ? stream.pipeThrough(new DecompressionStream('gzip')) : stream).text());
}

self.onmessage = async ({ data: { id, query } }) => {
  try {
    indexPromise ||= loadIndex().catch((err) => { indexPromise = null; throw err; });
    const index = await indexPromise;
    self.postMessage({ id, results: query ? searchWines(index, query) : [] });
  } catch (err) {
    self.postMessage({ id, error: err.message });
  }
};
