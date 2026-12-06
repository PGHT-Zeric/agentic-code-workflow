// The engineering standards every agent receives. The user can edit ~/.aca/standards.md;
// that copy wins over the template shipped with aca.

import path from 'node:path';
import { readText } from '../core/fsx.js';
import { acaHome } from '../core/paths.js';
import { readTemplate } from '../core/template.js';

export const standardsFile = () => path.join(acaHome(), 'standards.md');

export const standardsTemplate = () => readTemplate('global', 'standards.md');

/** The standards text to hand to agents. */
export const standardsText = () => (readText(standardsFile()) ?? standardsTemplate()).trimEnd();
