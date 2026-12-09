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

  /** POST either the known identity or the original request ID and name. Await the acknowledgement. */
  async abortUpload(_endpoint: string, _target: AbortTarget): Promise<void> {
    throw new Error('TODO: implement Seep.abortUpload');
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
      options.progress?.(uploaded / options.file.size);
    }
    return receipts;
  }

  /**
   * Validate the input and set this.active to the controller and result for cancel().
   * Start at zero progress, call startUpload(), transferParts() and completeUpload().
   * Keep the best known abort target. Await cleanup on failure and clear active state when settled.
   */
  async add(_options: UploadOptions): Promise<string> {
    throw new Error('TODO: implement Seep.add');
  }

  /**
   * An idle call resolves. During transfer, abort the controller held in this.active and
   * await its result. A dispatched completion must settle even if cancel() is called.
   */
  async cancel(): Promise<void> {
    throw new Error('TODO: implement Seep.cancel');
  }
}
