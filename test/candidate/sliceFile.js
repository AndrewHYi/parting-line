export default async function (uploader, assert) {
  const size = 6 * 1024 * 1024;
  const left = new Uint8Array(size);
  const right = new Uint8Array(size);
  left[size - 1] = 73;
  right[0] = 91;
  const parts = uploader.sliceFile(new Blob([left, right]));
  assert(parts.length === 2, 'An exact multiple must yield no empty trailing part');
  assert(parts.every((part, i) => part.partNumber === i + 1 && part.body.size === size), 'Return two full numbered parts');
  const leftEdge = new Uint8Array(await parts[0].body.slice(-1).arrayBuffer());
  const rightEdge = new Uint8Array(await parts[1].body.slice(0, 1).arrayBuffer());
  assert(leftEdge[0] === 73 && rightEdge[0] === 91, 'Preserve both bytes straddling the 6 MiB boundary');
}
