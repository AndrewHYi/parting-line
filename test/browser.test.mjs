import assert from 'node:assert/strict';
import test from 'node:test';
import { partSize, setupFixture } from './fixture.mjs';

async function cancelTwice(page) {
  await page.evaluate(() => {
    window.cancels = Promise.all([0, 1].map(() => window.uploader.cancel().then(
      () => { window.seen.cancelsSettled++; return 'resolved'; },
      error => { window.seen.cancelsSettled++; return error.message; },
    )));
  });
}

async function expectPending(page) {
  // A browser task boundary lets an already-settled promise run its handlers.
  const state = await page.evaluate(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
    return window.seen;
  });
  assert.equal(state.addSettled, false, 'add settled before the signer acknowledged');
  assert.equal(state.cancelsSettled, 0, 'cancel settled before the signer acknowledged');
}

test('crosses the A/B signer handoff and completes with the exact key and six quoted ETags', async t => {
  const size = 5 * partSize + 31;
  const { page, events, begin, key } = await setupFixture(t, { size });
  await begin();
  assert.deepEqual(await page.evaluate(() => window.addOutcome), { ok: true, key });
  const { progress, errors, completions } = await page.evaluate(() => window.seen);
  assert.deepEqual(errors, []);
  assert.deepEqual(completions, [{ status: 200, key }]);
  assert.deepEqual(await page.evaluate(() => window.receipt), { key });
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.some(value => value > 0 && value < 1), 'expected intermediate progress');
  for (let i = 1; i < progress.length; i++) {
    assert.ok(Number.isFinite(progress[i]) && progress[i] >= progress[i - 1] && progress[i] <= 1);
  }
  assert.equal(events.filter(event => event === 'start').length, 1);
  assert.ok(events.some(event => event.startsWith('sign a ')));
  assert.ok(events.includes('redirect'));
  assert.ok(events.some(event => /^sign b .*\b6\b/.test(event)));
  assert.deepEqual(events.filter(event => /^put \d/.test(event)).sort(), [1, 2, 3, 4, 5, 6].map(n => 'put ' + n));
  assert.equal(events.filter(event => event === 'complete').length, 1);
  assert.equal(events.at(-1), 'complete');
  assert.ok(!events.includes('abort'));
  await page.evaluate(() => window.uploader.cancel());
});

test('permanent storage denial waits for abort acknowledgement and reports one failure', async t => {
  const { page, events, gateFor, begin } = await setupFixture(t, { denyPart: 1, hold: 'abort' });
  await begin();
  await gateFor.abort.reached();
  await expectPending(page);
  gateFor.abort.release();
  const outcome = await page.evaluate(() => window.addOutcome);
  const { errors, completions } = await page.evaluate(() => window.seen);
  assert.equal(outcome.ok, false);
  assert.ok(outcome.message);
  assert.deepEqual(errors, [outcome.message]);
  assert.deepEqual(completions, []);
  assert.ok(events.includes('put 1'));
  assert.equal(events.filter(event => event === 'abort').length, 1);
  assert.ok(!events.includes('complete'));
});

for (const phase of ['put', 'start']) {
  test('cancel during ' + phase + ' stops transfer and shares one acknowledged abort', async t => {
    const { page, events, gateFor, begin } = await setupFixture(t, { size: partSize + 19, hold: phase });
    await begin();
    await gateFor[phase].reached();
    const concurrent = await page.evaluate(() => window.uploader.add(window.options).then(() => true, () => false));
    assert.equal(concurrent, false, 'a second active upload was accepted');
    await cancelTwice(page);
    await gateFor.abort.reached();
    await expectPending(page);
    gateFor.abort.release();
    assert.deepEqual(await page.evaluate(() => window.cancels), ['resolved', 'resolved']);
    const outcome = await page.evaluate(() => window.addOutcome);
    const { errors, completions } = await page.evaluate(() => window.seen);
    assert.equal(outcome.ok, false);
    assert.equal(outcome.name, 'AbortError');
    assert.deepEqual(errors, [outcome.message]);
    assert.deepEqual(completions, []);
    if (phase === 'put') {
      await t.waitFor(() => events.includes('put disconnected'), { timeout: 3000 });
      assert.ok(events.includes('put 1'));
    }
    assert.equal(events.filter(event => event === 'abort').length, 1);
    assert.equal(events.filter(event => event === 'start').length, 1);
    assert.ok(!events.includes('complete'));
  });
}

test('a dispatched completion settles before a late cancel returns', async t => {
  const { page, key, events, gateFor, begin } = await setupFixture(t, { hold: 'complete' });
  await begin();
  await gateFor.complete.reached();
  await cancelTwice(page);
  await expectPending(page);
  gateFor.complete.release();
  assert.deepEqual(await page.evaluate(() => window.addOutcome), { ok: true, key });
  assert.deepEqual(await page.evaluate(() => window.cancels), ['resolved', 'resolved']);
  assert.ok(!events.includes('abort'));
});

test('rejects a completion response that substitutes a different key', async t => {
  const { page, events, begin } = await setupFixture(t, { completeKey: 'different/assigned-key' });
  await begin();
  const outcome = await page.evaluate(() => window.addOutcome);
  const { completions, errors } = await page.evaluate(() => window.seen);
  assert.equal(outcome.ok, false);
  assert.deepEqual(completions, []);
  assert.deepEqual(errors, [outcome.message]);
  assert.deepEqual(events.slice(-2), ['complete', 'abort']);
});

test('losing the start response still aborts by original name and request ID', async t => {
  const { page, begin, events } = await setupFixture(t, { loseStart: true });
  await begin();
  assert.equal((await page.evaluate(() => window.addOutcome)).ok, false);
  assert.equal(events.at(-1), 'abort');
  assert.ok(events.length >= 2 && events.slice(0, -1).every(event => event === 'start'));
});

test('cleanup refusal rejects both the upload and cancellation', async t => {
  const { page, gateFor, begin } = await setupFixture(t, { hold: 'start', denyAbort: true });
  await begin();
  await gateFor.start.reached();
  await cancelTwice(page);
  await gateFor.abort.reached();
  await expectPending(page);
  gateFor.abort.release();
  const cancelled = await page.evaluate(() => window.cancels);
  const outcome = await page.evaluate(() => window.addOutcome);
  assert.equal(outcome.ok, false);
  assert.notEqual(outcome.name, 'AbortError');
  assert.ok(outcome.message);
  assert.deepEqual(cancelled, [outcome.message, outcome.message]);
});

test('the default export uploads inside a dedicated browser worker', async t => {
  const { page, key } = await setupFixture(t);
  const result = await page.evaluate(async () => {
    const worker = new Worker('/worker.js', { type: 'module' });
    try {
      return await new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.key);
        worker.onerror = event => reject(new Error(event.message));
        worker.postMessage('upload');
      });
    } finally {
      worker.terminate();
    }
  });
  assert.equal(result, key);
});

test('requires setup and valid inputs and permits cancellation while idle', async t => {
  const { page, events } = await setupFixture(t);
  const outcomes = await page.evaluate(async () => {
    const uploader = window.uploader;
    const file = new Blob(['sample']);
    async function rejected(options) {
      try { await uploader.add(options); return false; }
      catch { return true; }
    }
    const beforeSetup = await rejected({ name: 'sample', file });
    await uploader.setup({ endpoint: '/a/signer' });
    await uploader.cancel();
    return [beforeSetup, await rejected({ name: '', file }), await rejected({ name: 'empty', file: new Blob() })];
  });
  assert.deepEqual(outcomes, [true, true, true]);
  assert.deepEqual(events, []);
});
