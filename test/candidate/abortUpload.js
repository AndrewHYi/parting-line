export default async function (uploader, assert) {
  const target = { requestId: 'start-response-lost', name: 'file.bin' };
  const received = Promise.withResolvers();
  const acknowledgement = Promise.withResolvers();
  const original = window.fetch;
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    received.resolve({ method: request.method, path: new URL(request.url).pathname, body: await request.json() });
    return acknowledgement.promise;
  };
  try {
    let settled = false;
    const abort = uploader.abortUpload(location.origin + '/signer', target).finally(() => { settled = true; });
    const request = await Promise.race([received.promise, abort.then(() => { throw new Error('abort issued no request'); })]);
    assert(request.method === 'POST' && request.path === '/signer/abort', 'cleanup must POST to the abort route');
    assert(Object.keys(request.body).length === 2 && request.body.requestId === target.requestId && request.body.name === target.name,
      'a lost start response must be cleaned up using its original request ID and file name');
    await new Promise(resolve => setTimeout(resolve, 0));
    assert(!settled, 'cleanup cannot resolve while the signer is still processing the request');
    acknowledgement.resolve(new Response(null, { status: 204 }));
    await abort;
  } finally { window.fetch = original; }
}
