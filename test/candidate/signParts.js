export default async function (uploader, assert) {
  const identity = { requestId: 'sign-request-00001', key: 'k', uploadId: 'u' };
  const signal = new AbortController().signal;
  const descriptor = n => ({ partNumber: n, url: 'https://storage.invalid/' + n, checksumSHA256: 'checksum-' + n });
  const originalFetch = globalThis.fetch;
  let numbers = [3, 1];
  globalThis.fetch = async () => Response.json({ urls: numbers.map(descriptor) });
  try {
    const signed = await uploader.signParts('/control', identity, [1, 3], signal);
    assert(signed.some(part => part.partNumber === 3 && part.checksumSHA256 === 'checksum-3'), 'Match descriptors by their signed part numbers');
    for (const unexpected of [[1, 1], [1, 2]]) {
      numbers = unexpected;
      let rejected = false;
      try { await uploader.signParts('/control', identity, [1, 3], signal); }
      catch { rejected = true; }
      assert(rejected, 'Reject a response that duplicates or substitutes a requested part');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
}
