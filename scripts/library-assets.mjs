import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = dirname(dirname(fileURLToPath(import.meta.url)));
let metadata;

export function cargoMetadata() {
  metadata ??= JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--format-version', '1'], {
    cwd: project, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  }));
  return metadata;
}

export function crate(name) {
  const entry = cargoMetadata().packages.find(entry => entry.name === name);
  if (!entry) throw new Error(`${name} is missing from Cargo metadata`);
  return entry;
}

export function cratePath(name) {
  return dirname(crate(name).manifest_path);
}

export function assetPath() {
  return process.env.MRW_UI_ASSETS ?? cratePath('mrw-assets');
}
