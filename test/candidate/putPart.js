export default async function (uploader, assert) {
  const signed = { partNumber: 2, url: location.origin + '/store?signature=secret%2Btest', checksumSHA256: 'opaque-checksum' };
  const part = { partNumber: 2, body: new Blob([new Uint8Array([0, 3, 255])]) };
  const original = window.fetch;
  const attempts = [];
  let deny = false;
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    attempts.push({
      method: request.method, url: request.url, credentials: request.credentials,
      checksum: request.headers.get('x-amz-checksum-sha256'), bytes: new Uint8Array(await request.arrayBuffer()).join(',')
    });
    if (deny) return new Response(null, { status: 403 });
    if (attempts.length === 1) return new Response(null, { status: 503 });
    return new Response(null, { headers: { ETag: '"part-2-opaque"' } });
  };
  try {
    const receipt = await uploader.putPart(part, signed, new AbortController().signal);
    assert(receipt.partNumber === 2 && receipt.etag === '"part-2-opaque"', 'the retried part must keep its quoted receipt');
    assert(attempts.length === 2 && attempts.every(request => request.method === 'PUT' && request.url === signed.url &&
      request.credentials === 'omit' && request.checksum === signed.checksumSHA256 && request.bytes === '0,3,255'),
    'a replay must carry the same bytes and checksum to the same signed URL without cookies');

    deny = true;
    const message = await uploader.putPart(part, signed, new AbortController().signal).then(() => '', error => error.message);
    assert(attempts.length === 3 && message.includes('403') && !message.includes('signature='),
      'permanent denial must report its HTTP status without exposing or retrying the signed URL');
  } finally { window.fetch = original; }
}
