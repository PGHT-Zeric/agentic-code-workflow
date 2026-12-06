// The list of pinned components aca can wire in: MCP servers, CLI add-ons and guides.

import path from 'node:path';
import { readJson } from '../core/fsx.js';
import { UsageError } from '../core/args.js';
import { PKG_ROOT } from '../core/paths.js';

const KINDS = new Set(['mcp', 'cli', 'guide']);

function check(registry) {
  if (!Array.isArray(registry?.components)) throw new Error('registry/components.json is missing or invalid');
  for (const c of registry.components) {
    if (!c.id || !KINDS.has(c.kind)) throw new Error(`registry: bad component ${JSON.stringify(c.id)}`);
    if (c.kind === 'mcp' && !(c.server?.name && c.server?.command)) throw new Error(`registry: ${c.id} needs server.name and server.command`);
    if (c.kind === 'cli' && !(c.bin && c.install?.command && c.install?.args?.length)) throw new Error(`registry: ${c.id} needs bin and install.command/args`);
  }
  return registry;
}

export function loadRegistry() {
  return check(readJson(path.join(PKG_ROOT, 'registry', 'components.json'), null));
}

export const listComponents = () => loadRegistry().components;

/** Components with the given ids. Unknown ids throw, naming the valid ones. */
export function pickComponents(ids) {
  const all = listComponents();
  const unknown = ids.filter((id) => !all.some((c) => c.id === id));
  if (unknown.length) throw new UsageError(`Unknown component: ${unknown.join(', ')}. Known: ${all.map((c) => c.id).join(', ')}`);
  return all.filter((c) => ids.includes(c.id));
}

/** MCP servers installed by default. */
export const defaultMcp = () => listComponents().filter((c) => c.kind === 'mcp' && c.default);

export const addMcpSpec = () => loadRegistry().tools?.addMcp ?? 'add-mcp@2.6.1';
