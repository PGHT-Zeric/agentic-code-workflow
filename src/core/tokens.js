/** Rough token estimate (about 4 characters per token). Always shown with "~". */
export function countTokens(text) {
  return Math.ceil((text ?? '').length / 4);
}

/** Cut text to roughly `max` tokens at a line boundary. */
export function clipTokens(text, max) {
  if (countTokens(text) <= max) return text;
  const lines = text.split('\n');
  const kept = [];
  let used = 0;
  for (const line of lines) {
    used += countTokens(`${line}\n`);
    if (used > max) break;
    kept.push(line);
  }
  return `${kept.join('\n')}\n... (clipped, ~${countTokens(text)} tokens total)`;
}
