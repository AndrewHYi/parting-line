import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { methods, testPath } from './checkpoints.mjs';

const source = 'src/index.ts';
const conventional = /^[a-z][a-z0-9-]*(?:\([^()\n]+\))?!?: \S/;

function checkpointMethods(text) {
  const ast = ts.createSourceFile(source, text, ts.ScriptTarget.ES2022, true);
  const type = ast.statements.find(node => ts.isClassDeclaration(node) &&
    methods.every(name => node.members.some(member => member.name?.getText(ast) === name)));
  assert.ok(type, 'Keep all nine checkpoint methods on the uploader class');
  return Object.fromEntries(methods.map(name => {
    const member = type.members.find(member => member.name?.getText(ast) === name);
    assert.ok(member.body, 'Missing method body for ' + name);
    return [name, { body: member.body.getText(ast), declaration: member.getText(ast) }];
  }));
}

export function checkTransition(previous, next, method, completed) {
  const before = checkpointMethods(previous), after = checkpointMethods(next);
  for (const name of methods) {
    if (name === method) assert.notEqual(after[name].body, before[name].body, 'Implement ' + name + ' alongside its new test');
    else assert.equal(after[name].declaration, before[name].declaration, 'An atomic checkpoint may only change the method ' + method);
    if (completed.has(name) || name === method) continue;
    // The focused official test also verifies the exception actually occurs.
    const escaped = 'TODO: implement Seep.' + name;
    const ast = ts.createSourceFile('method.ts', 'function pending() ' + after[name].body, ts.ScriptTarget.ES2022, true);
    const statements = ast.statements[0].body.statements;
    const exp = statements[0]?.expression;
    assert.ok(statements.length === 1 && ts.isThrowStatement(statements[0]) && exp && ts.isNewExpression(exp) &&
      ts.isIdentifier(exp.expression) && exp.expression.text === 'Error' && exp.arguments?.length === 1 &&
      ts.isStringLiteral(exp.arguments[0]) && exp.arguments[0].text === escaped, 'Unfinished method must retain its starter TODO: ' + name);
  }
}

export function checkCommits(repository, baseRef, tip) {
  const git = (...args) => execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8' });
  const base = git('rev-parse', '--verify', baseRef + '^{commit}').trim();
  const staged = tip === '--staged';
  const commits = staged ? [null] : git('rev-list', '--reverse', base + '..' + tip).trim().split('\n');
  if (!staged) assert.equal(commits.length, methods.length, 'Submit nine conventional solution commits');
  const tracked = git('ls-tree', '-r', '--name-only', base, '--', 'test/candidate').trim().split('\n');
  const completed = new Set(methods.filter(name => tracked.includes(testPath(name))));
  if (!staged) assert.equal(completed.size, 0, 'Start from the clean assignment');
  let parent = base;
  let previous = git('show', parent + ':' + source);
  for (const commit of commits) {
    if (commit) {
      assert.equal(git('show', '-s', '--format=%P', commit).trim(), parent, 'Keep solution history linear');
      assert.match(git('show', '-s', '--format=%s', commit), conventional, 'Use a conventional commit subject');
    }
    const refs = commit ? [parent, commit] : ['--cached', parent];
    const changes = git('diff', '--no-renames', '--name-status', '-z', ...refs, '--').split('\0');
    const test = methods.find(name => !completed.has(name) && changes.includes(testPath(name)));
    assert.ok(test, 'Add one new test/candidate/<method>.js per checkpoint');
    const pairs = new Map();
    for (let i = 0; i < changes.length - 1; i += 2) pairs.set(changes[i + 1], changes[i]);
    assert.deepEqual(pairs, new Map([[source, 'M'], [testPath(test), 'A']]), 'Change only src/index.ts and the new checkpoint test');
    for (const path of pairs.keys()) {
      const entry = commit ? git('ls-tree', commit, '--', path) : git('ls-files', '--stage', '--', path);
      assert.match(entry, /^100644 /, 'Expected regular source file: ' + path);
    }
    const next = git('show', (commit ?? '') + ':' + source);
    checkTransition(previous, next, test, completed);
    completed.add(test);
    previous = next;
    parent = commit;
  }
  return completed.size;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [repository, base, tip] = process.argv.slice(2);
  console.log('Verified atomic checkpoints: ' + checkCommits(repository, base, tip));
}
