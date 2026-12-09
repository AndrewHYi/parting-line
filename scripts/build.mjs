import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { compileCandidate } from './candidate-build.mjs';

const input = new URL('../src/index.ts', import.meta.url);
const { javascript, declaration } = compileCandidate(readFileSync(input, 'utf8'));
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/index.js', import.meta.url), javascript);
writeFileSync(new URL('../dist/index.d.ts', import.meta.url), declaration);
