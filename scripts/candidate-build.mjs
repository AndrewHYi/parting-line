import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const directory = dirname(fileURLToPath(import.meta.url));
const reviewed = new Map([
  ['ky', { version: '2.2.0', license: 'license' }],
  ['nanoid', { version: '6.0.2', license: 'LICENSE' }],
  ['valibot', { version: '1.6.0', license: 'LICENSE.md' }]
]);

function importsOf(source, declaration = false) {
  const ast = ts.createSourceFile('index.ts', source, ts.ScriptTarget.ES2022, true);
  if (ast.checkJsDirective?.enabled === false || ast.referencedFiles.length || ast.typeReferenceDirectives.length ||
      ast.libReferenceDirectives.length || ast.hasNoDefaultLib || ast.amdDependencies.length) {
    throw new Error('Keep strict type checking enabled and remove reference directives');
  }
  const imports = new Set();
  function visit(node) {
    if (ts.isImportDeclaration(node)) {
      const name = node.moduleSpecifier.text;
      if (declaration) throw new Error('Keep public declaration types independent of the reviewed libraries');
      if (!reviewed.has(name)) throw new Error('Expected a reviewed package root: ky, nanoid or valibot');
      imports.add(name);
    }
    if (ts.isImportEqualsDeclaration(node) || ts.isImportTypeNode(node) || node.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isExportDeclaration(node) && node.moduleSpecifier) ||
        (ts.isCallExpression(node) && (node.expression.text === 'require' || node.expression.expression?.text === 'require'))) {
      throw new Error('Use static imports from reviewed package roots in src/index.ts');
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return [...imports].sort();
}

function licenseNotice(name) {
  // Resolve from this trusted tool even when npm hoists its dependencies.
  let parent = dirname(require.resolve(name));
  for (;;) {
    const manifest = ts.sys.readFile(join(parent, 'package.json'));
    if (manifest && JSON.parse(manifest).name === name) break;
    if (dirname(parent) === parent) throw new Error('Cannot locate reviewed package ' + name);
    parent = dirname(parent);
  }
  const { version, license } = reviewed.get(name);
  if (JSON.parse(readFileSync(join(parent, 'package.json'))).version !== version) {
    throw new Error('Expected reviewed package ' + name + '@' + version);
  }
  const terms = readFileSync(join(parent, license), 'utf8').trimEnd();
  return '/*! ' + name + '@' + version + '\n' + terms + '\n*/';
}

// Both the upstream grade and gallery use this synchronous function on source
// text. No candidate configuration, package lifecycle, or emitted JS runs here.
export function compileCandidate(source) {
  const imports = importsOf(source);
  // Seep's package.json gives the virtual input the same type:module scope
  // as src/index.ts, including when the compiler is installed in the gallery.
  const filename = join(directory, 'index.ts');
  const options = {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
    customConditions: ['browser'], lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'], types: [],
    declaration: true, strict: true, noUncheckedIndexedAccess: true, noEmitOnError: true, newLine: ts.NewLineKind.LineFeed
  };
  const host = ts.createCompilerHost(options);
  const readFile = host.readFile.bind(host);
  host.readFile = path => path === filename ? source : readFile(path);
  const program = ts.createProgram([filename], options, host);
  let javascript, declaration;
  const result = program.emit(undefined, (path, contents) => {
    if (path.endsWith('.js')) javascript = contents;
    if (path.endsWith('.d.ts')) declaration = contents;
  });
  if (result.emitSkipped || javascript === undefined || declaration === undefined) {
    const errors = ts.getPreEmitDiagnostics(program).slice(0, 5).map(error => ts.flattenDiagnosticMessageText(error.messageText, '\n'));
    throw new Error('Candidate TypeScript compilation failed\n' + errors.join('\n'));
  }
  // Type-only exports disappear during emission. Check the actual ESM surface.
  const emitted = ts.createSourceFile('index.js', javascript, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  const hasDefault = emitted.statements.some(node => ts.isExportAssignment(node) ||
    node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DefaultKeyword) ||
    (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause) &&
      node.exportClause.elements.some(element => element.name.text === 'default')));
  if (!hasDefault) throw new Error('Expected a runtime default export in src/index.ts');
  if (imports.length) {
    importsOf(declaration, true);
    const bundle = buildSync({
      stdin: { contents: javascript, sourcefile: 'src/index.js', resolveDir: directory },
      absWorkingDir: directory, platform: 'browser', conditions: ['browser'], format: 'esm', target: 'es2022',
      bundle: true, write: false, minify: true, legalComments: 'eof', tsconfigRaw: {},
      banner: { js: imports.map(licenseNotice).join('\n') }
    });
    javascript = bundle.outputFiles[0].text;
  }
  return { javascript, declaration };
}
