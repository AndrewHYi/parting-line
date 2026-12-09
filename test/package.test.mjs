import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { openPage } from './fixture.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url));

test('candidate source is one self-contained TypeScript module', async () => {
  const text = await readFile(new URL('../src/index.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /^\s*(?:\/\/|\/\*+|\*)\s*@ts-nocheck\b/im, 'keep strict type checking enabled');
  const source = ts.createSourceFile('index.ts', text, ts.ScriptTarget.Latest, true);
  assert.equal(source.referencedFiles.length + source.typeReferenceDirectives.length + source.libReferenceDirectives.length, 0,
    'keep declarations in src/index.ts');
  function visit(node) {
    const isImport = ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node) || ts.isImportTypeNode(node)
      || (ts.isExportDeclaration(node) && node.moduleSpecifier)
      || (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(node.expression) && node.expression.text === 'require')));
    assert.ok(!isImport, 'keep the uploader self-contained in src/index.ts');
    ts.forEachChild(node, visit);
  }
  visit(source);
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
