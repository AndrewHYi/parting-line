# Parting Line

A TypeScript take-home interview. Build a browser uploader that finishes a multipart upload when a different backend server signs the final part. Your caller supplies a file and a signer endpoint. Your implementation sends the file directly to storage and returns the object key assigned by the signer. A successful submission can run in the [candidate gallery](https://andrewyi.xyz/nr-fargate-lb-sign-research/candidates.html).

## Get started

1. Fork this repository, clone your fork and create a branch for your answer. [Fork Parting Line](https://github.com/AndrewHYi/parting-line/fork)
2. Install Node.js 24, then run the commands below. Chromium runs against two loopback HTTP origins. The fixture creates its own files, sessions and signed URLs. In a Git checkout, `npm ci` installs a pre-commit hook that grades a clean copy of the staged files. Stage your completed `src/index.ts` before committing.
3. Implement the three TODOs in `src/index.ts`. Keep all solution code in this file, use the browser Fetch API for requests and preserve the default class export. The same module must run in a browser tab and a dedicated worker. Use worker-compatible globals such as `fetch`, `crypto` and `AbortController`. The gallery worker has no DOM, `window`, XHR or external network access. The grader compiles your file under strict TypeScript with no runtime dependencies, imports, re-exports from other modules or triple-slash references. [Starter source](src/index.ts)
4. Run `npm run check` until it passes. Submit the assignment and gallery PRs using the instructions below.

```sh
npm ci
npx --no-install playwright install chromium
npm run check:starter
npm run check
```

On Linux, use `npx --no-install playwright install --with-deps chromium` to install Chromium’s system dependencies. On untouched starter code, `check:starter` verifies each named TODO, the packaged API and the expected failures of the browser tests. `check` runs the actual submission grade and initially fails at `PartingLine.setup`.

## Public API

```ts
import PartingLine from '@sublimate-demo/parting-line';

const uploader = new PartingLine();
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

In Codex, ask **“Use `$submit-parting-line` to submit my solution and propose it for the demo gallery.”** The skill runs the local checks, waits for the upstream grade and prepares the linked gallery submission. [Submission skill](.agents/skills/submit-parting-line/SKILL.md)

1. Open an assignment PR from your fork into `AndrewHYi/parting-line:main`. Submit the implementation in `src/index.ts`. Wait for the upstream grade on your exact head commit. Keep the PR available for verification. [Open the assignment PR](https://github.com/AndrewHYi/parting-line/compare)
2. Fork the research repository and register the passing assignment in its candidate gallery. Use the submission skill for the registration command and required evidence. Open your gallery PR against `AndrewHYi/nr-fargate-lb-sign-research:main` and link the two PRs in their descriptions. [Submission skill](.agents/skills/submit-parting-line/SKILL.md) · [Fork the gallery](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/fork) · [Open the gallery PR](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/compare)

The gallery can publish a passing candidate while the assignment’s main branch continues to serve the starter. [Candidate gallery](https://andrewyi.xyz/nr-fargate-lb-sign-research/candidates.html)
