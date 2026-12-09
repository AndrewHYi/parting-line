# Seep

Build a TypeScript browser uploader one method at a time. The browser sends file parts directly to storage, follows a handoff between two signers, and returns the object key assigned by the backend. You can test each of the nine TODOs before moving to the next. A passing submission can run in the [candidate gallery](https://andrewyi.xyz/nr-fargate-lb-sign-research/candidates.html).

## Get started

1. Fork this repository, clone your fork and create a branch for your answer. The repository owner can use an ordinary branch in this repository for a reference submission. [Fork Seep](https://github.com/AndrewHYi/seep/fork)
2. Use Node.js 24 and run the commands below. On Linux, use `npx --no-install playwright install --with-deps chromium` if Chromium needs system dependencies.
3. Edit `src/index.ts`. Start with one row in the checkpoint table and run its command as you work. [Starter source](src/index.ts)

```sh
npm ci
npx --no-install playwright install chromium
npm run check:starter
npm run step -- setup
```

On the untouched starter, `npm run check:starter` verifies the named TODOs and the test environment. The final command runs the first checkpoint and initially reports its `setup` TODO. Run `npm run steps` at any time to see which checkpoints pass and which still need work.

## Implementation checkpoints

Each row has its own focused check. The six methods from `sliceFile` through `abortUpload` take all required data as arguments and can run on a fresh instance. The focused `add` check supplies working protocol methods. The `cancel` check supplies an active transfer so you can implement cancellation before finishing `add`. The full grade exercises failures and races with the real methods working together.

| Step | Method | What to implement | Run this check |
| --- | --- | --- | --- |
| 1 | `setup` | Store the supplied endpoint in the public `endpoint` property and strip trailing slashes. | `npm run step -- setup` |
| 2 | `sliceFile` | Turn a Blob into one-based `{ partNumber, body }` slices of up to 6 MiB each. | `npm run step -- sliceFile` |
| 3 | `startUpload` | POST the file name, size, part size and request ID. Return the request ID with the assigned key and upload ID. | `npm run step -- startUpload` |
| 4 | `signParts` | POST an identity and requested part numbers, follow the signing redirect and return the signed descriptors. | `npm run step -- signParts` |
| 5 | `putPart` | PUT one slice to its signed URL with its checksum. Return its part number and quoted ETag. | `npm run step -- putPart` |
| 6 | `completeUpload` | POST the ordered receipts, verify the exact key and return a readable completion Response. | `npm run step -- completeUpload` |
| 7 | `abortUpload` | POST an upload identity or the original request ID and name. Resolve after the signer acknowledges cleanup. | `npm run step -- abortUpload` |
| 8 | `add` | Coordinate one upload from input validation through callbacks and the final key. Keep enough state for cancellation and failure cleanup. | `npm run step -- add` |
| 9 | `cancel` | Resolve when idle. During an upload, interrupt the transfer and wait for its result and backend cleanup. | `npm run step -- cancel` |

The starter supplies `transferParts(endpoint, identity, options, signal)` for use inside `add`. It calls your slicing, signing and PUT methods, accumulates ordered receipts and reports progress after each accepted part. The provided `active` field holds the current controller, result promise and optional completion flag. Set it in `add` so that `cancel` can interrupt a transfer and await the same result. The `startUpload`, `signParts` and `putPart` methods receive an `AbortSignal` so they can propagate cancellation to fetch.

Run **`npm run check`** for the final grade. It exercises the checkpoints, the full browser upload lifecycle and a clean installation of the packaged API. In a Git checkout, `npm ci` installs a pre-commit hook that runs this grade against a clean copy of your staged files. Submit nine conventional commits, one per checkpoint. Each commit changes `src/index.ts` and adds your test at `test/candidate/<method>.js`. Keep other checkpoint methods intact and add shared helpers in the first commit that uses them. For example, use `feat(setup): normalize the signer endpoint` when you add `test/candidate/setup.js`.

Write the test as a browser ES module with a default asynchronous function taking `(uploader, assert)`. The runner supplies a fresh uploader and Chromium page for each method. Exercise that method on the supplied instance and call `assert(condition, message)` to check the result. You can replace `window.fetch` with a controlled response, seed the uploader state or stub a sibling method when testing an individual checkpoint. Real network access is disabled in these tests. Example for the first checkpoint:

```js
export default async function (uploader, assert) {
  uploader.setup({ endpoint: '/signer/' });
  assert(uploader.endpoint === '/signer', 'setup removes the trailing slash');
}
```

Use `npm run check:staged` to try the partial suite locally. The pre-commit hook rebuilds the staged snapshot, verifies each completed method against the upstream checkpoint and your test, and checks that every future method still raises its own original TODO. The ninth commit and pre-push hook run the full grade. The upstream PR also checks the nine-commit history, all nine authored tests, the package and the full upload lifecycle. Historical source-only submissions can still reproduce the official suite with `npm run check:official`.

## Implementation constraints

Keep your solution in `src/index.ts` and preserve its exported types and default `Seep` class. Use the browser Fetch API and worker-compatible globals such as `crypto` and `AbortController`. Your implementation runs in a browser tab and a dedicated worker. The gallery worker exposes a local signer and storage fixture through fetch and has no DOM, `window`, XHR or external network access. You can use the platform alone or add static imports from the three reviewed package roots below. The upstream lockfile pins these versions. Keep changes in `src/index.ts`. The build rejects other packages, package subpaths, relative imports, dynamic imports, CommonJS loaders, re-exports from external modules and triple-slash references.

| Package root | Version | Browser use |
| --- | --- | --- |
| `ky` | 2.2.0 | Fetch-based HTTP client |
| `nanoid` | 6.0.2 | Random request IDs |
| `valibot` | 1.6.0 | Validate untrusted data at the HTTP boundary |

The trusted build type-checks the source with TypeScript 5.9.3. Source without imports retains its ordinary TypeScript output. For reviewed imports, esbuild 0.28.2 selects browser exports and bundles the JavaScript and library licenses into one ES module. Keep public declaration types independent of these libraries so a consumer can install the tarball offline. The upstream grade records the SHA-256 of the tested module, and the gallery checks the rebuilt module against that receipt.

## Public API

```ts
import Seep from '@sublimate-demo/seep';

const uploader = new Seep();
uploader.setup({ endpoint: '/a/signer' });
const objectKey = await uploader.add({
  name: file.name,
  file,
  progress: fraction => updateProgress(fraction),
  complete: (response, key) => showReceipt(response.status, key),
  error: message => showError(message),
});
```

`file` is a nonempty browser `Blob` or `File`, and `name` is a nonempty string. All callbacks are optional. Allow one active upload per instance. Calling `add` before setup, with invalid input, or while another upload is active must reject. An idle `cancel()` resolves. To cancel an active transfer, retain the promise returned by `add()` and call `await uploader.cancel()` from the cancel handler.

## Signer contract

Append each action to the configured endpoint, allowing for a trailing slash. Signer requests are same-origin JSON POSTs using the browser’s session cookie. Generate a fresh random request ID for each accepted file, using 16–128 letters, digits, underscores or hyphens. Keep that ID throughout the upload.

| Action | JSON request | Successful response |
| --- | --- | --- |
| `start` | `{ requestId, name, size, partSize }` | `{ key, uploadId }` |
| `sign` | `{ requestId, key, uploadId, partNumbers }` | `{ urls: [{ partNumber, url, checksumSHA256 }, …] }` |
| `complete` | `{ requestId, key, uploadId, parts: [{ partNumber, etag }, …] }` | `{ key }` |
| `abort` | `{ requestId, key, uploadId }` after start, or `{ requestId, name }` if the start response was lost | `{}` after cleanup |

### Acceptance criteria

- **Slice the file.** Use 6 MiB parts (6,291,456 bytes). Number them starting at one and preserve the exact bytes of the final, potentially shorter part. Request one to five distinct part numbers per signing call. A serial implementation is sufficient.
- **Follow the signer handoff.** Task A can redirect a signing POST with HTTP 307. Task B receives the original method, body and session and issues its own URLs. Use the descriptor for each part. The local fixture exercises six parts and redirects the request containing part six.
- **Upload directly to storage.** PUT each binary slice to its entire issued URL. Send the matching `checksumSHA256` verbatim as `x-amz-checksum-sha256`, omit cookies and preserve the returned `ETag`, including quotation marks.
- **Report progress and completion.** Call `progress` with zero, monotonically increasing fractions as bytes are accepted and one when all parts have uploaded. Submit the complete manifest in part-number order. Validate the completion response key against the original assigned key, call `complete(response, key)` once with the backend’s readable `Response`, then resolve `add()` to that exact key.
- **Fail after cleanup.** Treat a failed PUT, unusable part receipt, unexpected completion key or other terminal failure after dispatching start as an error. Await the signer’s abort acknowledgement before rejecting `add()`. Call `error(message)` once for the failing upload. The failure case must leave completion unreported.
- **Cancel in flight.** Stop outstanding transfer requests. A cancellation during a lost start must still identify the session by its original request ID and name. Concurrent `cancel()` calls share one cleanup. Once the backend acknowledges abort, `add()` rejects with an `AbortError` and `cancel()` resolves. If cleanup fails, both promises reject with the cleanup failure. Once completion has been dispatched, let its response settle and make late cancellation wait for that result.

The Chromium tests inspect real request bodies, cross-origin PUTs, checksums, quoted ETags, exact object keys and connection cancellation. The package test installs an actual tarball in a temporary project, type-checks a consumer and imports the installed module in Chromium. [Browser cases](test/browser.test.mjs) · [Package checks](test/package.test.mjs)

## Submit two linked pull requests

In Codex, ask **“Use `$submit-seep` to submit my solution and propose it for the demo gallery.”** The skill runs the local checks, waits for the upstream grade and prepares the linked gallery submission. [Submission skill](.agents/skills/submit-seep/SKILL.md)

1. Open an assignment PR from your implementation branch into `AndrewHYi/seep:main`. Include the implementation and nine named browser tests on the branch. Wait for the upstream grade on your exact head commit. Keep the PR available for verification. [Open the assignment PR](https://github.com/AndrewHYi/seep/compare)
2. Fork the research repository and register the passing assignment in its candidate gallery. Use the submission skill for the registration command and required evidence. Open your gallery PR against `AndrewHYi/nr-fargate-lb-sign-research:main` and link the two PRs in their descriptions. [Submission skill](.agents/skills/submit-seep/SKILL.md) · [Fork the gallery](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/fork) · [Open the gallery PR](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/compare)

The gallery can publish a passing candidate while the assignment’s main branch continues to serve the starter. [Candidate gallery](https://andrewyi.xyz/nr-fargate-lb-sign-research/candidates.html)
