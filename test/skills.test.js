// The shipped skills are instructions agents follow literally, so they must stay true to the CLI.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, read } from './support.js';
import { COMMANDS } from '../src/cli/main.js';
import { countTokens } from '../src/core/tokens.js';

const SKILLS = path.join(ROOT, 'skills');
const NAMES = ['aca-adopt', 'aca-audit', 'aca-build', 'aca-plan', 'aca-start', 'aca-tasks'];

function parse(name) {
  const text = read(path.join(SKILLS, name, 'SKILL.md'));
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
  const field = (key) => new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(head)?.[1]?.trim() ?? '';
  return { text, head, name: field('name'), description: field('description') };
}

test('six skills ship, each a folder holding only SKILL.md', () => {
  const found = fs.readdirSync(SKILLS).sort();
  assert.deepEqual(found, NAMES);
  for (const name of NAMES) assert.deepEqual(fs.readdirSync(path.join(SKILLS, name)), ['SKILL.md']);
});

test('frontmatter is valid: name matches its folder, description says what and when', () => {
  for (const name of NAMES) {
    const skill = parse(name);
    assert.equal(skill.name, name);
    assert.match(skill.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(skill.name.length <= 64);
    assert.ok(skill.description.length > 40 && skill.description.length <= 1024, `${name} description length`);
    assert.match(skill.description, /\buse\b/i, `${name} says when to use it`);
  }
});

// Agents parse the frontmatter as YAML. A plain value that holds ": " or " #", or opens with an indicator
// character, is a syntax error and the skill silently fails to load. The check is stricter than YAML needs,
// on purpose: it is a dependency-free stand-in for a real parser.
const YAML_UNSAFE = /^[-?:,[\]{}#&*!|>%@`'"]|:(\s|$)|\s#/;

test('frontmatter is plain YAML: single "key: value" lines with no ": " or " #" inside a plain value', () => {
  const bad = [];
  for (const name of NAMES) {
    for (const line of parse(name).head.split(/\r?\n/)) {
      const [, key, value] = /^([a-z][a-z-]*):\s+(.*)$/.exec(line) ?? [];
      const quoted = value !== undefined && /^(["']).*\1$/.test(value);
      if (key === undefined || (!quoted && YAML_UNSAFE.test(value))) bad.push(`${name}: ${line.slice(0, 80)}`);
    }
  }
  assert.deepEqual(bad, [], 'these frontmatter lines are not valid YAML, so agents skip the skill');
});

test('descriptions are the always-on cost: all six stay under 300 tokens', () => {
  const total = NAMES.reduce((sum, n) => sum + countTokens(`${parse(n).name}: ${parse(n).description}`), 0);
  assert.ok(total < 300, `descriptions cost ~${total} tokens`);
});

test('bodies stay short enough to read on demand', () => {
  for (const name of NAMES) assert.ok(countTokens(parse(name).text) < 700, `${name} is ${countTokens(parse(name).text)} tokens`);
});

test('every aca command and flag a skill names exists', async () => {
  const MEM_SUBS = ['search', 'show', 'list', 'add', 'handoff'];
  const TASK_SUBS = ['add', 'list', 'show', 'edit', 'start', 'done', 'stop', 'status', 'priority', 'rm', 'serve'];
  for (const name of NAMES) {
    for (const [, snippet] of parse(name).text.matchAll(/`(aca [^`]+)`/g)) {
      const [, command, second] = snippet.split(/\s+/);
      assert.ok(COMMANDS[command], `${name}: unknown command in \`${snippet}\``);
      if (command === 'mem') assert.ok(MEM_SUBS.includes(second), `${name}: unknown mem subcommand in \`${snippet}\``);
      if (command === 'task') assert.ok(TASK_SUBS.includes(second), `${name}: unknown task subcommand in \`${snippet}\``);
      const { usage } = await COMMANDS[command][2]();
      for (const flag of snippet.match(/--[a-z-]+/g) ?? []) assert.ok(usage.includes(flag), `${name}: \`${snippet}\` uses ${flag}, which \`aca ${command}\` does not document`);
    }
  }
});

test('the skills put tasks on the list and take them off it, and never teach an agent to override the edit guard', () => {
  const text = (name) => parse(name).text;
  assert.match(text('aca-plan'), /`aca task add "<title>" --priority high\|medium\|low`/);
  assert.match(text('aca-start'), /`aca task start <id> --session <your session id>`/);
  assert.match(text('aca-build'), /`aca task done <id>`/);
  for (const name of NAMES) assert.doesNotMatch(text(name), /aca lock/, `${name} must not tell an agent how to release another agent's file`);
});

test('skills never point at other skills that do not exist', () => {
  for (const name of NAMES) {
    for (const [, ref] of parse(name).text.matchAll(/`(aca-[a-z]+)` skill/g)) assert.ok(NAMES.includes(ref), `${name} mentions ${ref}`);
  }
});
