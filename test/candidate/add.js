export default async function (uploader, assert) {
  const ids = [];
  const aborted = [];
  const progress = [];
  const errors = [];
  uploader.endpoint = '/control';
  uploader.startUpload = async (_endpoint, input) => {
    ids.push(input.requestId);
    if (ids.length === 1) throw new Error('Lost start receipt');
    return { requestId: input.requestId, key: 'second/key', uploadId: 'second/upload' };
  };
  uploader.abortUpload = async (_endpoint, target) => { aborted.push(target); };
  uploader.transferParts = async () => [{ partNumber: 1, etag: '"e"' }];
  uploader.completeUpload = async () => Response.json({ key: 'second/key' });
  const options = {
    name: 'same.bin',
    file: new Blob(['same bytes']),
    progress: value => progress.push(value),
    error: message => errors.push(message),
  };
  let firstFailed = false;
  try { await uploader.add(options); }
  catch { firstFailed = true; }
  assert(firstFailed && errors[0] === 'Lost start receipt', 'Report the first failed attempt');
  assert(aborted.length === 1 && aborted[0].requestId === ids[0] && aborted[0].name === options.name, 'Clean up the failed operation under its own request ID');
  const key = await uploader.add(options);
  assert(key === 'second/key' && ids.length === 2 && ids[0] !== ids[1], 'Accept the same file again with a fresh identity after cleanup');
  assert(progress.filter(value => value === 0).length === 2, 'Start progress anew on each accepted attempt');
}
