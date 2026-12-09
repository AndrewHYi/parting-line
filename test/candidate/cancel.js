export default async function (uploader, assert) {
  await uploader.cancel();
  const controller = new AbortController();
  const upload = Promise.withResolvers();
  uploader.active = { controller, result: upload.promise };
  let signals = 0;
  let settled = 0;
  controller.signal.addEventListener('abort', () => { signals++; });
  const cancel = () => uploader.cancel().then(() => 'resolved', error => error.message).finally(() => { settled++; });
  const pending = [cancel(), cancel()];
  await new Promise(resolve => setTimeout(resolve, 0));
  assert(signals === 1 && settled === 0, 'both cancellation callers must wait on the same aborted transfer');
  upload.reject(new Error('storage refused cleanup'));
  const messages = await Promise.all(pending);
  assert(messages.every(message => message === 'storage refused cleanup'), 'every cancellation caller must see cleanup refusal');
}
