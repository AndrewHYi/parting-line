export default async function (uploader, assert) {
  const body = new Blob(['part three']);
  const part = { body, partNumber: 3 };
  const signed = { partNumber: 3, url: 'https://storage.invalid/3?s=A%2BB', checksumSHA256: 'signed-value' };
  const signal = new AbortController().signal;
  const originalFetch = globalThis.fetch;
  let count = 0;
  let options;
  globalThis.fetch = async (_url, init) => {
    count++;
    options = init;
    return new Response(null, { headers: { ETag: '"opaque+3"' } });
  };
  try {
    const receipt = await uploader.putPart(part, signed, signal);
    assert(receipt.partNumber === 3 && receipt.etag === '"opaque+3"', 'Preserve the opaque quoted receipt for the supplied part');
    assert(options.credentials === 'omit' && options.signal === signal && options.body === body, 'Isolate storage credentials and forward the original signal and body');
    let rejected = false;
    try { await uploader.putPart(part, { ...signed, partNumber: 4 }, signal); }
    catch { rejected = true; }
    assert(rejected && count === 1, 'Never send bytes to another part’s URL');
  } finally {
    globalThis.fetch = originalFetch;
  }
}
