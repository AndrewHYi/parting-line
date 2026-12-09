export default async function (uploader, assert) {
  const identity = { requestId: 'ordered-request-01', key: 'a +/b', uploadId: 'u' };
  const receipt = n => Object.freeze({ partNumber: n, etag: '"e' + n + '"' });
  const input = Object.freeze([receipt(3), receipt(1), receipt(2)]);
  const originalFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, options) => {
    sent = JSON.parse(options.body);
    return Response.json({ key: identity.key }, { headers: { 'X-Receipt': 'receipt-7' } });
  };
  try {
    const result = await uploader.completeUpload('/control', identity, input);
    assert(input[0].partNumber === 3, 'Preserve the caller’s frozen receipt list');
    assert(sent.parts.map(part => part.partNumber).join(',') === '1,2,3', 'Order a separate manifest for the signer');
    assert(result.headers.get('X-Receipt') === 'receipt-7' && !result.bodyUsed, 'Return the signer’s original readable response with its headers');
    assert((await result.json()).key === identity.key, 'Keep the exact key in the readable response');
  } finally {
    globalThis.fetch = originalFetch;
  }
}
