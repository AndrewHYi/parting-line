export default async function (uploader, assert) {
  const endpoint = location.origin + '/tenant/signer';
  const input = { requestId: 'stable-start-request', name: 'file.bin', size: 11 };
  const signal = new AbortController().signal;
  const assigned = { key: 'photos/résumé +.bin', uploadId: 'storage-assigned-id' };
  const original = window.fetch;
  const requests = [];
  let reply = assigned;
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push({ url: request.url, method: request.method, body: await request.json() });
    return Response.json(reply);
  };
  try {
    const identity = await uploader.startUpload(endpoint, input, signal);
    assert(identity.requestId === input.requestId && identity.key === assigned.key && identity.uploadId === assigned.uploadId,
      'start must combine the original request ID with the assigned storage identity');
    assert(requests.length === 1 && requests[0].url === endpoint + '/start' && requests[0].method === 'POST',
      'start must issue one POST to this signer');
    const body = requests[0].body;
    assert(body.requestId === input.requestId && body.name === input.name && body.size === input.size &&
      body.partSize === 6 * 1024 * 1024, 'the signer needs the file metadata and negotiated part size');
    reply = { key: assigned.key };
    const accepted = await uploader.startUpload(endpoint, input, signal).then(() => true, () => false);
    assert(!accepted, 'a response missing the storage upload ID must reject');
  } finally { window.fetch = original; }
}
