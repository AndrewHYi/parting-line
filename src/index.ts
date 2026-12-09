export interface UploadOptions {
  name: string;
  file: Blob;
  progress?: (fraction: number) => void;
  complete?: (response: Response, key: string) => void;
  error?: (message: string) => void;
}

/** Implement all three TODOs in this file. The public contract is in README.md. */
export default class Seep {
  setup(_options: { endpoint: string }): void {
    throw new Error('TODO: implement Seep.setup');
  }

  async add(_options: UploadOptions): Promise<string> {
    throw new Error('TODO: implement Seep.add');
  }

  async cancel(): Promise<void> {
    throw new Error('TODO: implement Seep.cancel');
  }
}
