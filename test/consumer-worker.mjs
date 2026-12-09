import Uploader from '/candidate.js';

self.onmessage = async () => {
  try {
    const uploader = new Uploader();
    await uploader.setup({ endpoint: '/a/signer' });
    const file = new Blob([new Uint8Array(13).fill(1)]);
    const key = await uploader.add({ file, name: 'client name.bin' });
    postMessage({ key });
  } catch (error) {
    postMessage({ error: error.message });
  }
};
