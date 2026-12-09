import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

export const partSize = 6 * 1024 * 1024;
const builtModule = new URL('../dist/index.js', import.meta.url);

async function listen(handle) {
  const server = createServer(handle);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close: () => {
      const closed = new Promise(resolve => server.close(resolve));
      server.closeAllConnections();
      return closed;
    },
  };
}

export async function openPage(t, modulePath = builtModule, api) {
  const app = await listen(async (req, res) => {
    try {
      if (req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'session=fixture; HttpOnly; Path=/; SameSite=Strict' });
        return res.end('<!doctype html><title>Parting Line fixture</title>');
      }
      if (req.url === '/worker.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript' });
        return res.end(await readFile(new URL('./consumer-worker.mjs', import.meta.url)));
      }
      if (req.url === '/candidate.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript' });
        return res.end(await readFile(modulePath));
      }
      if (api) return await api(req, res);
      res.writeHead(404).end();
    } catch (error) {
      res.destroy(error);
    }
  });
  t.after(app.close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(app.origin);
  await page.evaluate(async () => {
    const { default: Uploader } = await import('/candidate.js');
    window.uploader = new Uploader();
  });
  return page;
}

function json(res, body, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBytes(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('base64');
}

// Hold a real response open so tests control the precise cancellation/cleanup boundary.
function gate() {
  const seen = Promise.withResolvers();
  const release = Promise.withResolvers();
  return {
    reached: () => Promise.race([seen.promise, new Promise((_, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timed out waiting for the expected request')), 8000);
      seen.promise.then(() => clearTimeout(timeout));
      timeout.unref();
    })]),
    hold: () => { seen.resolve(); return release.promise; },
    release: release.resolve,
  };
}

export async function setupFixture(t, { size = 13, hold, denyPart, completeKey, loseStart = false, denyAbort = false } = {}) {
  const count = Math.ceil(size / partSize);
  const key = 'assigned/' + randomUUID() + '/résumé +.bin';
  const uploadId = randomUUID();
  const name = 'client name.bin';
  const events = [];
  const faults = [];
  const gateFor = Object.fromEntries(['start', 'put', 'abort', 'complete'].map(action => [action, gate()]));
  t.after(() => Object.values(gateFor).forEach(g => g.release()));
  const parts = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    const bytes = Buffer.alloc(Math.min(partSize, size - i * partSize), n);
    return {
      size: bytes.length,
      hash: digest(bytes),
      path: '/object?partNumber=' + n + '&signature=' + randomUUID() + '%2B%2F%3D',
      etag: '"opaque-' + randomUUID() + '"',
    };
  });
  let requestId;
  let appOrigin;
  const identity = () => ({ requestId, key, uploadId });
  const storage = await listen(async (req, res) => {
    try {
      assert.equal(req.headers.origin, appOrigin);
      res.setHeader('Access-Control-Allow-Origin', appOrigin);
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'PUT', 'Access-Control-Allow-Headers': 'x-amz-checksum-sha256, content-type' });
        return res.end();
      }
      assert.equal(req.method, 'PUT');
      assert.equal(req.headers.cookie, undefined, 'application cookie reached storage');
      const slot = parts.findIndex(part => part.path === req.url);
      assert.ok(slot >= 0, 'PUT must preserve the entire signed URL');
      const part = parts[slot];
      const bytes = await readBytes(req);
      assert.equal(bytes.length, part.size);
      assert.equal(digest(bytes), part.hash, 'part bytes differ from the supplied file slice');
      assert.equal(req.headers['x-amz-checksum-sha256'], part.hash);
      events.push('put ' + (slot + 1));
      if (hold === 'put' && slot === 1) {
        res.on('close', () => { if (!res.writableEnded) events.push('put disconnected'); });
        await gateFor.put.hold();
      }
      if (slot + 1 === denyPart) return json(res, { error: 'AccessDenied' }, 403);
      res.writeHead(200, { ETag: part.etag, 'Access-Control-Expose-Headers': 'ETag' });
      res.end();
    } catch (error) {
      faults.push(error);
      json(res, { error: error.message }, 400);
    }
  });
  t.after(storage.close);
  const page = await openPage(t, builtModule, async (req, res) => {
    try {
      if (req.url === '/favicon.ico') return res.writeHead(404).end();
      assert.match(req.url, /^\/[ab]\/signer\/(start|sign|complete|abort)$/);
      const [, task, , action] = req.url.split('/');
      assert.equal(req.method, 'POST');
      assert.equal(req.headers.cookie, 'session=fixture');
      assert.match(req.headers['content-type'] ?? '', /^application\/json\b/i);
      const body = JSON.parse(await readBytes(req));
      if (action === 'start') {
        assert.equal(task, 'a');
        if (requestId !== undefined) assert.equal(body.requestId, requestId, 'start retry changed request ID');
        requestId = body.requestId;
        assert.match(requestId, /^[A-Za-z0-9_-]{16,128}$/);
        assert.deepEqual(body, { requestId, name, size, partSize });
        events.push('start');
        if (loseStart) return res.destroy();
        if (hold === 'start') await gateFor.start.hold();
        return json(res, { key, uploadId });
      }
      if (action === 'sign') {
        const numbers = body.partNumbers;
        assert.ok(Array.isArray(numbers) && numbers.length >= 1 && numbers.length <= 5);
        assert.equal(new Set(numbers).size, numbers.length);
        assert.ok(numbers.every(n => Number.isInteger(n) && n >= 1 && n <= count));
        assert.deepEqual(body, { ...identity(), partNumbers: numbers });
        if (task === 'a' && numbers.includes(6)) {
          events.push('redirect');
          return res.writeHead(307, { Location: '/b/signer/sign' }).end();
        }
        events.push('sign ' + task + ' ' + numbers.join(','));
        return json(res, { urls: numbers.map(n => ({
          partNumber: n, url: storage.origin + parts[n - 1].path, checksumSHA256: parts[n - 1].hash,
        })) });
      }
      assert.equal(task, 'a');
      events.push(action);
      if (action === 'abort') {
        assert.deepEqual(body, hold === 'start' || loseStart ? { requestId, name } : identity());
        if (hold) await gateFor.abort.hold();
        return json(res, {}, denyAbort ? 503 : 200);
      }
      const manifest = parts.map(({ etag }, i) => ({ partNumber: i + 1, etag }));
      assert.deepEqual(body, { ...identity(), parts: manifest });
      if (hold === 'complete') await gateFor.complete.hold();
      return json(res, { key: completeKey ?? key });
    } catch (error) {
      faults.push(error);
      json(res, { error: error.message }, 400);
    }
  });
  appOrigin = new URL(page.url()).origin;
  t.after(() => { assert.deepEqual(faults.map(error => error.message), []); });
  const begin = () => page.evaluate(async ({ size, partSize, name }) => {
    await window.uploader.setup({ endpoint: '/a/signer/' });
    const bytes = new Uint8Array(size);
    for (let offset = 0; offset < size; offset += partSize) {
      bytes.fill(1 + offset / partSize, offset, Math.min(offset + partSize, size));
    }
    const file = new File([bytes], name);
    const seen = window.seen = { progress: [], errors: [], completions: [], addSettled: false, cancelsSettled: 0 };
    window.options = {
      name, file,
      progress: value => seen.progress.push(value),
      error: message => seen.errors.push(message),
      complete: (response, key) => {
        seen.completions.push({ status: response.status, key });
        window.receipt = response.json().catch(error => ({ error: error.message }));
      },
    };
    window.addOutcome = window.uploader.add(window.options).then(
      key => ({ ok: true, key }),
      error => ({ ok: false, name: error.name, message: error.message }),
    ).finally(() => { seen.addSettled = true; });
  }, { size, partSize, name });
  return { page, events, gateFor, begin, key };
}
