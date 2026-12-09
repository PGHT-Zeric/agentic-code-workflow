// `aca mem compact`: make the memory files agents read often smaller without losing anything.
// The oldest Status lines of mem/ACTIVE_CONTEXT.md and the done tasks of mem/TASKS.md move, word for word,
// to mem/archive/<month>.md, which `aca mem search` still finds. Decisions, gotchas and notes are never
// touched: they are read one section at a time, so their size costs nothing until a section is asked for.
// The result is a plan (src/core/plan.js), so the caller previews it, backs files up and applies it.

import path from 'node:path';
import { readText } from '../core/fsx.js';
import { countTokens } from '../core/tokens.js';
import { writeFileOp } from '../core/plan.js';
import { TASKS_FILE } from '../tasks/store.js';
import { archiveFile } from './archive.js';

export const KEEP_STATUS = 6;
const ACTIVE = 'mem/ACTIVE_CONTEXT.md';
const HEADING = /^#{1,6}\s/;
const ITEM = /^([-*+]|\d+[.)])\s/;
const DONE = /^- \[[xX]\]/;

const today = () => new Date().toISOString().slice(0, 10);
const splitLines = (text) => text.split(/\r?\n/);
const eolOf = (text) => (text.includes('\r\n') ? '\r\n' : '\n');
const trimBlank = (lines) => {
  const out = [...lines];
  while (out.length && !out.at(-1).trim()) out.pop();
  while (out.length && !out[0].trim()) out.shift();
  return out;
};

/** Where each top-level list item of a section body starts; continuation lines belong to the item above. */
function itemStarts(body) {
  const starts = [];
  body.forEach((line, i) => {
    if (!line.trim()) return;
    if (!starts.length || ITEM.test(line)) starts.push(i);
  });
  return starts;
}

/** Keep the newest `keep` Status items (the last ones: the list grows downward), as written; return the rest. */
export function splitStatus(text, keep) {
  const lines = splitLines(text);
  const head = lines.findIndex((l) => /^##\s+status\s*$/i.test(l.trim()));
  if (head === -1) return null;
  const next = lines.findIndex((l, i) => i > head && HEADING.test(l));
  const end = next === -1 ? lines.length : next;
  const body = lines.slice(head + 1, end);
  const starts = itemStarts(body);
  if (starts.length <= keep) return null;
  const cut = keep === 0 ? body.length : starts[starts.length - keep];
  const out = [...lines.slice(0, head + 1), '', ...body.slice(cut), ...lines.slice(end)];
  return { text: out.join(eolOf(text)), moved: trimBlank(body.slice(0, cut)), count: starts.length - keep };
}

/** Take every done task (with its indented detail lines) out of the task list. */
export function splitTasks(text) {
  const lines = splitLines(text);
  const kept = [];
  const moved = [];
  let inDone = false;
  for (const line of lines) {
    if (DONE.test(line)) inDone = true;
    else if (!/^\s+\S/.test(line)) inDone = false;
    (inDone ? moved : kept).push(line);
  }
  const count = moved.filter((l) => DONE.test(l)).length;
  return count ? { text: kept.join(eolOf(text)), moved, count } : null;
}

function archiveText(current, date, parts) {
  const month = date.slice(0, 7);
  const base = current ?? `---\ntitle: Archive ${month}\ntype: archive\n---\n\n# Archive ${month}\n\nMoved here by \`aca mem compact\`, word for word. Find it with \`aca mem search\`.\n`;
  const blocks = parts.map((p) => `\n## ${date} ${p.label}\n\n${p.moved.join('\n')}\n`);
  return `${base.endsWith('\n') ? base : `${base}\n`}${blocks.join('')}`;
}

/**
 * What compaction would do in `root`. Returns { changes, archive, ops }: one change per shrunk file with its
 * token count before and after, the archive file, and the plan operations (empty when nothing is to move).
 */
export function planCompact(root, { keep = KEEP_STATUS, date = today() } = {}) {
  const sources = [
    { rel: ACTIVE, what: 'old Status items', split: (t) => splitStatus(t, keep), label: `from ${ACTIVE}, Status` },
    { rel: TASKS_FILE, what: 'done tasks', split: splitTasks, label: `done tasks from ${TASKS_FILE}` },
  ];
  const changes = [];
  for (const src of sources) {
    const text = readText(path.join(root, src.rel));
    const res = text === null ? null : src.split(text);
    if (res) changes.push({ file: src.rel, what: src.what, count: res.count, before: countTokens(text), after: countTokens(res.text), text: res.text, label: src.label, moved: res.moved });
  }
  const archive = archiveFile(date);
  if (!changes.length) return { changes, archive, ops: [] };

  const archiveAbs = path.join(root, archive);
  const ops = [
    // The archive is written first: if anything fails after it, the text exists twice, never zero times.
    writeFileOp(archiveAbs, archiveText(readText(archiveAbs), date, changes), { overwrite: true }),
    ...changes.map((c) => writeFileOp(path.join(root, c.file), c.text, { overwrite: true })),
  ];
  return { changes: changes.map(({ text, moved, label, ...rest }) => rest), archive, ops };
}
