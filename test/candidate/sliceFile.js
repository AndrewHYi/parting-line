export default async function (uploader, assert) {
  const sixMiB = 6 * 1024 * 1024;
  const first = new Uint8Array(sixMiB);
  first[first.length - 1] = 253;
  const file = new Blob([first, new Uint8Array([7, 0, 255])]);
  const parts = uploader.sliceFile(file);
  assert(parts.length === 2, 'a three-byte tail belongs in a separate part');
  assert(parts[0].partNumber === 1 && parts[0].body.size === sixMiB, 'part 1 must be exactly six MiB');
  const boundary = new Uint8Array(await parts[0].body.slice(-1).arrayBuffer());
  assert(boundary[0] === 253, 'part 1 must retain its last byte');
  const tail = new Uint8Array(await parts[1].body.arrayBuffer());
  assert(parts[1].partNumber === 2 && tail.join(',') === '7,0,255', 'part 2 must preserve the final bytes');
}
