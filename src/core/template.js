import path from 'node:path';
import { readText } from './fsx.js';
import { PKG_ROOT } from './paths.js';

/** Read a file from templates/ with LF line endings, whatever line endings the checkout used. */
export function readTemplate(...parts) {
  return (readText(path.join(PKG_ROOT, 'templates', ...parts)) ?? '').replace(/\r\n/g, '\n');
}
