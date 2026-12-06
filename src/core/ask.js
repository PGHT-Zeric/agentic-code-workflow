import readline from 'node:readline';

/**
 * Ask a yes/no question on the terminal. Returns `yes` when --yes was given,
 * the default when stdin is not a terminal, otherwise the typed answer.
 */
export async function confirm(question, { yes = false, defaultYes = false } = {}) {
  if (yes) return true;
  if (!process.stdin.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  const answer = await new Promise((resolve) => rl.question(`${question} [${defaultYes ? 'Y/n' : 'y/N'}] `, resolve));
  rl.close();
  const text = answer.trim();
  return text ? /^y(es)?$/i.test(text) : defaultYes;
}
