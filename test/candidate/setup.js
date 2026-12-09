export default async function (uploader, assert) {
  uploader.setup({ endpoint: '/tenant/a/signer///' });
  assert(uploader.endpoint === '/tenant/a/signer', 'setup must remove every trailing slash');

  uploader.setup({ endpoint: '/tenant/b/signer' });
  assert(uploader.endpoint === '/tenant/b/signer', 'a second setup must replace the endpoint');
}
