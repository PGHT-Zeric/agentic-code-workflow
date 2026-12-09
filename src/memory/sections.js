// Markdown -> sections. A section is one heading plus the text up to the next heading.
// Headings inside code fences are ignored. Light front matter (title, type, tags, updated).

import { countTokens } from '../core/tokens.js';

const HEADING = /^(#{1,4})\s+(.+?)\s*#*\s*$/;
const FENCE = /^\s{0,3}(```|~~~)/;
const DATE = /(\d{4}-\d{2}-\d{2})/;

const unquote = (s) => s.replace(/^["']|["']$/g, '');

/** Split `---` front matter from the body. `lineOffset` keeps line numbers true to the file. */
export function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text);
  if (!m) return { meta: {}, body: text, lineOffset: 0 };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const raw = kv[2].trim();
    meta[kv[1].toLowerCase()] = raw.startsWith('[') && raw.endsWith(']')
      ? raw.slice(1, -1).split(',').map((s) => unquote(s.trim())).filter(Boolean)
      : unquote(raw);
  }
  return { meta, body: text.slice(m[0].length), lineOffset: m[0].split('\n').length - 1 };
}

export function slugify(heading) {
  return heading.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'section';
}

/** active | gotcha | decision | note | archive | doc, from the front matter or the file name. */
export function typeOf(file, meta = {}) {
  if (meta.type) return String(meta.type);
  const f = file.toLowerCase();
  if (f.endsWith('active_context.md')) return 'active';
  if (f.endsWith('gotchas.md')) return 'gotcha';
  if (f.endsWith('key_decisions.md') || f.includes('/adr/')) return 'decision';
  if (f.startsWith('mem/notes/')) return 'note';
  if (f.startsWith('mem/archive/')) return 'archive';
  return 'doc';
}

function sectionDate(heading, body, meta) {
  const head = /^(\d{4}-\d{2}-\d{2})\b/.exec(heading)?.[1];
  if (head) return head;
  const line = body.split('\n').slice(0, 3).find((l) => /^[_*]*(updated|added|date)\b/i.test(l));
  return (line && DATE.exec(line)?.[1]) || (meta.updated && DATE.exec(String(meta.updated))?.[1]) || null;
}

/** Parse one file. `file` is the posix path relative to the project root. */
export function parseSections(text, file) {
  const { meta, body, lineOffset } = parseFrontmatter(text);
  const raw = [];
  let cur = null;
  let fenced = false;
  body.split(/\r?\n/).forEach((line, i) => {
    const lineNo = i + 1 + lineOffset;
    if (FENCE.test(line)) fenced = !fenced;
    const h = fenced ? null : HEADING.exec(line);
    if (h) {
      cur = { heading: h[2].trim(), level: h[1].length, line: lineNo, lines: [] };
      raw.push(cur);
      return;
    }
    if (!cur && !line.trim()) return;
    if (!cur) {
      cur = { heading: meta.title ?? file.replace(/^.*\//, '').replace(/\.md$/i, ''), level: 0, line: lineNo, lines: [] };
      raw.push(cur);
    }
    cur.lines.push(line);
  });

  const used = new Map();
  const type = typeOf(file, meta);
  const tags = Array.isArray(meta.tags) ? meta.tags : meta.tags ? [meta.tags] : [];
  return raw.map((s) => {
    const base = slugify(s.heading);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    const slug = n === 1 ? base : `${base}-${n}`;
    const text2 = s.lines.join('\n').trim();
    return {
      id: `${file}#${slug}`,
      file,
      slug,
      heading: s.heading,
      level: s.level,
      line: s.line,
      body: text2,
      tokens: countTokens(`${s.heading}\n${text2}`),
      type,
      tags,
      updated: sectionDate(s.heading, text2, meta),
    };
  });
}
