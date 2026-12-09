export default async function (uploader, assert) {
  const file = new Blob(['abcdef']);
  const batches = [];
  const uploaded = [];
  const progress = [];
  let requestId;
  let manifest;
  let completed;
  uploader.endpoint = location.origin + '/signer';
  uploader.startUpload = async (_endpoint, input) => {
    requestId = input.requestId;
    return { requestId, key: 'key-from-signer', uploadId: 'upload-id' };
  };
  uploader.sliceFile = blob => Array.from({ length: 6 }, (_, i) => ({ partNumber: i + 1, body: blob.slice(i, i + 1) }));
  uploader.signParts = async (_endpoint, _identity, numbers) => {
    batches.push([...numbers]);
    return [...numbers].reverse().map(n => ({ partNumber: n, url: 'https://storage.invalid/' + n, checksumSHA256: 'hash-' + n }));
  };
  uploader.putPart = async (part, signed) => {
    assert(signed.partNumber === part.partNumber, 'match signatures by number even when the signer reorders them');
    uploaded.push(await part.body.text());
    return { partNumber: part.partNumber, etag: '"' + part.partNumber + '"' };
  };
  uploader.completeUpload = async (_endpoint, identity, receipts) => {
    manifest = receipts;
    return Response.json({ key: identity.key });
  };
  const result = await uploader.add({
    file, name: 'letters.bin', progress: fraction => progress.push(fraction),
    complete: (response, key) => { completed = { response, key }; }
  });
  assert(/^[A-Za-z0-9_-]{16,128}$/.test(requestId), 'start must carry a fresh URL-safe request ID');
  assert(batches.map(numbers => numbers.join(',')).join('|') === '1,2,3,4,5|6', 'the sixth part needs a second signing batch');
  assert(uploaded.join('') === 'abcdef' && manifest.map(p => p.partNumber).join(',') === '1,2,3,4,5,6',
    'complete with the receipts for all accepted bytes in order');
  assert(progress[0] === 0 && progress.at(-1) === 1 && progress.length === 7, 'report progress as the parts are accepted');
  assert(result === 'key-from-signer' && completed.key === result && (await completed.response.json()).key === result,
    'the callback and promise must receive the same assigned key');
}
