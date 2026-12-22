import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const cargoToml = resolve(rootDir, 'rust-privacy', 'Cargo.toml');
const wasmOut = resolve(
  rootDir,
  'rust-privacy',
  'target',
  'wasm32-unknown-unknown',
  'release',
  'chime_privacy.wasm',
);
const dest = resolve(rootDir, 'src', 'wasm', 'chime_privacy.wasm');

console.log('[build-wasm] Compiling chime_privacy for wasm32-unknown-unknown (release)...');
execSync(
  `cargo build --manifest-path "${cargoToml}" --target wasm32-unknown-unknown --release`,
  { stdio: 'inherit', cwd: rootDir },
);

mkdirSync(dirname(dest), { recursive: true });
copyFileSync(wasmOut, dest);

const sizeKb = (statSync(dest).size / 1024).toFixed(2);
console.log(`[build-wasm] Wrote ${dest} (${sizeKb} KB)`);
