import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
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

export function treeCodePath() {
  return process.env.MRW_TREE_CODE ?? join(cratePath('mrw-tree'), 'renderer');
}

export async function treeFonts() {
  const directory = join(treeCodePath(), 'fonts');
  const names = ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf'];
  const entries = await Promise.all(names.map(async name => [
    name,
    (await readFile(join(directory, name))).toString('base64'),
  ]));
  return Object.fromEntries(entries);
}
