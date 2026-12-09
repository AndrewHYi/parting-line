import { run } from 'node:test';
import { fileURLToPath } from 'node:url';

import { methods as steps, registered } from './checkpoints.mjs';
const [mode, name, ...extra] = process.argv.slice(2);
const one = mode === 'one';
if (extra.length || (one ? !steps.includes(name) : !['all', 'starter', 'staged'].includes(mode) || name !== undefined)) {
  console.error('Usage: npm run step -- METHOD\nChoose one of: ' + steps.join(', ') + '\nRun npm run steps to see all checkpoints.');
  process.exit(2);
}

const selected = one ? [name] : steps;
const results = new Map();
const file = fileURLToPath(new URL('../test/steps.test.mjs', import.meta.url));
for await (const { type, data } of run({
  files: [file], timeout: 30_000,
  testNamePatterns: one ? [new RegExp('^' + name + '$')] : undefined,
})) {
  if (type !== 'test:pass' && type !== 'test:fail') continue;
  if (!selected.includes(data.name)) {
    if (type === 'test:fail') {
      console.error(data.details.error.message);
      process.exitCode = 1;
    }
    continue;
  }
  const error = data.details.error?.message ?? '';
  const unimplemented = error.split('\n')[0] === 'page.evaluate: Error: TODO: implement Seep.' + data.name;
  const status = data.skip || data.todo ? 'SKIPPED'
    : type === 'test:pass' ? 'PASS' : unimplemented ? 'TODO' : 'FAIL';
  results.set(data.name, status);
  console.log(status.padEnd(8) + data.name);
  if (status === 'FAIL') console.error(error);
}
const count = status => [...results.values()].filter(result => result === status).length;
if (mode === 'staged') {
  const completed = registered();
  if (!completed.length || steps.some(step => results.get(step) !== (completed.includes(step) ? 'PASS' : 'TODO'))) {
    console.error('Every authored checkpoint must pass and every unfinished checkpoint must report its own TODO.');
    process.exitCode = 1;
  }
} else if (mode === 'starter') {
  console.log(count('TODO') + '/' + steps.length + ' checkpoints reached their own starter TODO.');
  if (count('TODO') !== steps.length) process.exitCode = 1;
} else {
  console.log(count('PASS') + '/' + selected.length + ' checkpoints passed.');
  const unfinished = selected.find(step => results.get(step) !== 'PASS');
  if (unfinished) {
    console.log('See ' + unfinished + ' in src/index.ts for its hint. Run npm run step -- ' + unfinished + ' to try again.');
    process.exitCode = 1;
  } else if (one) {
    const next = steps[steps.indexOf(name) + 1];
    console.log(next ? 'Next checkpoint: npm run step -- ' + next : 'Run npm run check to grade the whole uploader.');
  }
}
