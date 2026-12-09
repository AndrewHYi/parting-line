import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import { checkCommits, checkTransition } from '../scripts/atomic-checkpoints.mjs';
import { runAuthored } from '../scripts/authored-tests.mjs';
import { methods, registered, testPath } from '../scripts/checkpoints.mjs';
import { materialize } from '../scripts/read-submission.mjs';

const stub = name => `throw new Error('TODO: implement Seep.${name}');`;
const starter = 'export default class Example {\n' + methods.map(name => name + '() { ' + stub(name) + ' }').join('\n') + '\n}';

test('nine regular, additive source/test pairs form the accepted history and staged snapshots', t => {
  const dir = mkdtempSync(join(tmpdir(), 'seep-history-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '--quiet');
  git('config', 'core.hooksPath', '/dev/null'); // This isolated fixture tests the policies directly.
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  for (const subdir of ['src', 'scripts', 'test/candidate']) mkdirSync(join(dir, subdir), { recursive: true });
  writeFileSync(join(dir, 'scripts/checkpoints.mjs'), '// new format marker\n');
  const source = join(dir, 'src/index.ts');
  let text = starter;
  writeFileSync(source, text);
  git('add', '.');
  git('commit', '-qm', 'chore: initialize fixture');
  const base = git('rev-parse', 'HEAD');
  for (const [i, method] of methods.entries()) {
    text = text.replace(stub(method), 'return ' + i + ';');
    writeFileSync(source, text);
    writeFileSync(join(dir, testPath(method)), 'export default (uploader, assert) => assert(uploader.' + method + '() === ' + i + ');');
    git('add', '.');
    assert.equal(checkCommits(dir, 'HEAD', '--staged'), i + 1);
    git('commit', '-qm', 'feat(' + method + '): exercise the checkpoint');
  }
  const tip = git('rev-parse', 'HEAD');
  assert.equal(checkCommits(dir, tip + '~9', tip), 9);
  assert.throws(() => checkCommits(dir, base, tip + '~1'), /nine conventional/);
  git('switch', '--detach', '--quiet', base);
  assert.equal(materialize(dir, base, tip), 'checkpoints');
  assert.deepEqual(registered(dir), methods);
  assert.equal(readFileSync(source, 'utf8'), text);
  rmSync(join(dir, testPath('cancel')));
  symlinkSync(source, join(dir, testPath('cancel')));
  assert.throws(() => registered(dir), /Unexpected candidate test/);
  git('add', '.');
  git('commit', '-qm', 'test: invalid symlink');
  assert.throws(() => materialize(dir, base, git('rev-parse', 'HEAD')), /regular source file/);
});

test('a checkpoint cannot complete another method or disguise an unfinished method', () => {
  const first = starter.replace(stub('setup'), 'return 1;');
  assert.throws(() => checkTransition(starter, first.replace(stub('cancel'), 'return 2;'), 'setup', new Set()), /only change/);
  assert.throws(() => checkTransition(starter, first.replace('cancel()', 'cancel(p = 3)'), 'setup', new Set()), /only change/);
  const disguised = starter.replace(stub('cancel'), 'if (true) ' + stub('cancel'));
  assert.throws(() => checkTransition(disguised, disguised.replace(stub('setup'), 'return 1;'), 'setup', new Set()), /starter TODO/);
});

test('authored assertions and calls are checked in fresh Chromium pages', async () => {
  const browser = await chromium.launch();
  const module = 'export default class Example { setup() { return 10; } }';
  const run = authored => runAuthored(browser, 'setup', module, authored);
  try {
    await run('export default (u, assert) => { assert(u.setup() === 10 && typeof window === "object"); window.previous = true; }');
    await run('export default (u, assert) => assert(!window.previous && u.setup() === 10);');
    await assert.rejects(run('export default u => u.setup();'), /passing assertion/);
    await assert.rejects(run('export default (u, assert) => assert(true);'), /must exercise/);
    await assert.rejects(run('export default (u, assert) => assert(u.setup() === 17, "wrong answer");'), /wrong answer/);
  } finally { await browser.close(); }
});
