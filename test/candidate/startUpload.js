export default async function (uploader, assert) {
  const input = { requestId: 'caller-request-0001', name: 'x.bin', size: 21 };
  const controller = new AbortController();
  const originalFetch = globalThis.fetch;
  let reply = { requestId: 'ignored-server-id', key: 'upload/key', uploadId: 'multipart-id' };
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url, init };
    return Response.json(reply);
  };
  try {
    const identity = await uploader.startUpload('/control///', input, controller.signal);
    assert(identity.requestId === input.requestId, 'Keep the caller’s request ID even if the response supplies one');
    assert(request.url === '/control/start' && request.init.signal === controller.signal, 'Send start on its requested endpoint and signal');
    assert(request.init.credentials === 'same-origin', 'Use the caller session for signer requests');
    reply = { key: 'upload/key' };
    let rejected = false;
    try { await uploader.startUpload('/control', input, controller.signal); }
    catch { rejected = true; }
    assert(rejected, 'Reject a successful response without an upload ID');
  } finally {
    globalThis.fetch = originalFetch;
  }
}
