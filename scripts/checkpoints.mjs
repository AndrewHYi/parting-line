import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const methods = ['setup', 'sliceFile', 'startUpload', 'signParts', 'putPart', 'completeUpload', 'abortUpload', 'add', 'cancel'];
export const testPath = method => 'test/candidate/' + method + '.js';

export function registered(root = '.') {
  const directory = join(root, 'test/candidate');
  const stat = lstatSync(directory, { throwIfNoEntry: false });
  if (!stat) return [];
  if (!stat.isDirectory()) throw new Error('Expected a regular test/candidate directory');
  const files = readdirSync(directory, { withFileTypes: true });
  for (const file of files) {
    if (!file.isFile() || !methods.some(method => file.name === method + '.js')) {
      throw new Error('Unexpected candidate test: ' + file.name);
    }
  }
  return methods.filter(method => files.some(file => file.name === method + '.js'));
}
