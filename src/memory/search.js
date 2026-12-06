// Section-level BM25. Pure lexical ranking: no database, no embeddings, no network.

const K1 = 1.2;
const B = 0.75;
export const STOP = new Set(('a an and are as at be by do does for from how i in is it its not of on or so that the this to was we what when why with you your').split(' '));

/** Light stemmer: plural and -ing/-ed endings. Applied to index and query alike. */
export function stem(word) {
  let w = word;
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('sses')) return w.slice(0, -2);
  if (w.endsWith('ing') && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith('ed') && w.length > 4) w = w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  return w;
}

/** Terms from free text. Splits camelCase, snake_case, paths; drops stop words. */
export function tokenize(text) {
  const spaced = String(text).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return (spaced.match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1 && !STOP.has(t)).map(stem);
}

function weighted(section) {
  const tf = new Map();
  const add = (terms, weight) => terms.forEach((t) => tf.set(t, (tf.get(t) ?? 0) + weight));
  add(tokenize(section.heading), 3);
  add(tokenize(section.tags.join(' ')), 2);
  add(tokenize(section.file), 1);
  add(tokenize(section.body), 1);
  let len = 0;
  tf.forEach((v) => (len += v));
  return { tf, len };
}

export function buildIndex(sections) {
  const docs = sections.map(weighted);
  const df = new Map();
  docs.forEach((d) => d.tf.forEach((_, t) => df.set(t, (df.get(t) ?? 0) + 1)));
  const avg = docs.reduce((a, d) => a + d.len, 0) / Math.max(1, docs.length);
  return { docs, df, avg, n: docs.length };
}

/** A short line that shows why a section matched. */
export function snippetFor(section, queryTerms) {
  const lines = section.body.split('\n').map((l) => l.trim()).filter(Boolean);
  const hit = lines.find((l) => tokenize(l).some((t) => queryTerms.includes(t))) ?? lines[0] ?? '';
  const clean = hit.replace(/^[-*>#\s`_]+/, '').replace(/[*_`]/g, '');
  return clean.length > 110 ? `${clean.slice(0, 107)}...` : clean;
}

/** Rank sections for a query. Returns [{ section, score, snippet }]. */
export function searchIndex(index, sections, query, { limit = 5, type = null } = {}) {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length) return [];
  const hits = [];
  index.docs.forEach((d, i) => {
    if (type && sections[i].type !== type) return;
    let score = 0;
    for (const t of terms) {
      const f = d.tf.get(t);
      if (!f) continue;
      const df = index.df.get(t);
      const idf = Math.log(1 + (index.n - df + 0.5) / (df + 0.5));
      score += (idf * f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.len) / index.avg));
    }
    if (score > 0) hits.push({ section: sections[i], score, snippet: snippetFor(sections[i], terms) });
  });
  return hits.sort((a, b) => b.score - a.score || a.section.tokens - b.section.tokens).slice(0, limit);
}
