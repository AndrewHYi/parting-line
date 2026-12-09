export default async function (uploader, assert) {
  const identity = { requestId: 'original-request', key: 'assigned/résumé.bin', uploadId: 'storage-id' };
  const parts = [{ partNumber: 2, etag: '"two"' }, { partNumber: 1, etag: '"one"' }];
  const original = window.fetch;
  let key = identity.key;
  let manifest;
  window.fetch = async (input, init) => {
    manifest = await new Request(input, init).json();
    return Response.json({ key });
  };
  try {
    const response = await uploader.completeUpload(location.origin + '/signer', identity, parts);
    assert(response instanceof Response && (await response.json()).key === identity.key, 'the caller must receive the readable receipt');
    assert(manifest.key === identity.key && manifest.uploadId === identity.uploadId && manifest.requestId === identity.requestId,
      'completion must address the original storage session');
    assert(manifest.parts.map(p => p.etag).join(',') === '"one","two"' && parts[0].partNumber === 2,
      'complete must send the receipts in part-number order without mutating the input');
    key = 'substituted-key';
    const accepted = await uploader.completeUpload(location.origin + '/signer', identity, parts).then(() => true, () => false);
    assert(!accepted, 'completion must reject a response for a different key');
  } finally { window.fetch = original; }
}
