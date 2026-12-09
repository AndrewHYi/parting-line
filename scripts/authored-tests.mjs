import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { methods, registered, testPath } from './checkpoints.mjs';

// The Node host only reads source as text. Each test receives a new page,
// browser context, uploader and assertion counter, with no live network routes.
export async function runAuthored(browser, method, implementation, authored) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const origin = 'https://seep.test';
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url === origin + '/') return route.fulfill({ contentType: 'text/html',
        headers: { 'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src 'none'; form-action 'none'" },
        body: '<!doctype html><title>Seep candidate checkpoint</title>' });
      const script = url === origin + '/implementation.js' ? implementation : url === origin + '/authored.js' ? authored : undefined;
      return script === undefined ? route.abort() : route.fulfill({ contentType: 'text/javascript', body: script });
    });
    const page = await context.newPage();
    await page.goto(origin);
    let timeout;
    try {
      const counts = await Promise.race([page.evaluate(async method => {
        const { default: Uploader } = await import('/implementation.js');
        const { default: check } = await import('/authored.js');
        const uploader = new Uploader();
        const actual = uploader[method];
        let calls = 0, assertions = 0, failed = false;
        uploader[method] = function (...args) { calls++; return actual.apply(this, args); };
        await check(uploader, (condition, message) => {
          assertions++;
          if (!condition) {
            failed = true;
            throw new Error(message || 'Candidate assertion failed');
          }
        });
        return { calls, assertions, failed };
      }, method), new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Candidate test timed out')), 15_000); })]);
      assert.ok(counts.calls, 'The test must exercise ' + method + ' on its supplied uploader');
      assert.ok(counts.assertions && !counts.failed, 'The test must make a passing assertion');
    } finally { clearTimeout(timeout); }
  } finally { await context.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const selected = registered();
  if (!selected.length || (process.argv[2] !== '--present' && selected.length !== methods.length)) {
    throw new Error('The complete grade requires one test/candidate/<method>.js for each of the nine methods');
  }
  const module = await readFile('dist/index.js', 'utf8');
  const browser = await chromium.launch();
  try {
    for (const method of selected) {
      try { await runAuthored(browser, method, module, await readFile(testPath(method), 'utf8')); }
      catch (cause) { throw new Error(testPath(method) + ' failed', { cause }); }
      console.log('PASS ' + testPath(method));
    }
  } finally { await browser.close(); }
}
