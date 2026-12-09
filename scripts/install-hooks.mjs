import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
const checkout = git('rev-parse', '--show-toplevel');
if (checkout.status === 0 && realpathSync(checkout.stdout.trim()) === root) {
  const configure = git('config', '--local', 'core.hooksPath', '.githooks');
  if (configure.status !== 0) throw new Error('Could not install the Parting Line commit hook');
}
