import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { methods, testPath } from './checkpoints.mjs';

// Read regular blobs from the verified head without checking out the fork's
// tools, environment, package metadata, or Git attributes on the grader.
export function materialize(repository, base, head) {
  const git = (...args) => execFileSync('git', ['-C', repository, ...args]);
  const changed = git('diff', '--no-renames', '--name-only', '-z', base, head).toString().split('\0').filter(Boolean);
  if (!changed.includes('src/index.ts')) {
    assert.ok(changed.length && changed.every(path => /^(README|CONTRIBUTING|SECURITY)\.md$|^docs\/.+\.md$/.test(path)),
      'Use an upstream maintenance branch for assignment tooling');
    return 'documentation';
  }
  const expected = ['src/index.ts', ...methods.map(testPath)];
  let format = 'checkpoints';
  if (changed.length === 1 && !git('ls-tree', base, '--', 'scripts/checkpoints.mjs').length) format = 'legacy';
  else assert.deepEqual(changed.sort(), expected.sort(), 'Submit src/index.ts and nine named candidate tests');
  const blobs = changed.map(path => {
    assert.match(git('ls-tree', head, '--', path).toString(), /^100644 blob /, 'Expected a regular source file: ' + path);
    return [path, git('show', head + ':' + path)];
  });
  if (format === 'checkpoints') mkdirSync(join(repository, 'test/candidate'), { recursive: true });
  for (const [path, bytes] of blobs) writeFileSync(join(repository, path), bytes);
  return format;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [base, head] = process.argv.slice(2);
  const format = materialize('.', base, head);
  appendFileSync(process.env.GITHUB_OUTPUT,
    'kind=' + (format === 'documentation' ? 'maintenance' : 'submission') + '\nformat=' + format + '\nbase=' + base + '\n');
}
