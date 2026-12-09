export interface UploadOptions {
  name: string;
  file: Blob;
  progress?: (fraction: number) => void;
  complete?: (response: Response, key: string) => void;
  error?: (message: string) => void;
}

export interface UploadPart {
  partNumber: number;
  body: Blob;
}

export interface StartInput {
  requestId: string;
  name: string;
  size: number;
}

export interface UploadIdentity {
  requestId: string;
  key: string;
  uploadId: string;
}

export interface SignedPart {
  partNumber: number;
  url: string;
  checksumSHA256: string;
}

export interface PartReceipt {
  partNumber: number;
  etag: string;
}

export type AbortTarget = UploadIdentity | Pick<StartInput, 'requestId' | 'name'>;

const partSize = 6 * 1024 * 1024;

async function postJson(endpoint: string, action: string, fields: object, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(endpoint.replace(/\/+$/, '') + '/' + action, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
    signal,
  });
  if (!response.ok) throw new Error(action + ' failed with HTTP ' + response.status);
  return response;
}

function isPresent(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

// An observer exception must never turn a completed upload into an abort request.
function notify(observer: () => void): void {
  try { observer(); } catch (error) { queueMicrotask(() => { throw error; }); }
}

export default class Seep {
  endpoint?: string;

  /** Set by add() so repeated cancel() calls can wait for the same upload to settle. */
  protected active?: {
    controller: AbortController;
    result: Promise<string>;
    completing?: boolean;
  };

  setup({ endpoint }: { endpoint: string }): void {
    if (!isPresent(endpoint)) throw new TypeError('A signer endpoint is required');
    this.endpoint = endpoint.replace(/\/+$/, '');
  }

  sliceFile(file: Blob): UploadPart[] {
    const parts: UploadPart[] = [];
    for (let start = 0; start < file.size; start += partSize) {
      parts.push({ partNumber: parts.length + 1, body: file.slice(start, start + partSize) });
    }
    return parts;
  }

  async startUpload(endpoint: string, input: StartInput, signal: AbortSignal): Promise<UploadIdentity> {
    const response = await postJson(endpoint, 'start', { ...input, partSize }, signal);
    const { key, uploadId } = await response.json();
    if (!isPresent(key) || !isPresent(uploadId)) throw new Error('The signer returned an incomplete upload identity');
    return { requestId: input.requestId, key, uploadId };
  }

  async signParts(
    endpoint: string, identity: UploadIdentity, partNumbers: number[], signal: AbortSignal,
  ): Promise<SignedPart[]> {
    const pending = new Set(partNumbers);
    if (pending.size !== partNumbers.length || pending.size < 1 || pending.size > 5
      || partNumbers.some(number => !Number.isSafeInteger(number) || number < 1)) {
      throw new RangeError('Sign one to five distinct positive part numbers');
    }
    const response = await postJson(endpoint, 'sign', { ...identity, partNumbers }, signal);
    const { urls } = await response.json();
    if (!Array.isArray(urls) || urls.length !== pending.size) throw new Error('Incomplete signing response');
    return urls.map(descriptor => {
      if (!descriptor || !pending.delete(descriptor.partNumber)
        || !isPresent(descriptor.url) || !isPresent(descriptor.checksumSHA256)) {
        throw new Error('Invalid signed part descriptor');
      }
      const { partNumber, url, checksumSHA256 } = descriptor;
      return { partNumber, url, checksumSHA256 };
    });
  }

  async putPart(part: UploadPart, signed: SignedPart, signal: AbortSignal): Promise<PartReceipt> {
    if (signed.partNumber !== part.partNumber) throw new Error('Signed URL belongs to a different part');
    const response = await fetch(signed.url, {
      method: 'PUT',
      body: part.body,
      headers: { 'x-amz-checksum-sha256': signed.checksumSHA256 },
      credentials: 'omit',
      signal,
    });
    if (!response.ok) throw new Error('Storage rejected part ' + part.partNumber + ' with HTTP ' + response.status);
    const etag = response.headers.get('ETag');
    if (!etag || !/^"[^"]+"$/.test(etag)) throw new Error('Storage did not return a quoted ETag');
    return { partNumber: part.partNumber, etag };
  }

  async completeUpload(endpoint: string, identity: UploadIdentity, receipts: PartReceipt[]): Promise<Response> {
    const parts = [...receipts].sort((left, right) => left.partNumber - right.partNumber);
    const response = await postJson(endpoint, 'complete', { ...identity, parts });
    const confirmation = await response.clone().json();
    if (confirmation.key !== identity.key) throw new Error('Completion confirmed a different object key');
    return response;
  }

  async abortUpload(endpoint: string, target: AbortTarget): Promise<void> {
    const response = await postJson(endpoint, 'abort', target);
    await response.json();
  }

  /** Provided for add(): send one part at a time and report accepted bytes. */
  protected async transferParts(
    endpoint: string, identity: UploadIdentity, options: UploadOptions, signal: AbortSignal,
  ): Promise<PartReceipt[]> {
    const receipts: PartReceipt[] = [];
    let uploaded = 0;
    for (const part of this.sliceFile(options.file)) {
      const [signed] = await this.signParts(endpoint, identity, [part.partNumber], signal);
      if (!signed) throw new Error('Missing signing response for part ' + part.partNumber);
      receipts.push(await this.putPart(part, signed, signal));
      uploaded += part.body.size;
      notify(() => options.progress?.(uploaded / options.file.size));
    }
    return receipts;
  }

  async add(options: UploadOptions): Promise<string> {
    const endpoint = this.endpoint;
    if (endpoint === undefined) throw new Error('Call setup before adding a file');
    if (this.active) throw new Error('An upload is already active');
    if (!isPresent(options?.name) || !options.file || !Number.isSafeInteger(options.file.size)
      || options.file.size <= 0 || typeof options.file.slice !== 'function') {
      throw new TypeError('Expected a nonempty file and name');
    }
    const controller = new AbortController();
    // Install active state before any observer can re-enter add() or cancel().
    const result = Promise.resolve().then(() => this.transfer(endpoint, options, controller.signal));
    this.active = { controller, result };
    try {
      return await result;
    } finally {
      this.active = undefined;
    }
  }

  private async transfer(endpoint: string, options: UploadOptions, signal: AbortSignal): Promise<string> {
    const words = crypto.getRandomValues(new Uint32Array(4));
    const requestId = Array.from(words, word => word.toString(16).padStart(8, '0')).join('-');
    const { file, name } = options;
    let target: AbortTarget | undefined;
    try {
      notify(() => options.progress?.(0));
      signal.throwIfAborted();
      target = { requestId, name };
      const identity = await this.startUpload(endpoint, { requestId, name, size: file.size }, signal);
      target = identity;
      const receipts = await this.transferParts(endpoint, identity, options, signal);
      signal.throwIfAborted();
      if (this.active) this.active.completing = true;
      const response = await this.completeUpload(endpoint, identity, receipts);
      notify(() => options.complete?.(response, identity.key));
      return identity.key;
    } catch (cause) {
      let failure = cause;
      if (target) {
        try {
          await this.abortUpload(endpoint, target);
        } catch (cleanup) {
          failure = new AggregateError([cause, cleanup], 'The signer could not confirm upload cleanup');
        }
      }
      const message = failure instanceof Error ? failure.message : String(failure);
      notify(() => options.error?.(message));
      throw failure;
    }
  }

  async cancel(): Promise<void> {
    const transfer = this.active;
    if (!transfer) return;
    if (!transfer.completing) transfer.controller.abort();
    try {
      await transfer.result;
    } catch (error) {
      // A late caller observes a completion failure, even if the transport used AbortError.
      if (!transfer.controller.signal.aborted || !(error instanceof Error) || error.name !== 'AbortError') {
        throw error;
      }
    }
  }
}
