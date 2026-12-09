export default async function (uploader, assert) {
  const controller = new AbortController();
  const completion = Promise.withResolvers();
  completion.promise.catch(() => {});
  uploader.active = { controller, result: completion.promise, completing: true };
  const cancellation = uploader.cancel().then(() => null, error => error);
  const failure = new DOMException('Completion interrupted by transport', 'AbortError');
  completion.reject(failure);
  const outcome = await cancellation;
  assert(!controller.signal.aborted, 'Late cancellation must leave a dispatched completion running');
  assert(outcome === failure, 'Propagate an independently failed completion even when its error is named AbortError');
}
