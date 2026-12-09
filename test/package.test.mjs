import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileCandidate } from '../scripts/candidate-build.mjs';
import { openPage } from './fixture.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url));

test('the trusted compiler accepts only static imports of reviewed package roots', () => {
  assert.throws(() => compileCandidate('export default interface OnlyTypes {}'), /runtime default export/);
  for (const statement of [
    "import 'other-package';", "import { nanoid } from 'nanoid/non-secure';", "import './local.js';",
    "import 'https://example.invalid/plugin.js';", "export * from 'ky';", "void import('ky');",
    "import value = require('ky');", "type Imported = typeof import('ky');",
    "/// <reference path='./extra.ts' />", "// @ts-nocheck"
  ]) {
    assert.throws(() => compileCandidate(statement + '\nexport default class {}'), /reviewed|static imports|type checking/, statement);
  }
});

test('a dependency-free submission keeps the original TypeScript output byte for byte', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'seep-plain-build-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'src'));
  const source = 'const identity = <T>(value: T): T => value;\nexport default class { readonly id = identity(17); }';
  await writeFile(join(dir, 'src/index.ts'), source);
  await writeFile(join(dir, 'tsconfig.json'), await readFile(join(root, 'tsconfig.json')));
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  execFileSync(process.execPath, [tsc, '-p', dir]);
  const output = compileCandidate(source);
  assert.equal(output.javascript, await readFile(join(dir, 'dist/index.js'), 'utf8'));
  assert.equal(output.declaration, await readFile(join(dir, 'dist/index.d.ts'), 'utf8'));
});

test('reviewed libraries run from one licensed browser module', async t => {
  const source = `
import ky from 'ky';
import { nanoid } from 'nanoid';
import { parse, string } from 'valibot';
if ('process' in globalThis) throw new Error('Browser fixture');
export default class Example {
  async sample(): Promise<string[]> {
    return [nanoid(), parse(string(), await ky.get('/sample').json())];
  }
}`;
  const { javascript, declaration } = compileCandidate(source);
  assert.equal(compileCandidate(source).javascript, javascript);
  assert.doesNotMatch(declaration, /import/);
  for (const notice of ['ky@2.2.0', 'nanoid@6.0.2', 'valibot@1.6.0', 'Sindre Sorhus', 'Andrey Sitnik', 'Fabian Hiller']) {
    assert.ok(javascript.includes(notice), notice);
  }
  const dir = await mkdtemp(join(tmpdir(), 'seep-reviewed-build-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'index.js');
  await writeFile(file, javascript);
  const page = await openPage(t, file, (req, res) => {
    if (req.url === '/sample') return res.writeHead(200, { 'Content-Type': 'application/json' }).end('"sample"');
    res.writeHead(404).end();
  });
  const [id, value] = await page.evaluate(() => window.uploader.sample());
  assert.match(id, /^[A-Za-z0-9_-]{21}$/);
  assert.equal(value, 'sample');
});

test('a clean tarball install resolves the public types and loads the class in Chromium', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'seep-consumer-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const runNpm = (args, cwd) => execFileSync('npm', args, { cwd, encoding: 'utf8', timeout: 30000 });
  const [packed] = JSON.parse(runNpm(['pack', '--ignore-scripts', '--json', '--pack-destination', temp], root));
  const shipped = packed.files.map(file => file.path);
  assert.ok(shipped.includes('dist/index.js'));
  assert.ok(shipped.includes('dist/index.d.ts'));
  const project = join(temp, 'consumer');
  await mkdir(project);
  await writeFile(join(project, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  runNpm(['install', '--offline', '--no-audit', '--no-fund', join(temp, packed.filename)], project);
  await writeFile(join(project, 'consumer.ts'), `
import Uploader from '@sublimate-demo/seep';
const uploader = new Uploader();
uploader.setup({ endpoint: '/a/signer' });
const result: Promise<string> = uploader.add({
  name: 'sample.bin',
  file: new Blob(['sample']),
  progress(fraction) { fraction.toFixed(2); },
  complete(response, key) { response.clone(); key.toUpperCase(); },
  error(message) { message.toLowerCase(); }
});
const cleanup: Promise<void> = uploader.cancel();

async function useCheckpoints(file: Blob, signal: AbortSignal) {
  const endpoint = '/a/signer';
  const [part] = uploader.sliceFile(file);
  const upload = await uploader.startUpload(endpoint, { requestId: 'example-request-id', name: 'sample.bin', size: file.size }, signal);
  const [signed] = await uploader.signParts(endpoint, upload, [part.partNumber], signal);
  const receipt = await uploader.putPart(part, signed, signal);
  const completed: Response = await uploader.completeUpload(endpoint, upload, [receipt]);
  await uploader.abortUpload(endpoint, upload);
  await uploader.abortUpload(endpoint, {requestId: upload.requestId, name: 'sample.bin'});
  return completed;
}
`);
  execFileSync(process.execPath, [tsc, '--strict', '--noEmit', '--module', 'NodeNext', '--target', 'ES2022',
    '--lib', 'ES2022,DOM,DOM.Iterable', 'consumer.ts'], { cwd: project });
  // Resolve the installed ESM entry without executing submitted code in Node.
  const entry = execFileSync(process.execPath, ['--input-type=module', '-e',
    "console.log(import.meta.resolve('@sublimate-demo/seep'))"], { cwd: project, encoding: 'utf8' }).trim();
  const page = await openPage(t, new URL(entry));
  assert.deepEqual(await page.evaluate(() =>
    ['setup', 'add', 'cancel'].map(name => typeof window.uploader[name])), ['function', 'function', 'function']);
});
