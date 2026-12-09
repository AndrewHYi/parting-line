import assert from 'node:assert/strict';
import test from 'node:test';
import { openPage } from './fixture.mjs';

test('untouched starter reports each named TODO in Chromium', async t => {
  const page = await openPage(t);
  for (const method of ['setup', 'add', 'cancel']) {
    const failure = await page.evaluate(async method => {
      const instance = window.uploader;
      try {
        if (method === 'setup') await instance.setup({ endpoint: '/a/signer' });
        if (method === 'add') await instance.add({ name: 'test.bin', file: new Blob(['test']) });
        if (method === 'cancel') await instance.cancel();
        return null;
      } catch (error) {
        return { name: error.name, message: error.message };
      }
    }, method);
    assert.deepEqual(failure, { name: 'Error', message: 'TODO: implement PartingLine.' + method });
  }
});
