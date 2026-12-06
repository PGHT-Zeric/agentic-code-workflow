import { parseArgs } from 'node:util';

/** A user mistake (bad flag, missing value). Printed without a stack, exit code 2. */
export class UsageError extends Error {}

/**
 * Parse flags and positionals.
 * `spec` maps flag names to `{ type: 'boolean' | 'string', short?, multiple? }`.
 */
export function parseFlags(argv, spec = {}) {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      options: spec,
      allowPositionals: true,
      strict: true,
    });
    return { flags: { ...values }, args: positionals };
  } catch (e) {
    throw new UsageError(e.message);
  }
}
