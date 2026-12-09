export default async function (uploader, assert) {
  const originalFetch = globalThis.fetch;
  const target = { requestId: 'lost-start-000001', name: 'lost.bin' };
  const seen = Promise.withResolvers();
  let producer;
  const body = new ReadableStream({ start(controller) { producer = controller; } });
  globalThis.fetch = async (_url, options) => {
    seen.resolve(JSON.parse(options.body));
    return new Response(body);
  };
  try {
    let settled = false;
    const finished = uploader.abortUpload('/control', target).then(() => { settled = true; });
    // Surface a failing method immediately, even if it never sends an HTTP request.
    const posted = await Promise.race([seen.promise, finished]);
    assert(posted.requestId === target.requestId && posted.name === target.name, 'Send the original identity when the start reply was lost');
    await new Promise(resolve => setTimeout(resolve, 0));
    assert(!settled, 'Receiving headers alone must not finish abort before its JSON acknowledgement');
    producer.enqueue(new TextEncoder().encode('{}'));
    producer.close();
    await finished;
    assert(settled, 'Release the caller once the cleanup acknowledgement arrives');
  } finally {
    globalThis.fetch = originalFetch;
  }
}
