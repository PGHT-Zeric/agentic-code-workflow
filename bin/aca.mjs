#!/usr/bin/env node
// Entry point. Checks the Node version before loading any code that needs it.
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 20 || (major === 20 && minor < 19)) {
  console.error(`aca needs Node.js >= 20.19 (found ${process.versions.node}).`);
  process.exit(1);
}

// `aca ... | head` closes our stdout early. That is not an error.
process.stdout.on('error', (e) => {
  if (e.code === 'EPIPE') process.exit(0);
  throw e;
});

const { main } = await import('../src/cli/main.js');
process.exitCode = await main(process.argv.slice(2));
