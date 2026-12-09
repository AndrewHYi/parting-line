import assert from 'node:assert/strict';
import test from 'node:test';
import { openPage, partSize } from './fixture.mjs';

const endpoint = '/checkpoint/signer';
const input = { requestId: 'checkpoint-request-001', name: 'short sample.bin', size: 4 };
const identity = { requestId: input.requestId, key: 'assigned/résumé +.bin', uploadId: 'checkpoint-upload' };
const etag = '"opaque-part-1"';

// Each checkpoint gets a new browser instance and deterministic HTTP replies.
// Playwright intercepts real Fetch requests and never imports the submission in Node.
async function checkpoint(t) {
  const page = await openPage(t);
  const storage = new URL('/checkpoint/part?signature=opaque%2B%2F%3D', page.url()).href;
  const signed = { partNumber: 1, url: storage, checksumSHA256: 'A'.repeat(43) + '=' };
  const second = { ...signed, partNumber: 2, url: storage + '&part=2' };
  const responses = new Map([
    [endpoint + '/start', { json: { key: identity.key, uploadId: identity.uploadId } }],
    [endpoint + '/sign', { json: { urls: [signed, second] } }],
    [endpoint + '/complete', { json: { key: identity.key } }],
    [endpoint + '/abort', { json: {} }],
    [storage, { headers: { ETag: etag }, body: '' }]
  ]);
  const calls = [];
  await page.route(url => url.pathname.startsWith('/checkpoint/'), async route => {
    const request = route.request();
    const url = new URL(request.url());
    calls.push(request);
    await route.fulfill(responses.get(url.href) ?? responses.get(url.pathname) ?? { status: 404 });
  });
  await page.evaluate(data => { window.step = data; }, { endpoint, input, identity, signed, second, etag });
  return { page, signed, second, responses, calls };
}

function expectPost(request, action, payload) {
  assert.equal(request.method(), 'POST');
  assert.equal(new URL(request.url()).pathname, endpoint + '/' + action);
  assert.match(request.headers()['content-type'] ?? '', /^application\/json\b/i);
  assert.deepEqual(request.postDataJSON(), payload);
}

test('setup', async t => {
  const page = await openPage(t);
  const endpoint = await page.evaluate(async () => {
    await window.uploader.setup({ endpoint: '/nested/upload/' });
    return window.uploader.endpoint;
  });
  assert.equal(endpoint, '/nested/upload');
});

test('sliceFile', async t => {
  const page = await openPage(t);
  const parts = await page.evaluate(async size => {
    const file = new Blob([new Uint8Array(size).fill(37), new Uint8Array([0, 128, 255])]);
    const parts = window.uploader.sliceFile(file);
    return Promise.all(parts.map(async ({ partNumber, body }) => {
      const bytes = new Uint8Array(await body.arrayBuffer());
      return { partNumber, size: body.size, bytesMatch: partNumber === 1
        ? bytes.every(value => value === 37) : Array.from(bytes).join(',') === '0,128,255' };
    }));
  }, partSize);
  assert.deepEqual(parts, [
    { partNumber: 1, size: partSize, bytesMatch: true }, { partNumber: 2, size: 3, bytesMatch: true }
  ]);
});

test('startUpload', async t => {
  const { page, calls, responses } = await checkpoint(t);
  const start = () => page.evaluate(() => window.uploader.startUpload(step.endpoint, step.input, new AbortController().signal));
  assert.deepEqual(await start(), identity);
  expectPost(calls[0], 'start', { ...input, partSize });
  responses.set(endpoint + '/start', { status: 403, json: { error: 'Start denied' } });
  await assert.rejects(start);
});

test('signParts', async t => {
  const { page, signed, second, calls, responses } = await checkpoint(t);
  const sign = () => page.evaluate(() =>
    window.uploader.signParts(step.endpoint, step.identity, [1, 2], new AbortController().signal));
  const descriptors = await sign();
  assert.deepEqual(descriptors.sort((a, b) => a.partNumber - b.partNumber), [signed, second]);
  expectPost(calls[0], 'sign', { ...identity, partNumbers: [1, 2] });
  responses.set(endpoint + '/sign', { status: 403, json: { error: 'Signing denied' } });
  await assert.rejects(sign);
});

test('putPart', async t => {
  const { page, calls, responses, signed } = await checkpoint(t);
  const put = () => page.evaluate(() => {
    const body = new Blob([new Uint8Array([12, 0, 37, 251])]);
    return window.uploader.putPart({ partNumber: 1, body }, step.signed, new AbortController().signal);
  });
  assert.deepEqual(await put(), { partNumber: 1, etag });
  assert.equal(calls[0].method(), 'PUT');
  assert.equal(calls[0].url(), signed.url);
  assert.deepEqual(calls[0].postDataBuffer(), Buffer.from([12, 0, 37, 251]));
  assert.equal(calls[0].headers()['x-amz-checksum-sha256'], signed.checksumSHA256);
  responses.set(signed.url, { status: 403, headers: { ETag: etag } });
  await assert.rejects(put);
  responses.set(signed.url, { status: 200, body: '' });
  await assert.rejects(put);
});

test('completeUpload', async t => {
  const { page, calls, responses } = await checkpoint(t);
  const receipts = [{ partNumber: 2, etag: '"opaque-part-2"' }, { partNumber: 1, etag }];
  const complete = () => page.evaluate(async receipts => {
    const response = await window.uploader.completeUpload(step.endpoint, step.identity, receipts);
    return { isResponse: response instanceof Response, status: response.status, body: await response.json() };
  }, receipts);
  assert.deepEqual(await complete(), { isResponse: true, status: 200, body: { key: identity.key } });
  expectPost(calls[0], 'complete', { ...identity, parts: [receipts[1], receipts[0]] });
  responses.set(endpoint + '/complete', { json: { key: 'another-object' } });
  await assert.rejects(complete);
});

test('abortUpload', async t => {
  const { page, calls, responses } = await checkpoint(t);
  const abort = target => page.evaluate(target => window.uploader.abortUpload(step.endpoint, target), target);
  await abort(identity);
  expectPost(calls[0], 'abort', identity);
  const lostStart = { requestId: input.requestId, name: input.name };
  await abort(lostStart);
  expectPost(calls[1], 'abort', lostStart);
  responses.set(endpoint + '/abort', { status: 403, json: { error: 'Cleanup denied' } });
  await assert.rejects(() => abort(identity));
});

test('add', async t => {
  const { page, signed, responses } = await checkpoint(t);
  responses.set(endpoint + '/sign', { json: { urls: [signed] } });
  const result = await page.evaluate(async () => {
    const uploader = window.uploader;
    uploader.endpoint = step.endpoint;
    // Only add is under test. Supply primitive results a signer and storage
    // would return, while the real transfer loop remains available.
    Object.assign(uploader, {
      sliceFile: file => [{ partNumber: 1, body: file }],
      startUpload: async (_endpoint, input) => ({ ...step.identity, requestId: input.requestId }),
      signParts: async () => [step.signed],
      putPart: async () => ({ partNumber: 1, etag: step.etag }),
      completeUpload: async () => Response.json({ key: step.identity.key }),
      abortUpload: async () => {}
    });
    const progress = [];
    const completions = [];
    const errors = [];
    const key = await uploader.add({
      name: step.input.name, file: new Blob(['abcd']),
      progress: fraction => progress.push(fraction),
      complete: (response, key) => completions.push({ key, status: response.status }),
      error: message => errors.push(message)
    });
    return { key, first: progress[0], last: progress.at(-1), completions, errors };
  });
  assert.deepEqual(result, { key: identity.key, first: 0, last: 1,
    completions: [{ key: identity.key, status: 200 }], errors: [] });
});

test('cancel', async t => {
  const { page, calls } = await checkpoint(t);
  await page.evaluate(() => window.uploader.cancel());
  for (const scenario of ['aborted', 'cleanup failure', 'completion dispatched']) {
    const result = await page.evaluate(async scenario => {
      const uploader = new window.uploader.constructor();
      const controller = new AbortController();
      const transfer = Promise.withResolvers();
      // This is the result add() would settle after backend acknowledgement.
      // Seeding it directly keeps an unfinished add() out of this checkpoint.
      transfer.promise.catch(() => {});
      uploader.active = { controller, result: transfer.promise, completing: scenario === 'completion dispatched' };
      let settled = 0;
      let abortEvents = 0;
      controller.signal.addEventListener('abort', () => abortEvents++);
      const cancellations = [uploader.cancel(), uploader.cancel()].map(result => Promise.resolve(result)
        .then(() => 'resolved', error => error.message)
        .finally(() => settled++));
      await new Promise(resolve => setTimeout(resolve, 0));
      const beforeAcknowledgement = { settled, abortEvents };
      if (scenario === 'completion dispatched') transfer.resolve(step.identity.key);
      else if (scenario === 'cleanup failure') transfer.reject(new Error('Cleanup refused'));
      else transfer.reject(new DOMException('Upload cancelled', 'AbortError'));
      return { beforeAcknowledgement, outcomes: await Promise.all(cancellations) };
    }, scenario);
    assert.deepEqual(result.beforeAcknowledgement, { settled: 0, abortEvents: scenario === 'completion dispatched' ? 0 : 1 }, scenario);
    const expected = scenario === 'cleanup failure' ? 'Cleanup refused' : 'resolved';
    assert.deepEqual(result.outcomes, [expected, expected], scenario);
  }
  assert.equal(calls.length, 0);
});
