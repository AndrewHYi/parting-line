import ky, { isHTTPError } from 'ky';
import { nanoid } from 'nanoid';
import * as v from 'valibot';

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

const PART_SIZE = 6 * 1024 * 1024;
const SIGN_BATCH = 5;
const text = v.pipe(v.string(), v.nonEmpty());
const partNumber = v.pipe(v.number(), v.integer(), v.minValue(1));
const batchNumbers = v.pipe(v.array(partNumber), v.minLength(1), v.maxLength(SIGN_BATCH));
const uploadInput = v.object({ name: text, file: v.pipe(v.blob(), v.minSize(1)) });
const session = v.object({ key: text, uploadId: text });
const signatures = v.object({
  urls: v.array(v.object({ partNumber, url: v.pipe(text, v.url()), checksumSHA256: text }))
});

// The signer changes upload state. Only an idempotent storage PUT is replayable.
const signer = ky.create({ credentials: 'same-origin', retry: 0, timeout: 30_000 });
const storage = ky.create({
  credentials: 'omit', timeout: false,
  retry: { limit: 1, methods: ['put'], statusCodes: [408, 429, 500, 502, 503, 504], maxRetryAfter: 3_000 }
});

export default class Seep {
  endpoint?: string;

  /** Set by add() so repeated cancel() calls can wait for the same upload to settle. */
  protected active?: {
    controller: AbortController;
    result: Promise<string>;
    completing?: boolean;
  };

  setup({ endpoint }: { endpoint: string }): void {
    this.endpoint = v.parse(text, endpoint).replace(/\/+$/, '');
  }

  sliceFile(file: Blob): UploadPart[] {
    return Array.from({ length: Math.ceil(file.size / PART_SIZE) }, (_, index) => ({
      partNumber: index + 1,
      body: file.slice(index * PART_SIZE, (index + 1) * PART_SIZE)
    }));
  }

  async startUpload(endpoint: string, input: StartInput, signal: AbortSignal): Promise<UploadIdentity> {
    const assigned = await signer.post(endpoint + '/start', {
      json: { ...input, partSize: PART_SIZE }, signal
    }).json(session);
    return { ...assigned, requestId: input.requestId };
  }

  async signParts(endpoint: string, identity: UploadIdentity, partNumbers: number[], signal: AbortSignal): Promise<SignedPart[]> {
    const requested = new Set(v.parse(batchNumbers, partNumbers));
    if (requested.size !== partNumbers.length) throw new Error('Part numbers must be distinct');
    const { urls } = await signer.post(endpoint + '/sign', { json: { ...identity, partNumbers }, signal }).json(signatures);
    for (const descriptor of urls) {
      if (!requested.delete(descriptor.partNumber)) throw new Error('Signer returned an unexpected part number');
    }
    if (requested.size) throw new Error('Signer omitted a requested part');
    return urls;
  }

  async putPart(part: UploadPart, signed: SignedPart, signal: AbortSignal): Promise<PartReceipt> {
    if (signed.partNumber !== part.partNumber) throw new Error('Signature belongs to a different part');
    const response = await storage.put(signed.url, {
      body: part.body, signal, headers: { 'x-amz-checksum-sha256': signed.checksumSHA256 }
    }).catch(error => {
      signal.throwIfAborted();
      // The full request URL in Ky's error contains the storage signature.
      const reason = isHTTPError(error) ? 'HTTP ' + error.response.status : 'network error';
      throw new Error('Part ' + part.partNumber + ' upload failed (' + reason + ')');
    });
    return { partNumber: part.partNumber, etag: v.parse(text, response.headers.get('ETag')) };
  }

  async completeUpload(endpoint: string, identity: UploadIdentity, receipts: PartReceipt[]): Promise<Response> {
    const parts = [...receipts].sort((a, b) => a.partNumber - b.partNumber);
    const response = await signer.post(endpoint + '/complete', { json: { ...identity, parts } });
    v.parse(v.object({ key: v.literal(identity.key) }), await response.clone().json());
    return response;
  }

  async abortUpload(endpoint: string, target: AbortTarget): Promise<void> {
    await signer.post(endpoint + '/abort', { json: target }).arrayBuffer();
  }

  protected async transferParts(endpoint: string, identity: UploadIdentity, options: UploadOptions, signal: AbortSignal): Promise<PartReceipt[]> {
    const parts = this.sliceFile(options.file);
    const receipts: PartReceipt[] = [];
    let accepted = 0;
    for (let i = 0; i < parts.length; i += SIGN_BATCH) {
      const batch = parts.slice(i, i + SIGN_BATCH);
      const signed = await this.signParts(endpoint, identity, batch.map(part => part.partNumber), signal);
      const byNumber = new Map(signed.map(descriptor => [descriptor.partNumber, descriptor]));
      for (const part of batch) {
        const descriptor = byNumber.get(part.partNumber);
        if (!descriptor) throw new Error('Missing signature for part ' + part.partNumber);
        receipts.push(await this.putPart(part, descriptor, signal));
        accepted += part.body.size;
        options.progress?.(accepted / options.file.size);
      }
    }
    return receipts;
  }

  async add(options: UploadOptions): Promise<string> {
    const endpoint = this.endpoint;
    if (endpoint === undefined) throw new Error('Configure the signer first');
    if (this.active) throw new Error('This uploader already has an active file');
    const { name, file } = v.parse(uploadInput, options);
    const controller = new AbortController();
    const signal = controller.signal;
    const requestId = nanoid();

    // Install active state before invoking callbacks or sending any requests.
    const result = Promise.resolve().then(async () => {
      let cleanup: AbortTarget | undefined;
      let response: Response;
      let key: string;
      try {
        options.progress?.(0);
        signal.throwIfAborted();
        cleanup = { name, requestId };
        const identity = await this.startUpload(endpoint, { name, requestId, size: file.size }, signal);
        cleanup = identity;
        const receipts = await this.transferParts(endpoint, identity, options, signal);
        signal.throwIfAborted();
        this.active!.completing = true;
        response = await this.completeUpload(endpoint, identity, receipts);
        key = identity.key;
      } catch (error) {
        let failure = error;
        if (cleanup) {
          try { await this.abortUpload(endpoint, cleanup); }
          catch (cleanupError) { failure = cleanupError; }
        }
        options.error?.(failure instanceof Error ? failure.message : String(failure));
        throw failure;
      }
      options.complete?.(response, key);
      return key;
    }).finally(() => { this.active = undefined; });
    this.active = { controller, result };
    return result;
  }

  async cancel(): Promise<void> {
    const current = this.active;
    if (!current) return;
    if (!current.completing) current.controller.abort();
    try { await current.result; }
    catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError' && current.controller.signal.aborted)) throw error;
    }
  }
}
