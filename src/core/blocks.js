// Managed blocks: aca owns the text between its markers and never touches the rest.

const MARKS = {
  md: (id) => [`<!-- aca:begin ${id} -->`, `<!-- aca:end ${id} -->`],
  hash: (id) => [`# aca:begin ${id}`, `# aca:end ${id}`],
};

function eolOf(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

/** Locate a block. Throws on a missing end marker instead of guessing. */
export function findBlock(text, id, style = 'md') {
  const [open, close] = MARKS[style](id);
  const start = text.indexOf(open);
  if (start === -1) return null;
  const stop = text.indexOf(close, start + open.length);
  if (stop === -1) throw new Error(`Block "${id}" has no end marker; fix the file by hand`);
  return { start, end: stop + close.length, body: text.slice(start + open.length, stop) };
}

/** Insert or replace a block. Idempotent; keeps the file's line endings. */
export function upsertBlock(text, id, body, style = 'md') {
  const eol = eolOf(text);
  const [open, close] = MARKS[style](id);
  const inner = body.replace(/\r?\n/g, eol).replace(/(\r?\n)+$/, '');
  const block = `${open}${eol}${inner}${eol}${close}`;
  const hit = findBlock(text, id, style);
  if (hit) return text.slice(0, hit.start) + block + text.slice(hit.end);
  if (!text.trim()) return `${block}${eol}`;
  const gap = text.endsWith(eol + eol) ? '' : text.endsWith(eol) ? eol : eol + eol;
  return `${text}${gap}${block}${eol}`;
}

/** Remove a block. `empty` is true when nothing but whitespace remains. */
export function removeBlock(text, id, style = 'md') {
  const hit = findBlock(text, id, style);
  if (!hit) return { text, removed: false, empty: !text.trim() };
  const eol = eolOf(text);
  let before = text.slice(0, hit.start);
  const after = text.slice(hit.end).replace(/^\r?\n/, '');
  before = before.trim() ? before.replace(/(\r?\n){2,}$/, eol) : '';
  const next = before + after;
  return { text: next, removed: true, empty: !next.trim() };
}
