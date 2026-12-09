import assert from 'node:assert/strict';
import { run } from 'node:test';
import { fileURLToPath } from 'node:url';

const suite = fileURLToPath(new URL('../test/browser.test.mjs', import.meta.url));
const expected = /^page\.evaluate: Error: TODO: implement PartingLine\.setup$/;
let confirmed = 0;
for await (const { type, data } of run({ files: [suite], timeout: 30000 })) {
  if (type === 'test:fail') {
    const error = data.details.error;
    assert.equal(error.failureType, 'testCodeFailure', data.name);
    assert.match(error.message.split('\n')[0], expected, data.name + ' failed for an unexpected reason');
    confirmed++;
  }
  if (type === 'test:summary' && data.file === undefined) {
    assert.equal(confirmed, 10, 'expected every starter contract case to reach setup');
    assert.equal(data.counts.tests, confirmed, 'an acceptance test passed or was skipped');
  }
}
console.log('Confirmed all ' + confirmed + ' acceptance cases reached the starter setup TODO.');
