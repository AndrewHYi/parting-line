export default async function (uploader, assert) {
  uploader.setup({ endpoint: '/tenant/one///' });
  assert(uploader.endpoint === '/tenant/one', 'Strip every trailing slash from the signer path');

  let rejected = false;
  try {
    uploader.setup({ endpoint: '' });
  } catch (error) {
    rejected = error instanceof TypeError;
  }
  assert(rejected, 'Reject an empty signer endpoint');
  assert(uploader.endpoint === '/tenant/one', 'An invalid update must preserve the configured endpoint');

  uploader.setup({ endpoint: '/tenant/two' });
  assert(uploader.endpoint === '/tenant/two', 'Allow a fresh configuration between uploads');
}
