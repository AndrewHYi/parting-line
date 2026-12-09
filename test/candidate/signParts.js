export default async function (uploader, assert) {
  const endpoint = location.origin + '/tenant/signer';
  const identity = { requestId: 'stable-sign-request', key: 'assigned/key', uploadId: 'up-4' };
  const signal = new AbortController().signal;
  const descriptor = n => ({ partNumber: n, url: location.origin + '/parts/' + n + '?signature=a%2Fb', checksumSHA256: 'digest-' + n });
  const original = window.fetch;
  const sent = [];
  let urls = [descriptor(2), descriptor(1)];
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    sent.push(await request.json());
    return Response.json({ urls });
  };
  try {
    const signed = await uploader.signParts(endpoint, identity, [1, 2], signal);
    assert(sent[0].requestId === identity.requestId && sent[0].key === identity.key && sent[0].uploadId === identity.uploadId &&
      sent[0].partNumbers.join(',') === '1,2', 'sign must identify the upload and its requested part numbers');
    assert(signed.length === 2 && urls.every(expected => signed.some(actual =>
      actual.partNumber === expected.partNumber && actual.url === expected.url && actual.checksumSHA256 === expected.checksumSHA256)),
    'each descriptor must keep its own signed URL and checksum');

    urls = [descriptor(1), descriptor(1)];
    const accepted = await uploader.signParts(endpoint, identity, [1, 2], signal).then(() => true, () => false);
    assert(!accepted, 'duplicate descriptors cannot stand in for a missing part');
  } finally { window.fetch = original; }
}
