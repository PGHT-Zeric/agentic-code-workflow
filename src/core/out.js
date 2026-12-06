const color = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const wrap = (code) => (s) => (color ? `\u001b[${code}m${s}\u001b[0m` : String(s));

export const paint = {
  dim: wrap(2),
  bold: wrap(1),
  red: wrap(31),
  green: wrap(32),
  yellow: wrap(33),
};

/** Normal output (stdout). */
export const say = (text = '') => process.stdout.write(`${text}\n`);

/** Diagnostics (stderr), so stdout stays machine-readable. */
export const warn = (text) => process.stderr.write(`${paint.yellow('warn')} ${text}\n`);
export const fail = (text) => process.stderr.write(`${paint.red('error')} ${text}\n`);

/** Left-aligned columns separated by two spaces. */
export function table(rows) {
  const widths = [];
  for (const row of rows) row.forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, String(cell).length)));
  return rows
    .map((row) => row.map((cell, i) => String(cell).padEnd(widths[i])).join('  ').trimEnd())
    .join('\n');
}
